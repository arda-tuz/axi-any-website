import { asOf, changed, defineWrite, diffState, flagBool, isAxiError, KitError, type Api, type Command, type CommandSpec, type Output, type Parsed, type State, type WritePlan } from "axi-site-kit";
import { heed } from "./kept.ts";

/** What stands on YouTube after a change, and whether that is all that was asked for. */
export interface Found {
  now: State;
  done: boolean;
}
export interface ChangePlan extends WritePlan {
  /** The commands that go on from here, made from the state the change left, so that they hold the number of a new thing. */
  next?: (state: State) => string[];
  /** For a change without `read`: look for what it should have made. Undefined: it is not there. */
  find?: () => Promise<Found | undefined>;
  /** Set by `after` when YouTube took the request and had nothing to do. */
  nothing?: string;
  /** After a refusal: which part of the request YouTube did not like. YouTube itself says only "something went wrong". */
  blame?: () => Promise<string | undefined>;
}
/** YouTube read the change and turned it down. It then does no part of it: a list of acts is taken as a whole or not at all. */
const turnedDown = (error: KitError): boolean => error.fields?.outcome !== "partial" && (["FORBIDDEN", "NOT_FOUND"].includes(error.code) || /^YouTube (refused|did not take) /.test(error.message));

const PAUSES = [0, 300, 900];
const same = (asked: State, now: State): boolean => Object.entries(asked).every(([key, value]) => String(now[key]) === String(value));

/**
 * A site can answer a change with an error and have made it all the same, so an error alone says nothing about the state.
 * Nothing is said before a look: what was made is reported as made, everything else is the error with what stands there now.
 */
async function lookAfter(plan: ChangePlan, error: KitError): Promise<Output> {
  if (turnedDown(error)) {
    const why = await plan.blame?.().catch(() => undefined);
    throw new KitError(why ? `${error.message.replace(/: Sorry, something went wrong\.$/, "")}: ${why}` : error.message, error.code, error.suggestions, { ...(error.retry ? { retry: error.retry } : {}), fields: { target: plan.target, ...error.fields, outcome: "not applied" }, ...(error.meta ? { meta: error.meta } : {}) });
  }
  const { read } = plan;
  const look = plan.find ?? (read && (async (): Promise<Found> => read().then((now) => ({ now, done: same(plan.sets ?? {}, now) }))));
  let found: Found | undefined;
  let looked = Boolean(look);
  try {
    for (const pause of look ? PAUSES : []) {
      await new Promise((go) => setTimeout(go, pause));
      found = await look?.();
      if (found?.done) break;
    }
  } catch (failure) {
    if (!isAxiError(failure)) throw failure;
    looked = false;
  }
  if (found?.done && looked && !error.code.endsWith("_CHANGED"))
    return {
      result: plan.done,
      target: plan.target,
      outcome: "applied",
      ...(plan.first ? changed(diffState(plan.first, found.now), "nothing") : { changed: Object.entries(found.now).map(([what, after]) => ({ what, after })) }),
      as_of: asOf(new Date(), "read back from the site after the request"),
      note: `YouTube answered with an error and made the change all the same: ${error.message}`,
      help: plan.next?.(found.now) ?? plan.help ?? [],
    };
  const partly = error.fields?.outcome === "partial";
  const before = found ? Boolean(plan.first && same(plan.first, found.now)) : !partly;
  const outcome = !looked ? (partly ? "partial" : "unknown") : found?.done ? "applied" : before ? "not applied" : "partial";
  throw new KitError(error.message, error.code, [...new Set([...(outcome === "not applied" || error.code.endsWith("_CHANGED") ? (error.suggestions ?? []) : []), ...(found && outcome !== "not applied" ? (plan.next?.(found.now) ?? []) : []), ...(outcome !== "not applied" && plan.check ? [`Run \`${plan.check}\` to see ${plan.target} as it is now`] : [])])], {
    // The same command once more would make a second one of what stands already.
    ...(outcome !== "not applied" ? { retry: { unknown: "no: look first", applied: "no: it is made" }[outcome as string] ?? "no: a part of it is made" } : error.retry ? { retry: error.retry } : {}),
    fields: { target: plan.target, ...error.fields, outcome, ...(found ? { now: found.now } : {}), read_back: looked ? "yes, after the error" : "YouTube shows nowhere whether it was made" },
    ...(error.meta ? { meta: error.meta } : {}),
  });
}

/**
 * Every change of this tool: the kit's `defineWrite`, a dry run that says so when nothing would be sent, and a look at the
 * site when a change was answered with an error. Nothing here asks or refuses: a command does at once what it is told.
 *
 * A change whose item cannot be read before and after says so in `noDiff`, with the command to look with.
 */
export function defineChange<Id extends string>(api: Api<Id>, { spec, noDiff, plan }: { spec: CommandSpec; noDiff?: string; plan: (parsed: Parsed) => Promise<ChangePlan> }): Command {
  let already: Output | undefined;
  let current: ChangePlan | undefined;
  const command = defineWrite(api, {
    spec,
    ...(noDiff ? { noDiff } : {}),
    plan: async (parsed) => {
      const made = await plan(parsed);
      if (Boolean(made.read) === Boolean(noDiff)) throw new Error(`"${spec.path}": a plan has \`read\`, or its command says in \`noDiff\` why there is none`);
      const nothing = made.first ? made.noop?.(made.first) : undefined;
      already = nothing ? { result: `${nothing} (no-op)`, target: made.target, outcome: "no-op" } : undefined;
      const { after, next } = made;
      made.after = (answer, response) => {
        heed(answer);
        const state = after?.(answer, response);
        if (state && next) made.help = next(state);
        return state;
      };
      return (current = made);
    },
  });
  return { spec: command.spec, run: async (parsed) => {
      const { writes } = api.client().sent;
      try {
        const answer = (await command.run(parsed)) as Output;
        if (current?.nothing) return { result: `${current.nothing} (no-op)`, target: current.target, outcome: "no-op" };
        return already && flagBool(parsed, "dry-run") ? already : answer;
      } catch (error) {
        // The kit has looked itself when only the connection broke. A request that was turned away for its number, or for the session, was not made.
        const lookedAt = error instanceof KitError && error.code === "NETWORK_ERROR" && !current?.find;
        if (!(error instanceof KitError) || !current || api.client().sent.writes === writes || lookedAt || ["AUTH_REQUIRED", "RATE_LIMITED", "BLOCKED"].includes(error.code)) throw error;
        return lookAfter(current, error);
      }
    } };
}

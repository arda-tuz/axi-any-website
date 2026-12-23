import { asOf, changed, defineWrite, diffState, flagBool, isAxiError, KitError, type Api, type CallInput, type Command, type CommandSpec, type Output, type Parsed, type PositionalSpec, type State, type WritePlan } from "axi-site-kit";
import { BIN } from "./format.ts";

/** What stands on Threads after a change, and whether that is all that was asked for. */
export interface Found {
  now: State;
  done: boolean;
}
export interface ChangePlan extends WritePlan {
  /** The commands that go on from here, made from the state the change left, so that they hold the number of a new thing. */
  next?: (state: State) => string[];
  /** For a change without `read`: look for what it should have made. Undefined: it is not there. */
  find?: () => Promise<Found | undefined>;
}

const PAUSES = [0, 300, 900];
const same = (asked: State, now: State): boolean => Object.entries(asked).every(([key, value]) => String(now[key]) === String(value));

/**
 * Threads answers some changes with an error and has made them all the same, so an error alone says nothing about the state.
 * Nothing is said before a look: what was made is reported as made, everything else is the error with what stands there now.
 */
async function lookAfter(plan: ChangePlan, error: KitError): Promise<Output> {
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
      note: `Threads answered with an error and made the change all the same: ${error.message}`,
      help: plan.next?.(found.now) ?? plan.help ?? [],
    };
  const partly = error.fields?.outcome === "partial";
  const before = found ? Boolean(plan.first && same(plan.first, found.now)) : !partly;
  const outcome = !looked ? (partly ? "partial" : "unknown") : found?.done ? "applied" : before ? "not applied" : "partial";
  throw new KitError(error.message, error.code, [...new Set([...(outcome === "not applied" || error.code.endsWith("_CHANGED") ? (error.suggestions ?? []) : []), ...(found && outcome !== "not applied" ? (plan.next?.(found.now) ?? []) : []), ...(outcome !== "not applied" && plan.check ? [`Run \`${plan.check}\` to see ${plan.target} as it is now`] : [])])], {
    // The same command once more would make a second one of what stands already.
    ...(outcome !== "not applied" ? { retry: { unknown: "no: look first", applied: "no: it is made" }[outcome as string] ?? "no: a part of it is made" } : error.retry ? { retry: error.retry } : {}),
    fields: { target: plan.target, ...error.fields, outcome, ...(found ? { now: found.now } : {}), read_back: looked ? "yes, after the error" : "Threads shows nowhere whether it was made" },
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
      if (after && next)
        made.after = (answer, response) => {
          const state = after(answer, response);
          if (state) made.help = next(state);
          return state;
        };
      return (current = made);
    },
  });
  return { spec: command.spec, run: async (parsed) => {
      const { writes } = api.client().sent;
      try {
        const answer = (await command.run(parsed)) as Output;
        return already && flagBool(parsed, "dry-run") ? already : answer;
      } catch (error) {
        // The kit has looked itself when only the connection broke. A request that was turned away for its number, or for the session, was not made.
        const lookedAt = error instanceof KitError && error.code === "NETWORK_ERROR" && !current?.find;
        if (!(error instanceof KitError) || !current || api.client().sent.writes === writes || lookedAt || ["AUTH_REQUIRED", "RATE_LIMITED"].includes(error.code)) throw error;
        return lookAfter(current, error);
      }
    } };
}

/** What a switch of Threads is about, as read before the change. */
export interface Subject {
  /** In words. */
  target: string;
  /** Is it on now? Undefined: Threads does not say. */
  now: boolean | undefined;
  /** For the opposite command and the check: `p-1`, `@handle`. */
  ref: string;
  /** The command that shows it. */
  check: string;
  input: CallInput;
  /** Read it again. Absent: Threads shows the new state nowhere; its answer is the proof. */
  again?: () => Promise<boolean>;
}
export interface Switch<Id extends string> {
  /** `post like` and `post unlike`. */
  on: string;
  off: string;
  /** The state in one word: `liked`. */
  state: string;
  summaries: [on: string, off: string];
  positional?: PositionalSpec;
  example: string;
  notes?: string[];
  operations: [on: Id, off: Id];
  /** `on` tells which way it goes: some requests hold it in their body. */
  read: (given: string, on: boolean, parsed: Parsed) => Promise<Subject>;
  flags?: CommandSpec["flags"];
  /** Flags of the first command only. */
  onFlags?: CommandSpec["flags"];
  /** Threads does not say whether it is on (`now` and `again` are missing): why, and where to look. */
  noDiff?: string;
}

/**
 * A pair of commands that turn something on and off. Both read the present state first, send nothing when it is so already,
 * and read it back.
 */
export function defineSwitch<Id extends string>(api: Api<Id>, pair: Switch<Id>): [on: Command, off: Command] {
  const make = (on: boolean): Command =>
    defineChange(api, {
      ...(pair.noDiff ? { noDiff: pair.noDiff } : {}),
      spec: { path: on ? pair.on : pair.off, summary: pair.summaries[on ? 0 : 1], ...(pair.positional ? { positionals: [pair.positional] } : {}), flags: [...(pair.flags ?? []), ...(on ? (pair.onFlags ?? []) : [])], notes: pair.notes ?? [], examples: [`${BIN} ${on ? pair.on : pair.off} ${pair.example}`.trim()] },
      plan: async (parsed) => {
        const subject = await pair.read(parsed.positionals[0] ?? "", on, parsed);
        const { again } = subject;
        const yes = (state: boolean): string => (state ? "yes" : "no");
        return {
          target: subject.target,
          effect: `${pair.state}: ${yes(on)}`,
          operation: pair.operations[on ? 0 : 1],
          input: subject.input,
          done: `${pair.state}: ${yes(on)}`,
          sets: { [pair.state]: yes(on) },
          ...(subject.now === undefined ? {} : { first: { [pair.state]: yes(subject.now) } }),
          ...(again ? { read: async () => ({ [pair.state]: yes(await again()) }), settle: true as const } : {}),
          ...(subject.now === undefined ? {} : { noop: () => (subject.now === on ? `${pair.state} already: ${yes(on)}` : undefined) }),
          check: subject.check,
          help: [`Undo: \`${BIN} ${on ? pair.off : pair.on} ${subject.ref}\``],
        };
      },
    });
  return [make(true), make(false)];
}

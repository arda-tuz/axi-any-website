import { appendFileSync } from "node:fs";
import { DRY_RUN_FLAG, flagBool, type CommandSpec, type FlagSpec, type Parsed } from "./args.ts";
import type { Command, Output } from "./command.ts";
import type { AxiError } from "axi-sdk-js";
import { fail, isAxiError, KitError, NOTHING_CHANGED, retryHint, usage } from "./errors.ts";
import type { Api, CallInput, ResponseView, SiteClient } from "./http.ts";
import type { Site } from "./site.ts";
import { asOf, changed, diffState, type State } from "./snapshot.ts";

/**
 * Every command that changes something on the site goes through this one sequence, so that an
 * agent can rely on its output. It never refuses a write; it sends as few requests as still
 * tell the truth about what changed:
 *
 *   1. `--dry-run`: print the target, the effect and the exact request. The change is not sent. A dry
 *      run sends no request at all unless `plan` itself reads (a save of a whole list or object is
 *      built from what the site holds now): then the output says how many reads were sent (`read_first`).
 *   2. Only when the plan has `noop` (or the caller passed `--diff`): read the state first. With `noop`,
 *      when the wanted state is already there: say so, send nothing, exit 0 (`outcome: no-op`).
 *   3. Send the request once (a write is never retried).
 *   4. The state after the write comes from the write's own answer when the plan can read it there
 *      (`after`); else from one read (`read`); else the output says what was sent and that the site
 *      accepted it.
 *
 * `outcome` is `applied` when the site's own data shows the new state, `accepted` when the site
 * took the request and nothing was read back, `no-op` when nothing was sent, and `unknown` when
 * the answer was lost, the state reads exactly as before, or a field of `sets` does not read back
 * as it was asked for (`note` then names it with both values).
 *
 * An error of the site is not taken at its word where the item can be read (`read` and `sets`): some sites answer a change with
 * an error and have made it all the same. One read decides: `applied` with a `note` when the item shows what was asked for, else
 * the error as it came.
 *
 * A change that takes several requests is a plan with `steps`, sent in order. When one fails after
 * another was done, the command fails with `outcome: partial` and says which are done and which are
 * not: the item is neither as before nor as asked.
 *
 * A site that shows a change only after a moment gets `settle`: the read after the write is made
 * again after a pause until it shows what was asked for, a few times at most.
 */
export const readsLine = (reads: number): string => `${reads} read${reads === 1 ? "" : "s"}: the request and its target are made from what the site holds now`;

/** One request of a change that takes several. */
export interface WriteStep {
  /** What it does, in the page's words, as an infinitive: `put it on the shelf Fiction`. */
  says: string;
  operation: string;
  /** The request. What only an earlier step's answer can give stands in it as words (`"(the id of the upload)"`): a dry run prints this. */
  input: CallInput;
  /** The real request, from the answers of the steps before it, in their order. Absent: `input` as it is. */
  from?: (answers: unknown[]) => CallInput;
}

export interface WritePlan {
  /**
   * Where the write goes, in words, from data the command already has: `book 12 "Dune" on shelf
   * Fiction`. Printed by every output of the command, the dry run included, so the caller sees the
   * place before and after. It is the place the caller named (an argument or a saved default),
   * never one taken from the site's own state.
   */
  target: string;
  /** One sentence, in the page's words: `rename book 12 to "Dune (1965)"`. */
  effect: string;
  /** The one request of the change, with its `input`; a change of several requests has `steps` instead. */
  operation?: string;
  input?: CallInput;
  /** The requests of the change in the order they are sent. The first one that fails ends the command; the rest is not sent. */
  steps?: WriteStep[];
  /** The plan leaves out steps that are done already (it reads the state first), so after a partial change the same command does the rest. */
  resumes?: boolean;
  /** For a dry run: what it did not look at, and what the real run does about it. Printed as `not_checked`. */
  unchecked?: string | undefined;
  /** Past-tense sentence for the result line: `renamed book 12`. */
  done: string;
  /**
   * What the caller asked for, in the words the item's view prints: `{ title: "Dune (1965)" }`.
   * Printed as `changed` when nothing is read back; else compared with the state after the write: a
   * field the site shows with another value makes the outcome `unknown`, and `note` names it.
   */
  sets?: State;
  /** `changed` prints every field of the state after, not only those of `sets` (a new item's number and address, say). */
  whole?: boolean;
  /** The state after the write, from the write's own answer (of several steps: the last one's), when the site returns the item. No request. */
  after?: (answer: unknown, response: ResponseView) => State | undefined;
  /**
   * The state the plan itself read, when it had to read the item anyway: the "before" of the output
   * and of `noop`, at no request. `read` is then only ever the read after the write. Never hand the
   * plan's state out through `read`: without `noop` or `--diff` its first call is the read after.
   */
  first?: State;
  /** One read of the state the write is about. Without `first`, called before the send only for `noop` or `--diff`, and after it only when `after` gave nothing. */
  read?: () => Promise<State>;
  /**
   * The site needs a moment until a read shows a change: `read` is then made again after a pause
   * while a field of `sets` reads otherwise than asked (without `sets`: while everything reads as
   * before). `true`: at most 4 reads, after 0.3, 0.9 and 2.8 s. The last one counts.
   */
  settle?: true | { reads: number; pauseMs: number };
  /** A sentence when the wanted state is already there: `book 12 is already titled "Dune"`. Needs `read` or `first`. */
  noop?: (before: State) => string | undefined;
  /** The read command that shows the item, for the help lines. */
  check?: string;
  help?: string[];
}

/** The requests of a plan, one or several, each with its words. */
function stepsOf(path: string, plan: WritePlan): WriteStep[] {
  if (plan.steps && plan.operation) throw new Error(`write plan of "${path}": \`operation\` or \`steps\`, not both`);
  if (plan.steps?.length) return plan.steps;
  if (!plan.operation) throw new Error(`write plan of "${path}": it names no request (\`operation\`, or \`steps\`)`);
  return [{ says: plan.effect, operation: plan.operation, input: plan.input ?? {} }];
}

/** The fields the caller asked for that the state shows otherwise. A field the state does not hold cannot be judged. */
const otherwise = (sets: State | undefined, state: State): Array<[string, string]> => Object.entries(sets ?? {}).filter(([key, value]) => key in state && String(state[key]) !== String(value));

/** The site refused the request as a whole, before it looked at the change; or its answer has another form, which is for the maintain skill. */
const believed = (code: string): boolean => ["AUTH_REQUIRED", "RATE_LIMITED", "BLOCKED"].includes(code) || code.endsWith("_CHANGED");

/** The pauses of `settle: true` between its reads. */
export const SETTLE_MS = [300, 900, 2800] as const;

/** Read the state after a write; with `settle`, again after a pause until it shows the change. */
async function readAfter(plan: WritePlan, before: State | undefined): Promise<State> {
  const read = plan.read as () => Promise<State>;
  // Most changes show within half a second: look again soon first, and later with longer pauses.
  const { reads, pauseMs } = plan.settle === true ? { reads: 4, pauseMs: 0 } : (plan.settle ?? { reads: 1, pauseMs: 0 });
  for (let made = 1; ; made++) {
    const state = await read();
    const shows = plan.sets ? otherwise(plan.sets, state).length === 0 : !before || diffState(before, state).length > 0;
    if (shows || made >= reads) return state;
    await new Promise((done) => setTimeout(done, plan.settle === true ? SETTLE_MS[made - 1] : pauseMs));
  }
}

/** Some steps are done and others are not, or the first of several may be: the error that says exactly which. */
export function halfway(plan: Pick<WritePlan, "target" | "resumes">, steps: WriteStep[], at: number, error: AxiError, mayBeSent: boolean, now: State | undefined, look: string[]): KitError {
  const failed = steps[at] as WriteStep;
  return new KitError(
    `${at} of ${steps.length} steps were done, then '${failed.says}' ${mayBeSent ? "lost its answer" : "failed"}: ${error.message}`,
    error.code,
    [...error.suggestions.filter((line) => line !== NOTHING_CHANGED), ...look, ...(plan.resumes ? [] : ["Do not repeat the command before you have looked: it would send the steps again that are done"])],
    {
      retry: error.code === "BLOCKED" ? retryHint(error.code) : plan.resumes ? "yes: the command sends only the steps that are missing" : "no: look first",
      fields: {
        target: plan.target,
        outcome: at > 0 ? "partial" : "unknown",
        done: at > 0 ? steps.slice(0, at).map((step) => step.says) : "none for certain",
        not_done: steps.slice(at).map((step, i) => (i === 0 && mayBeSent ? `${step.says} (its answer was lost: it may be done)` : step.says)),
        ...(now ? { now } : {}),
      },
    },
  );
}

export interface WriteDefinition {
  spec: CommandSpec;
  /**
   * For a change whose item cannot be read before and after, so that the plan has no `read`: why, and the command to look with
   * instead (`a new comment has no state before it: \`<bin> post comments <post>\` shows it`). The command then has no `--diff`, its
   * help says this sentence, and the skill names it among the exceptions. `verify-nav` finds a command that lacks it.
   */
  noDiff?: string;
  /**
   * Work out the target and the request. It runs for a dry run too, so it never sends a write. It
   * reads only what the request cannot be built or its target not be named without.
   */
  plan: (parsed: Parsed) => Promise<WritePlan>;
}

/** The second flag of every write command. */
export const DIFF_FLAG: FlagSpec = { name: "diff", type: "boolean", desc: "Read the item before the change too, and print before and after of every field that differs (one more request)" };

/** What a run sends, one request or several, as a dry run prints it. */
export async function wouldSend(client: SiteClient, steps: WriteStep[], numbered: boolean): Promise<unknown> {
  if (!numbered) return client.plan((steps[0] as WriteStep).operation, (steps[0] as WriteStep).input);
  return Promise.all(steps.map(async (step, i) => ({ step: `${i + 1}. ${step.says}`, ...(await client.plan(step.operation, step.input)) })));
}

/** For `verify-nav`: did the plan of this run know how to read its item back? The test harness names the file. */
function logPlan(site: Site, path: string, reads: boolean): void {
  const file = process.env[`${site.envPrefix}_PLAN_LOG`];
  if (file) appendFileSync(file, `${JSON.stringify({ path, reads })}\n`);
}

export function defineWrite<Id extends string>(api: Api<Id>, definition: WriteDefinition): Command {
  const { noDiff } = definition;
  const spec: CommandSpec = {
    ...definition.spec,
    kind: "write",
    flags: [...(definition.spec.flags ?? []), DRY_RUN_FLAG, ...(noDiff ? [] : [DIFF_FLAG])],
    ...(noDiff ? { renamed: { ...definition.spec.renamed, "--diff": `No --diff here: ${noDiff}` } } : {}),
    notes: [...(definition.spec.notes ?? []), ...(noDiff ? [`No --diff here: ${noDiff}`] : []), "Changes state: run it when the user asked for this change. --dry-run prints the exact request and does not send it"],
  };
  return {
    spec,
    run: async (parsed): Promise<Output> => {
      const dryRun = flagBool(parsed, "dry-run");
      const diff = flagBool(parsed, "diff");
      const plan = await definition.plan(parsed);
      const steps = stepsOf(spec.path, plan);
      logPlan(api.site, spec.path, Boolean(plan.read));
      if (plan.noop && !plan.read && !plan.first) throw new Error(`write plan of "${spec.path}": noop needs read`);
      if (dryRun) {
        const client = api.client();
        const reads = client.sent.reads;
        return {
          dry_run: "nothing was sent",
          ...(reads ? { read_first: readsLine(reads) } : {}),
          target: plan.target,
          effect: plan.effect,
          ...(plan.unchecked ? { not_checked: plan.unchecked } : {}),
          would_send: await wouldSend(client, steps, Boolean(plan.steps)),
        };
      }
      if (diff && !plan.read) usage("this command cannot read its item back, so there is no --diff", plan.check ? [`Run \`${plan.check}\` before and after instead`] : []);

      const before = plan.first ?? (plan.read && (plan.noop || diff) ? await plan.read() : undefined);
      const already = before ? plan.noop?.(before) : undefined;
      if (already) return { result: `${already} (no-op)`, target: plan.target, outcome: "no-op" };

      const look = plan.check ? [`Run \`${plan.check}\` to see ${plan.target} as it is now`] : [];
      const unknownHelp = [...look, "Do not repeat the command before you have looked: it may have been applied"];
      const unknown = { retry: "no: look first", fields: { target: plan.target, outcome: "unknown" } };
      let lost: string | undefined;
      let refused: string | undefined;
      const { writes } = api.client().sent;
      let after: State | undefined;
      let readBack = false;
      const answers: unknown[] = [];
      try {
        for (const step of steps) {
          const { data, response } = await api.client().exchange(step.operation, step.from ? step.from(answers) : step.input);
          answers.push(data);
          if (answers.length === steps.length) after = plan.after?.(data, response);
        }
      } catch (error) {
        // A request that may have reached the site before the connection failed is neither applied nor refused: look.
        const mayBeSent = error instanceof KitError && error.code === "NETWORK_ERROR" && error.meta?.sent === "maybe";
        const at = answers.length;
        if (steps.length > 1 && isAxiError(error) && at < steps.length && (at > 0 || mayBeSent)) {
          // The last answer alone was lost: what the item shows now decides whether everything is done.
          const now = plan.read ? await readAfter(plan, before).catch(() => undefined) : undefined;
          if (!(mayBeSent && at === steps.length - 1 && now && plan.sets && otherwise(plan.sets, now).length === 0)) throw halfway(plan, steps, at, error, mayBeSent, now, look);
          after = now;
          readBack = true;
        }
        if (!mayBeSent) {
          // Nothing was done yet: an ordinary refusal, with the step it belongs to.
          if (steps.length > 1 && at === 0 && error instanceof KitError && api.client().sent.writes > writes)
            throw new KitError(error.message, error.code, error.suggestions, { ...(error.retry ? { retry: error.retry } : {}), ...(error.meta ? { meta: error.meta } : {}), fields: { ...error.fields, failed_step: `1 of ${steps.length}: ${(steps[0] as WriteStep).says}` } });
          const { read, sets = {} } = plan;
          if (!isAxiError(error) || !read || readBack || steps.length > 1 || !Object.keys(sets).length || believed(error.code) || api.client().sent.writes === writes) throw error;
          const now = await read().catch(() => undefined);
          const asked = (state: State | undefined): boolean => Boolean(state) && Object.entries(sets).every(([key, value]) => String(state?.[key]) === String(value));
          if (!now || !asked(now) || asked(before)) throw error;
          after = now;
          readBack = true;
          refused = error.message;
        } else if (!plan.read) fail("NETWORK_ERROR", `the connection failed while ${plan.target} was being changed`, unknownHelp, unknown);
        else lost = error.message;
      }

      if (plan.read && !readBack && (lost || !after)) {
        try {
          after = await readAfter(plan, before);
          readBack = true;
        } catch (error) {
          if (!isAxiError(error) || error.code === "AUTH_REQUIRED") throw error;
          if (lost) fail("NETWORK_ERROR", `the connection failed while ${plan.target} was being changed, and it could not be read back`, unknownHelp, unknown);
          return { result: `${plan.done}: the site accepted the request`, target: plan.target, outcome: "unknown", changed: `could not be read back (${error.code}): ${error.message}`, help: [...new Set([...error.suggestions.filter((line) => line !== NOTHING_CHANGED), ...unknownHelp])] };
        }
      }

      const out: Output = { result: plan.done, target: plan.target };
      // What was asked for and reads back otherwise. A field the state after does not hold cannot be judged.
      const state = after ?? {};
      const differs = after ? otherwise(plan.sets, state) : [];
      if (after && before) {
        // Both sides are the site's own data: what differs is what changed.
        const changes = diffState(before, after);
        if (lost && changes.length === 0) fail("NETWORK_ERROR", `the connection failed while ${plan.target} was being changed; it reads exactly as before`, unknownHelp, unknown);
        if (changes.length === 0) out.result = `${plan.done}: the site accepted the request`;
        out.outcome = changes.length && !differs.length ? "applied" : "unknown";
        Object.assign(out, changed(changes, `nothing: the site accepted the request, but ${plan.target} reads exactly as before`));
      } else if (after) {
        // No state from before: the fields the write set, as the site shows them now.
        const keys = plan.sets && !plan.whole ? Object.keys(plan.sets).filter((key) => key in state) : Object.keys(state);
        if (lost && differs.length) fail("NETWORK_ERROR", `the connection failed while ${plan.target} was being changed; the site does not show the change`, unknownHelp, unknown);
        out.outcome = differs.length || (lost && !plan.sets) ? "unknown" : "applied";
        out.changed = keys.map((what) => ({ what, after: state[what] as string }));
      } else {
        out.result = `${plan.done}: the site accepted the request`;
        out.outcome = "accepted";
        out.changed = plan.sets ? Object.entries(plan.sets).map(([what, value]) => ({ what, sent: value })) : "not read back: the site accepted the request";
      }
      if (after) out.as_of = asOf(new Date(), readBack ? "read back from the site after the request" : "from the site's answer to the request");
      if (lost) out.note = "the site's answer to the request was lost; the state above was read back from the site";
      if (refused) out.note = `the site answered with an error, but ${plan.target} reads as asked for: ${refused}`;
      if (differs.length) out.note = `not as asked: ${differs.map(([key, value]) => `${key} is ${JSON.stringify(state[key])}, asked for ${JSON.stringify(value)}`).join("; ")}`;
      const help = out.outcome === "unknown" ? unknownHelp : [...(plan.help ?? [])];
      if (help.length) out.help = help;
      return out;
    },
  };
}

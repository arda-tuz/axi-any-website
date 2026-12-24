import { asOf, dict, dicts, flagBool, isAxiError, plural, str, truncate, type CallInput, type Command, type CommandSpec, type Dict, type FlagSpec, type Output, type Parsed, usage, type PositionalSpec } from "axi-site-kit";
import { link, short } from "../../ids.ts";
import { iconOf } from "../../records.ts";
import { api } from "./api.ts";
import { locate, type Place } from "./place.ts";

export const BIN = "notion-axi";
export const DATABASE: PositionalSpec = { name: "database", desc: "Its id, link (also of a view, a data source or a page that holds one) or exact title", required: true };
export const SOURCE: FlagSpec = { name: "source", type: "string", value: "<name|id>", desc: "The data source, in a database with several (default: the one of the view, else the first)" };
export const WHERE: FlagSpec = { name: "where", type: "repeat", value: "<filter>", desc: 'Which rows: "Status = Done and Due < today"; repeat for more, all must hold' };
export const FILTER: FlagSpec = { name: "filter", type: "string", value: "<json>", desc: "A filter object of the official API, as it is" };

export const place = async (parsed: Parsed, index = 0): Promise<Place> => {
  const source = parsed.flags.source;
  return locate(parsed.positionals[index] as string, typeof source === "string" ? { source } : {});
};
export const targetText = (at: Place): string => `database '${at.title}'${at.sources.length > 1 ? `, data source '${at.source.name}'` : ""} ${link(at.database)}`;
export const address = (at: Place): string => `${link(at.database)}${at.view ? `?v=${short(at.view)}` : ""}`;
export const quote = (text: string): string => (/^[\w./:-]+$/.test(text) ? text : `'${text.replace(/'/g, "'\\''")}'`);

export const asJson = (text: string, what: string): Dict => {
  try {
    const read: unknown = JSON.parse(text);
    if (typeof read === "object" && read !== null) return read as Dict;
  } catch {
    // said below
  }
  return usage(`${what} is not a JSON object`);
};

/** Text for the official API: at most 2000 characters in one piece. */
export const pieces = (text: string): Dict[] => (text.match(/[\s\S]{1,2000}/g) ?? []).map((content) => ({ type: "text", text: { content } }));

export const iconValue = (given: string): Dict | null => {
  if (given === "" || given === "none") return null;
  if (/^https?:/.test(given)) return { type: "external", external: { url: given } };
  const native = /^(?:icons\/)?([a-z][\w-]*?)(?:_([a-z]+))?$/.exec(given);
  return native ? { type: "icon", icon: { name: native[1], color: native[2] ?? "gray" } } : { type: "emoji", emoji: given };
};
/** An icon in the form `--icon` takes: Notion's own ones are kept as the address of a picture. */
export const iconText = (record: Dict | undefined): string => iconOf(record).replace(/^\/icons\/(.+)\.svg$/, "$1");
export const coverValue = (given: string): Dict | null => (given === "" || given === "none" ? null : { type: "external", external: { url: given } });

// ---- one command, many requests ----

/** The official API takes 180 requests a minute: the first ones go at once, the rest at the pace it allows. */
const BURST = 40;
const PER_SECOND = 2.8;
const AT_ONCE = 6;

export interface Job {
  /** The row or thing, as the failure list names it. */
  name: string;
  operation: string;
  input: CallInput;
}
export interface Done {
  job: Job;
  answer?: unknown;
  error?: string;
}

const wait = (ms: number): Promise<void> => new Promise((resolve) => setTimeout(resolve, ms));

/** Send all of them, a few at once. One that fails does not stop the others. */
export async function sendAll(jobs: Job[]): Promise<Done[]> {
  const call = api.call as (id: string, input: CallInput) => Promise<unknown>;
  const started = Date.now();
  const out: Done[] = [];
  let next = 0;
  const worker = async (): Promise<void> => {
    while (next < jobs.length) {
      const at = next++;
      const job = jobs[at] as Job;
      const due = started + Math.max(0, (at - BURST) / PER_SECOND) * 1000;
      if (due > Date.now()) await wait(due - Date.now());
      for (let again = 0; ; again++) {
        try {
          out[at] = { job, answer: await call(job.operation, job.input) };
          break;
        } catch (error) {
          if (!isAxiError(error)) throw error;
          // Other tools of the account share the limit. A request that was turned away has changed nothing.
          if (error.code === "RATE_LIMITED" && again < 6) await wait(10_000);
          else {
            out[at] = { job, error: error.message };
            break;
          }
        }
      }
    }
  };
  await Promise.all(Array.from({ length: Math.min(AT_ONCE, jobs.length) }, worker));
  return out;
}

/** The output of a change of many things, in the words every other write uses. */
export async function runMany(parsed: Parsed, many: { target: string; effect: string; done: (count: number) => string; jobs: Job[]; row: (done: Done) => Dict; rowsName?: string; weigh?: (job: Job) => number; /** A request for many things that was refused as a whole: the same things, each in a request of its own. */ apart?: (job: Job) => Job[] | undefined; extra?: Output; help?: string[] }): Promise<Output> {
  const size = many.weigh ?? (() => 1);
  const total = many.jobs.reduce((sum, job) => sum + size(job), 0);
  if (flagBool(parsed, "dry-run")) {
    const first = many.jobs[0] as Job;
    return { dry_run: "nothing was sent", target: many.target, effect: many.effect, requests: many.jobs.length, ...many.extra, would_send_first: await (api.plan as (id: string, input: CallInput) => Promise<unknown>)(first.operation, first.input) };
  }
  const first = await sendAll(many.jobs);
  const apart = first.map((one) => (one.error === undefined ? undefined : many.apart?.(one.job)));
  const all = [...first.filter((_, i) => !apart[i]), ...(await sendAll(apart.flatMap((jobs) => jobs ?? [])))];
  const bad = all.filter((one) => one.error !== undefined);
  const good = all.filter((one) => one.error === undefined);
  const count = good.reduce((sum, one) => sum + size(one.job), 0);
  if (bad.length) process.exitCode = 1;
  return {
    result: many.done(count) + (bad.length ? `; ${total - count} failed` : ""),
    target: many.target,
    outcome: bad.length ? (count ? "partial" : "not applied") : "applied",
    ...many.extra,
    ...(good.length ? { [many.rowsName ?? "changed"]: good.flatMap((one) => { const made = many.row(one); return Array.isArray(made.rows) ? dicts(made.rows) : [made]; }) } : {}),
    ...(bad.length ? { failed: bad.map((one) => ({ what: one.job.name, why: one.error })) } : {}),
    as_of: asOf(undefined, "from the site's answers to the requests"),
    ...(many.help ? { help: many.help } : {}),
  };
}

/** A command that is one plain change for one thing and `runMany` for several. */
export const orMany = (single: Command, many: (parsed: Parsed) => Promise<Output | undefined>): Command => ({ spec: single.spec, run: async (parsed) => (await many(parsed)) || single.run(parsed) });

export const cut = (text: string, full: boolean, max = 200): string => (full ? text : truncate(text, max).text);
export { dict, plural, str, type CommandSpec };

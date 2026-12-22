import { core } from "../core/instance.ts";
import type { IndexRecord } from "../ledger/model.ts";

export type Effect = "read" | "write" | "unknown";

export interface ReadWrite {
  rw: Effect | "mixed";
  /**
   * What the verdict rests on: `declared` (the agent passed {write} to mark()), `method` (the HTTP
   * method), `operation` (a GraphQL operation type) or `name` (the operation or path name reads like a
   * mutation). `none` for unknown. The words of an action label are never evidence.
   */
  basis: "declared" | "method" | "operation" | "name" | "none";
}

const discOf = (rec: IndexRecord): { disc?: string; key?: string; value?: string } | null => (rec.disc ? { disc: rec.disc, ...(rec.discAt ? { key: rec.discAt.key, value: rec.discAt.value } : {}) } : null);

/** The name a request goes by inside its URL: the discriminator's value, else the last literal path segment. */
export const operationName = (rec: IndexRecord): string => core.opName(discOf(rec), rec.path);

/** `mutation`: the name's last part has a mutation word and does not start with a fetch word. `fetch`: it starts with one. */
export const nameReads = core.nameReads;

/**
 * Read or write for one request, from what the request is: its HTTP method, its GraphQL operation type,
 * its operation name, and what the agent declared. Anything ambiguous is `unknown`, never `read`.
 * The rule itself is in the shared core: the page's `check()` answers with the same one.
 */
export function recordRw(rec: IndexRecord): ReadWrite {
  const { rw, basis } = core.effect(rec.method, discOf(rec), rec.path, rec.write);
  return { rw, basis };
}

export function groupRw(records: IndexRecord[]): ReadWrite {
  const each = records.map(recordRw);
  const kinds = new Set(each.map((x) => x.rw));
  if (kinds.has("read") && kinds.has("write")) return { rw: "mixed", basis: "declared" };
  if (kinds.has("write")) return each.find((x) => x.rw === "write") as ReadWrite;
  // One call nobody vouched for keeps the whole endpoint unknown.
  if (kinds.has("unknown")) return { rw: "unknown", basis: "none" };
  return each[0] ?? { rw: "unknown", basis: "none" };
}

export interface SideEffect {
  rec: IndexRecord;
  strength: "likely" | "possible";
  why: string;
}

/**
 * Requests that fired during an action the agent declared a read ({write: false}) and that look
 * state-changing. `likely`: the method or the name says so. `possible`: a non-GET with a name that says nothing.
 * A non-GET whose name starts with a fetch word, or a GraphQL query, is counted in `fetchLike` and left out.
 */
export function sideEffects(records: IndexRecord[]): { found: SideEffect[]; fetchLike: IndexRecord[]; readActions: number } {
  const found: SideEffect[] = [];
  const fetchLike: IndexRecord[] = [];
  const actions = new Set<string>();
  for (const rec of records) {
    if (rec.write !== false || rec.action === null) continue;
    actions.add(rec.action);
    if (rec.kind === "ws" || rec.kind === "sse") continue;
    const method = rec.method.toUpperCase();
    const name = operationName(rec);
    const named = nameReads(name);
    const gqlType = /^gql:(query|mutation|subscription|persisted)\b/.exec(rec.disc ?? "")?.[1];
    if (method === "PUT" || method === "PATCH" || method === "DELETE") found.push({ rec, strength: "likely", why: `${method} request` });
    else if (gqlType === "mutation") found.push({ rec, strength: "likely", why: "GraphQL mutation" });
    else if (named === "mutation") found.push({ rec, strength: "likely", why: `the name "${name}" reads like a mutation${method === "GET" ? ", although it is a GET" : ""}` });
    else if (method === "GET" || method === "HEAD" || method === "OPTIONS") continue;
    else if (named === "fetch" || gqlType === "query") fetchLike.push(rec);
    else found.push({ rec, strength: "possible", why: `${method} request${name ? ` whose name "${name}" says nothing either way` : " with no operation name"}` });
  }
  found.sort((a, b) => (a.strength === b.strength ? a.rec.n - b.rec.n : a.strength === "likely" ? -1 : 1));
  return { found, fetchLike, readActions: actions.size };
}

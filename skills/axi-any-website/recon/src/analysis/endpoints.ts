import { createHash } from "node:crypto";
import { core } from "../ledger/ingest.ts";
import type { IndexRecord } from "../ledger/model.ts";
import { classifyGroup, classifyRecord, type Noise } from "./noise.ts";
import { groupRw, type ReadWrite } from "./rw.ts";

/**
 * An endpoint is what a CLI command would call: method + host + path template
 * + discriminator. The discriminator keeps the operations of a single-URL API
 * (RPC, GraphQL, tRPC) apart; the template folds ids into one path.
 */
export interface Endpoint {
  id: string;
  method: string;
  host: string;
  template: string;
  disc?: string;
  protocol?: string;
  identity: string;
  records: IndexRecord[];
  noise: Noise | null;
  rw: ReadWrite;
  /** True when a `{var}` slot was inferred from sibling paths with the same response shape. */
  inferredTemplate: boolean;
}

export interface Analysis {
  endpoints: Endpoint[];
  byN: Map<number, Endpoint>;
}

const SEP = "\u0001";

export function analyze(records: IndexRecord[]): Analysis {
  // Step 1: fold id-like segments by their look (numbers, UUIDs, long hex, long mixed tokens).
  const groups = new Map<string, { method: string; host: string; segs: string[]; disc?: string; protocol?: string; records: IndexRecord[] }>();
  for (const rec of records) {
    const segs = core.pathTemplate(rec.path).split("/");
    const key = [rec.method, rec.host, segs.join("/"), rec.disc ?? ""].join(SEP);
    let g = groups.get(key);
    if (!g) {
      g = { method: rec.method, host: rec.host, segs, records: [] };
      if (rec.disc) g.disc = rec.disc;
      if (rec.protocol) g.protocol = rec.protocol;
      groups.set(key, g);
    }
    g.records.push(rec);
  }

  // Step 2: fold word-like ids (`/users/alice`, `/users/bob`, `/users/carol`). Paths that differ in one
  // literal segment are one endpoint only when at least three of them answer with the same JSON shape:
  // two different operations rarely do, three do not by accident.
  const inferred = new Set<string>();
  let changed = true;
  while (changed) {
    changed = false;
    const buckets = new Map<string, string[]>();
    for (const [key, g] of groups) {
      const sig = g.records.find((r) => r.res.sig?.startsWith("json"))?.res.sig;
      if (!sig || g.disc) continue;
      g.segs.forEach((seg, i) => {
        if (seg === "" || seg.startsWith("{")) return;
        const wild = g.segs.map((s, j) => (j === i ? "*" : s)).join("/");
        const bucket = [g.method, g.host, wild, sig, String(i)].join(SEP);
        buckets.set(bucket, [...(buckets.get(bucket) ?? []), key]);
      });
    }
    for (const [bucket, keys] of buckets) {
      if (keys.length < 3 || !keys.every((k) => groups.has(k))) continue;
      const i = Number(bucket.split(SEP)[4]);
      const first = groups.get(keys[0] as string) as NonNullable<ReturnType<typeof groups.get>>;
      const segs = first.segs.map((s, j) => (j === i ? "{var}" : s));
      const merged = { method: first.method, host: first.host, segs, records: keys.flatMap((k) => (groups.get(k) as typeof first).records) };
      for (const k of keys) groups.delete(k);
      const key = [merged.method, merged.host, segs.join("/"), ""].join(SEP);
      const prior = groups.get(key);
      if (prior) prior.records.push(...merged.records);
      else groups.set(key, merged);
      inferred.add(key);
      changed = true;
      break;
    }
  }

  const endpoints: Endpoint[] = [];
  const byN = new Map<number, Endpoint>();
  const labelled = new Set(records.filter((r) => r.action !== null).map((r) => r.cap));
  for (const [key, g] of groups) {
    g.records.sort((a, b) => a.n - b.n);
    const template = g.segs.join("/") || "/";
    const identity = `${g.method} ${g.host}${template}${g.disc ? ` ${g.disc}` : ""}`;
    // One reason has to hold for every call of the endpoint; otherwise the group test decides.
    const each = g.records.map(classifyRecord);
    const noise = each.every((n) => n !== null) ? (each[0] as Noise) : classifyGroup(g.records, labelled);
    const ep: Endpoint = {
      id: createHash("sha1").update(identity).digest("hex").slice(0, 6),
      method: g.method,
      host: g.host,
      template,
      identity,
      records: g.records,
      noise,
      rw: groupRw(g.records),
      inferredTemplate: inferred.has(key),
    };
    if (g.disc) ep.disc = g.disc;
    if (g.protocol) ep.protocol = g.protocol;
    endpoints.push(ep);
    for (const rec of g.records) byN.set(rec.n, ep);
  }
  endpoints.sort((a, b) => (a.records[0] as IndexRecord).n - (b.records[0] as IndexRecord).n);
  return { endpoints, byN };
}

/** Distinct action labels of a set of records, in order of first use. */
export function actionsOf(records: IndexRecord[]): string[] {
  const out: string[] = [];
  for (const r of records) if (r.action !== null && !out.includes(r.action)) out.push(r.action);
  return out;
}

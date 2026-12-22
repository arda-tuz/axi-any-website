import { core } from "../core/instance.ts";
import type { BodyFile, IndexRecord } from "../ledger/model.ts";
import { credSlot, valueKind } from "./creds.ts";
import { slotsOf } from "./slots.ts";

export interface Link {
  n: number;
  slot: string;
  value: string;
  /** `parameter`: an item of a list the page showed. `reference`: a single generated field. `credential`: a credential a response issued. */
  kind: "parameter" | "reference" | "credential";
  from: number;
  at: string;
}

/** A value a site generates (an id, a key), as opposed to a word or a small number that repeats by chance. */
const generated = (v: string): boolean => {
  if (/^\d+$/.test(v)) return v.length >= 4;
  if (core.segKind(v) !== null) return true;
  return v.length >= 8 && /\d/.test(v) && /[A-Za-z]/.test(v) && /^[A-Za-z0-9_.:-]+$/.test(v) && !core.wordy(v);
};

const usable = (v: string, inList: boolean): boolean => {
  if (v.length < 2 || v.length > 512) return false;
  if (/^(true|false|null|\[\]|\{\})$/.test(v)) return false;
  if (inList) return /^\d+$/.test(v) ? v.length >= 2 : v.length >= 3;
  return generated(v);
};

/**
 * For every request, the values it sent that an EARLIER response had already
 * shown (after agent-browser's `link_requests`, see NOTICE): that is where a
 * CLI gets them from. Slots holding headers are left out except for
 * credentials, which are matched by their value against what earlier responses issued.
 */
export function linkRequests(records: IndexRecord[], loadBody: (n: number) => BodyFile | null): Link[] {
  const links: Link[] = [];
  // value -> where earlier responses showed it
  const shown = new Map<string, { n: number; at: string; list: boolean }[]>();
  const sentBy = new Map<number, Set<string>>();
  const segments: { n: number; segs: Set<string> }[] = [];
  const issued: { n: number; v: string; at: string }[] = [];
  /** The first request that sent each credential value. */
  const firstSent = new Map<string, number>();

  const index = (n: number, value: unknown, at: string, list: boolean, budget: { left: number }): void => {
    if (budget.left <= 0) return;
    if (typeof value === "string" || typeof value === "number") {
      const text = String(value);
      if (text.length < 2 || text.length > 512) return;
      budget.left--;
      const entry = shown.get(text) ?? [];
      if (!entry.some((e) => e.n === n)) entry.push({ n, at, list });
      shown.set(text, entry);
    } else if (Array.isArray(value)) {
      for (const item of value.slice(0, 500)) index(n, item, `${at}[]`, true, budget);
    } else if (value && typeof value === "object") {
      for (const [k, v] of Object.entries(value)) {
        // Keys of an id-keyed map are values too.
        if (core.segKind(k)) index(n, k, `${at}{key}`, true, budget);
        index(n, v, `${at}.${k}`, list, budget);
      }
    }
  };

  for (const rec of [...records].sort((a, b) => a.n - b.n)) {
    const body = loadBody(rec.n);
    const slots = slotsOf(rec, body);
    const mine = new Set<string>();
    const segs = new Set<string>();
    for (const [slot, value] of slots) {
      if (value === null || typeof value === "boolean") continue;
      const text = String(value);
      if (slot.startsWith("path[")) segs.add(text);
      if (slot.startsWith("header.") || slot === "body" || credSlot(slot, value)) continue;
      mine.add(text);
      const sources = (shown.get(text) ?? []).filter((s) => s.n < rec.n && !(sentBy.get(s.n)?.has(text) ?? false));
      if (sources.length === 0) continue;
      // The latest response that holds the value supplies it; a list is preferred over a single field.
      const source = [...sources].reverse().find((s) => s.list) ?? (sources[sources.length - 1] as (typeof sources)[number]);
      if (!usable(text, source.list)) continue;
      // The site's own structure (`api`, `v2`, a section name): a segment of a path requested before that response.
      if (segments.some((s) => s.n <= source.n && s.segs.has(text))) continue;
      links.push({ n: rec.n, slot, value: text, kind: source.list ? "parameter" : "reference", from: source.n, at: source.at });
    }
    for (const c of rec.creds ?? []) {
      // A response issued a credential only when no request had sent that value before it: an answer that
      // repeats a token the page already holds (an echo, a refreshed copy of the same value) is not its origin.
      const src = issued.find((i) => i.v === c.v);
      const before = firstSent.get(c.v);
      if (before === undefined) firstSent.set(c.v, rec.n);
      if (src && (before === undefined || before > src.n) && !links.some((l) => l.n === rec.n && l.slot === c.at)) links.push({ n: rec.n, slot: c.at, value: `${valueKind(c.v)}, ${c.v.length} chars`, kind: "credential", from: src.n, at: src.at });
    }
    sentBy.set(rec.n, mine);
    segments.push({ n: rec.n, segs });
    for (const i of rec.issued ?? []) issued.push({ n: rec.n, v: i.v, at: i.at });
    const response = body?.response;
    if (response && response.value !== undefined) index(rec.n, response.value, "$", false, { left: 20000 });
    for (const frame of body?.frames ?? []) if (frame.d === "in" && frame.value !== undefined) index(rec.n, frame.value, "frame$", false, { left: 2000 });
  }
  return links;
}

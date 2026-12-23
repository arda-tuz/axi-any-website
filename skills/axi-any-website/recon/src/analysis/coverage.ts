import { readFileSync } from "node:fs";
import { fail } from "../errors.ts";
import type { IndexRecord, Meta } from "../ledger/model.ts";
import type { Analysis } from "./endpoints.ts";

export interface Feature {
  id: string;
  name: string;
  /** Exact action labels that belong to the feature, when the inventory lists them. */
  actions: string[];
}

export interface CoverageRow {
  feature: string;
  status: "captured" | "only noise" | "marked, no request" | "not captured";
  requests: number;
  endpoints: string;
  actions: string;
}

const norm = (text: string): string =>
  text
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "");

/**
 * An inventory is the list of features the page offers. Accepted forms:
 * JSON (`[...]` or `{"features": [...]}`, items are strings or
 * `{id, name?, actions?}`), or text with one feature per line
 * (`id: description`, `id<TAB>description`, Markdown bullets and check boxes
 * allowed, `#` lines and blank lines skipped).
 */
export function readInventory(file: string): Feature[] {
  let text: string;
  try {
    text = readFileSync(file, "utf8");
  } catch (error) {
    fail("IO_ERROR", `cannot read the inventory ${file}: ${(error as Error).message}`);
  }
  const features: Feature[] = [];
  const add = (id: string, name: string, actions: string[] = []): void => {
    const clean = id.trim();
    if (clean && !features.some((f) => norm(f.id) === norm(clean))) features.push({ id: clean, name: name.trim(), actions });
  };
  const trimmed = text.trim();
  if (trimmed.startsWith("[") || trimmed.startsWith("{")) {
    let parsed: unknown;
    try {
      parsed = JSON.parse(trimmed);
    } catch (error) {
      fail("BAD_INPUT", `the inventory ${file} is not valid JSON: ${(error as Error).message}`);
    }
    const list = Array.isArray(parsed) ? parsed : (parsed as { features?: unknown }).features;
    if (!Array.isArray(list)) fail("BAD_INPUT", `the inventory ${file} has no feature list`, ['Use `[...]` or `{"features": [...]}`; an item is a string or `{"id": "...", "name": "...", "actions": ["..."]}`']);
    for (const item of list) {
      if (typeof item === "string") add(item, "");
      else if (item && typeof item === "object") {
        const o = item as Record<string, unknown>;
        const id = o.id ?? o.feature ?? o.name;
        if (typeof id === "string") add(id, typeof o.name === "string" && o.name !== id ? o.name : typeof o.title === "string" ? o.title : "", Array.isArray(o.actions) ? o.actions.filter((a): a is string => typeof a === "string") : []);
      }
    }
  } else {
    for (const raw of text.split("\n")) {
      const line = raw.replace(/^\s*(?:[-*+]|\d+[.)])\s+/, "").replace(/^\[[ xX]\]\s*/, "").trim();
      if (!line || line.startsWith("#") || /^\|?\s*-{3,}/.test(line)) continue;
      const sep = /\t|:\s|\s-\s|\s\|\s/.exec(line);
      if (sep) add(line.slice(0, sep.index).replace(/^\|\s*/, ""), line.slice(sep.index + sep[0].length).replace(/\s*\|\s*$/, ""));
      else add(line, "");
    }
  }
  if (features.length === 0) fail("BAD_INPUT", `the inventory ${file} lists no feature`, ["One feature per line (`id: description`), or a JSON list"]);
  return features;
}

const matches = (feature: Feature, tag: string | undefined, action: string | null): boolean => {
  const id = norm(feature.id);
  // Labels the inventory lists settle it; then the feature given to mark(), which is the agent's own
  // statement; the label's first words are read only when neither says anything.
  if (action !== null && feature.actions.includes(action)) return true;
  if (tag !== undefined) return norm(tag) === id;
  if (action === null) return false;
  const label = norm(action);
  return label === id || label.startsWith(`${id}-`);
};

export function coverage(features: Feature[], records: IndexRecord[], analysis: Analysis, meta: Meta): { rows: CoverageRow[]; unmatched: string[] } {
  const marks = Object.values(meta.captures).flatMap((c) => c.marks ?? []);
  // Noise that comes under many actions follows the page's own rhythm (a poll, telemetry on a timer). It belongs to none of
  // them, whichever was marked when it fell due.
  const under = new Map<string, Set<string | null>>();
  for (const r of records) {
    const id = analysis.byN.get(r.n)?.id;
    if (id !== undefined) under.set(id, (under.get(id) ?? new Set()).add(r.action));
  }
  const ownRhythm = (r: IndexRecord): boolean => {
    const endpoint = analysis.byN.get(r.n);
    return Boolean(endpoint?.noise) && (under.get(endpoint?.id ?? "")?.size ?? 0) > 3;
  };
  const rows: CoverageRow[] = [];
  const used = new Set<string>();
  for (const feature of features) {
    const mine = records.filter((r) => matches(feature, r.feature, r.action) && !ownRhythm(r));
    const real = mine.filter((r) => !analysis.byN.get(r.n)?.noise);
    const marked = marks.filter((m) => matches(feature, m.feature, m.action));
    for (const r of mine) if (r.action !== null) used.add(r.action);
    for (const m of marked) used.add(m.action);
    const endpoints = [...new Set(real.map((r) => analysis.byN.get(r.n)?.id).filter((x): x is string => Boolean(x)))];
    const actions = [...new Set([...mine.map((r) => r.action).filter((a): a is string => a !== null), ...marked.map((m) => m.action)])];
    rows.push({
      feature: feature.name ? `${feature.id} (${feature.name})` : feature.id,
      status: real.length ? "captured" : mine.length ? "only noise" : marked.length ? "marked, no request" : "not captured",
      requests: real.length,
      endpoints: endpoints.join(" "),
      actions: actions.join("; "),
    });
  }
  const labels = [...new Set([...records.map((r) => r.action).filter((a): a is string => a !== null), ...marks.map((m) => m.action)])];
  return { rows, unmatched: labels.filter((l) => !used.has(l)) };
}

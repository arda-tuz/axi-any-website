import { analyze, type Analysis } from "../analysis/endpoints.ts";
import { flagString, type FlagSpec, type Parsed, type PositionalSpec } from "../args.ts";
import type { IndexRecord } from "../ledger/model.ts";
import { ledgerRoot, openSite, type Site } from "../ledger/store.ts";

export const SITE_ARG: PositionalSpec = { name: "site", desc: "Site name as given to `ingest`", required: true };
export const LIMIT_FLAG = (n: number): FlagSpec => ({ name: "limit", type: "int", desc: "Maximum rows to print", default: n });

export function open(parsed: Parsed): { root: string; site: Site; analysis: Analysis } {
  const root = ledgerRoot(flagString(parsed, "dir"));
  const site = openSite(root, parsed.positionals[0] as string);
  return { root, site, analysis: analyze(site.records) };
}

/** Flags to repeat in a suggested command so that it reaches the same ledger. */
export function carry(parsed: Parsed): string {
  const dir = flagString(parsed, "dir");
  return dir ? ` --dir ${/\s/.test(dir) ? JSON.stringify(dir) : dir}` : "";
}

/** `host/path?keys` of a record, with its discriminator: enough to recognise a call in a list. */
export function target(rec: IndexRecord): string {
  let keys: string[] = [];
  try {
    keys = [...new Set([...new URL(rec.url).searchParams.keys()])];
  } catch {
    // Listed without query keys.
  }
  return `${rec.host}${rec.path}${keys.length ? `?${keys.join(",")}` : ""}${rec.disc ? ` ${rec.disc}` : ""}`;
}

export function statusOf(rec: IndexRecord): string {
  return rec.error ? `ERR${rec.status ? ` ${rec.status}` : ""}` : rec.status === undefined ? "-" : String(rec.status);
}

export function cut(text: string, max: number): { text: string; cut: boolean; total: number } {
  if (text.length <= max) return { text, cut: false, total: text.length };
  return { text: `${text.slice(0, max)}\n... (truncated, ${text.length} chars total)`, cut: true, total: text.length };
}

export function pageOf<T>(rows: T[], limit: number, offset = 0): { rows: T[]; more: number } {
  const slice = rows.slice(offset, offset + Math.max(0, limit));
  return { rows: slice, more: rows.length - offset - slice.length };
}

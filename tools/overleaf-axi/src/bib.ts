import { dicts, str, usage, type Dict, type State } from "axi-site-kit";
import { short } from "./format.ts";

/** BibTeX entries: read from text, printed as text. */
export interface BibField { name: string; editableValue: string }
/** Where a field stands in the text: from its name to the end of its value, and where its value begins. */
interface Placed extends BibField { from: number; value: number; to: number }
export interface BibEntry { key: string; type: string; fields: Placed[]; raw: string; from: number; to: number }

/** The end of the group that begins at `at`; a brace behind a backslash is a sign of the text. */
function groupEnd(text: string, at: number): number {
  let depth = 0;
  for (let i = at; i < text.length; i += 1) {
    if (text[i] === "\\") i += 1;
    else if (text[i] === "{") depth += 1;
    else if (text[i] === "}" && (depth -= 1) === 0) return i;
  }
  return usage("a brace of the BibTeX text is never closed", [text.slice(at, at + 80)]);
}
function fieldsOf(body: string, start: number): Placed[] {
  const fields: Placed[] = [];
  let at = start;
  for (;;) {
    const name = /([\s,]*)([\w:.+-]+)\s*=\s*/y;
    name.lastIndex = at;
    const found = name.exec(body);
    if (!found) break;
    const from = at + (found[1] as string).length;
    const value = (at = name.lastIndex);
    const parts: string[] = [];
    for (;;) {
      if (body[at] === "{") {
        const end = groupEnd(body, at);
        parts.push(body.slice(at + 1, end));
        at = end + 1;
      } else if (body[at] === '"') {
        let end = at + 1;
        for (let depth = 0; end < body.length && !(body[end] === '"' && depth === 0); end += 1) {
          if (body[end] === "\\") end += 1;
          else if (body[end] === "{") depth += 1;
          else if (body[end] === "}") depth -= 1;
        }
        parts.push(body.slice(at + 1, end));
        at = end + 1;
      } else {
        const bare = /[^\s,#}]+/y;
        bare.lastIndex = at;
        parts.push(bare.exec(body)?.[0] ?? "");
        at = Math.max(at, bare.lastIndex);
      }
      const joined = /\s*#\s*/y;
      joined.lastIndex = at;
      if (!joined.exec(body)) break;
      at = joined.lastIndex;
    }
    fields.push({ name: (found[2] as string).toLowerCase(), editableValue: parts.join(""), from, value, to: at });
  }
  return fields;
}
/** Every entry of a BibTeX text; @comment, @string and @preamble are none. */
export function entriesOf(text: string): BibEntry[] {
  const found: BibEntry[] = [];
  for (const start = /@(\w+)\s*\{\s*/g; ; ) {
    const match = start.exec(text);
    if (!match) break;
    const end = groupEnd(text, text.indexOf("{", match.index));
    const type = (match[1] as string).toLowerCase();
    if (!["comment", "string", "preamble"].includes(type)) {
      const inside = text.slice(start.lastIndex, end);
      const comma = inside.indexOf(",");
      found.push({ type, key: (comma < 0 ? inside : inside.slice(0, comma)).trim(), fields: comma < 0 ? [] : fieldsOf(text.slice(0, end), start.lastIndex + comma + 1), raw: text.slice(match.index, end + 1), from: match.index, to: end + 1 });
    }
    start.lastIndex = end + 1;
  }
  return found;
}
/** A value with its abbreviations written out: a bare word that a `@string` of the text explains becomes its text in braces. */
function writtenOut(value: string, known: Map<string, string>): string {
  let out = "";
  for (let at = 0; at < value.length; ) {
    let end = at + 1;
    if (value[at] === "{") end = groupEnd(value, at) + 1;
    else if (value[at] === '"') {
      for (let depth = 0; end < value.length && !(value[end] === '"' && depth === 0); end += 1) {
        if (value[end] === "\\") end += 1;
        else if (value[end] === "{") depth += 1;
        else if (value[end] === "}") depth -= 1;
      }
      end += 1;
    } else end = at + (/^[^\s,#{}"]+/.exec(value.slice(at))?.[0].length ?? 1);
    const part = value.slice(at, end);
    const text = known.get(part.toLowerCase());
    out += text === undefined ? part : `{${text}}`;
    at = end;
  }
  return out;
}
/**
 * The entries of a text that has to hold some. Overleaf takes entries alone, so what a `@string` of the text stands for is
 * written into them.
 */
export function readBibtex(text: string): BibEntry[] {
  const known = new Map<string, string>();
  for (const start = /@string\s*\{/gi; ; ) {
    const match = start.exec(text);
    if (!match) break;
    const end = groupEnd(text, start.lastIndex - 1);
    for (const one of fieldsOf(text.slice(0, end), start.lastIndex)) known.set(one.name, (fieldsOf(`x = ${writtenOut(text.slice(one.value, one.to), known)}`, 0)[0] as Placed).editableValue);
    start.lastIndex = end + 1;
  }
  const places = known.size ? entriesOf(text).flatMap((one) => one.fields).toReversed() : [];
  const found = entriesOf(places.reduce((all, { value, to }) => all.slice(0, value) + writtenOut(all.slice(value, to), known) + all.slice(to), text));
  return found.length ? found : usage("the text holds no BibTeX entry", ["An entry looks like @article{key, title = {...}, author = {...}}"]);
}
/** What of a BibTeX text goes nowhere: lines of LaTeX for the bibliography, which Overleaf does not take with an entry. */
export const withoutPreamble = (text: string): string[] => (/@preamble\s*\{/i.test(text) ? ["Its @preamble was not added: Overleaf takes entries alone. In a project `overleaf-axi files edit` can put it into the .bib file"] : []);

/** Overleaf writes a field's text as `value` in a project and as `editableValue` in the library. */
export const valueOf = (field: Dict): string => str(field.editableValue ?? field.value);
export const fieldOf = (entry: Dict, name: string): string => valueOf(dicts(entry.fields).find((one) => str(one.name).toLowerCase() === name) ?? {});
export const printBibtex = (entry: Dict): string => `@${str(entry.type)}{${str(entry.key)},\n${dicts(entry.fields).map((one) => `  ${str(one.name)} = {${valueOf(one)}},\n`).join("")}}`;
const plainText = (tex: string): string => tex.replace(/[{}]/g, "");
export const bibRow = (entry: Dict, full: boolean): Dict => ({ key: str(entry.key), type: str(entry.type), title: short(plainText(fieldOf(entry, "title")), full, 120), author: short(plainText(fieldOf(entry, "author") || fieldOf(entry, "editor")), full, 80), year: fieldOf(entry, "year") || fieldOf(entry, "date").slice(0, 4) || "-", in: short(plainText(["journal", "journaltitle", "booktitle", "publisher", "school", "howpublished"].map((name) => fieldOf(entry, name)).find(Boolean) ?? ""), full, 80), doi: fieldOf(entry, "doi") || "-" });
export const BIB_COLUMNS = { columns: ["type", "title", "author", "year"], more: ["in", "doi"] };
export const bibState = (entry: Dict | undefined): State => (entry ? { key: str(entry.key), type: str(entry.type), ...Object.fromEntries(dicts(entry.fields).map((one) => [str(one.name), short(valueOf(one), false, 200)])) } : { key: "none" });

export interface BibChange { set: string[]; unset: string[]; key: string | undefined; type: string | undefined }
/** No change: `changedEntry` then gives the entry in the form that Overleaf takes. */
export const SAME: BibChange = { set: [], unset: [], key: undefined, type: undefined };
/**
 * The same change made in the text itself, so that all else stays letter by letter: Overleaf's own "edit" writes the entry
 * anew and empties each field that is a word of BibTeX, such as `month = oct`.
 */
export function rewriteEntry(text: string, one: BibEntry, change: BibChange): string {
  const wanted = changedEntry(one as unknown as Dict, change);
  const cuts: Array<[from: number, to: number, put: string]> = [];
  if (wanted.key !== one.key) {
    const at = text.indexOf(one.key, text.indexOf("{", one.from));
    cuts.push([at, at + one.key.length, wanted.key]);
  }
  if (wanted.type !== one.type) cuts.push([one.from + 1, one.from + 1 + one.type.length, wanted.type]);
  for (const field of one.fields) {
    const now = wanted.fields.find((each) => each.name.toLowerCase() === field.name);
    if (!now) cuts.push([field.from, field.to + (/^\s*,[ \t]*\r?\n?[ \t]*/.exec(text.slice(field.to, one.to))?.[0].length ?? 0), ""]);
    else if (now.editableValue !== field.editableValue) cuts.push([field.value, field.to, `{${now.editableValue}}`]);
  }
  const last = one.fields.at(-1);
  const fresh = wanted.fields.filter((each) => !one.fields.some((old) => old.name === each.name.toLowerCase()));
  if (fresh.length) {
    const gap = last ? (/\s*$/.exec(text.slice(one.from, last.from))?.[0] || " ") : "\n  ";
    const at = last ? last.to : one.to - 1;
    cuts.push([at, at, `${last ? "" : /,\s*$/.test(text.slice(one.from, at)) ? "" : ","}${fresh.map((each) => `${last ? "," : ""}${gap}${each.name} = {${each.editableValue}}`).join(last ? "" : ",")}${last ? "" : "\n"}`]);
  }
  return cuts.sort((a, b) => b[0] - a[0] || b[1] - a[1]).reduce((all, [from, to, put]) => all.slice(0, from) + put + all.slice(to), text);
}

/** An entry with some fields set, some taken out, another key or type: `--set year=2027 --unset note --key new --type book`. */
export function changedEntry(entry: Dict, change: BibChange): { key: string; type: string; fields: BibField[] } {
  const fields = dicts(entry.fields).map((one) => ({ name: str(one.name), editableValue: valueOf(one) }));
  for (const each of change.set) {
    const cut = each.indexOf("=");
    if (cut < 1) usage(`'${each}' sets nothing`, ["Write --set year=2027, once for each field"]);
    const [name, value] = [each.slice(0, cut).trim(), each.slice(cut + 1)];
    const old = fields.find((one) => one.name.toLowerCase() === name.toLowerCase());
    if (old) old.editableValue = value;
    else fields.push({ name, editableValue: value });
  }
  const missing = change.unset.filter((name) => !fields.some((one) => one.name.toLowerCase() === name.toLowerCase()));
  if (missing.length) usage(`the entry has no field ${missing.join(", ")}`, [`Its fields: ${fields.map((one) => one.name).join(", ")}`]);
  return { key: change.key ?? str(entry.key), type: change.type ?? str(entry.type), fields: fields.filter((one) => !change.unset.some((name) => name.toLowerCase() === one.name.toLowerCase())) };
}

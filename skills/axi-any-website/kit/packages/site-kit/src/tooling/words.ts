import { decode, encode } from "@toon-format/toon";
import { decodeEntities } from "../rich-text.ts";
import { ToolError, type SkillProject } from "./project.ts";
import { commandOfRow, runBuilt, type AnswerLine } from "./run-command.ts";

/**
 * site-kit words <row id> -- <bin> <command...>
 *
 * Is any text lost between the site's answer and the command's output? Runs one read command of the
 * built CLI, takes the raw answers the site gave to this very run, and lists every word of their text
 * fields that the output does not have, by field. A comparison by eye finds what one looks for; this
 * finds the shared post, the video title and the caption nobody thought of.
 *
 * A field counts as text when one of its values holds more than one word; then its one-word values
 * count as well. Ids, dates, addresses and code words of the site are left out by that rule. HTML is
 * taken apart here in the plainest way, on purpose without the kit's own `htmlText`: a command that uses
 * that one must not be judged by it. A field that the command leaves out on purpose is in the list too: say
 * so in the row, or print it.
 *
 * The answers are in a temporary folder of this user while the command runs, and nothing is stored.
 */
const WORD = /[\p{L}\p{M}\p{N}]+/gu;
const wordsOf = (text: string): string[] => (text.normalize("NFKC").toLowerCase().match(WORD) ?? []);
const TAG = /<\/?[a-z][^>]*>/gi;
/** The words of a text or of HTML. One that touches a tag may go on behind it (`un<b>usual</b>`): `part`. */
function wordsIn(text: string): { word: string; part: boolean }[] {
  if (!/<\/?[a-z][^>]*>/i.test(text)) return wordsOf(decodeEntities(text)).map((word) => ({ word, part: false }));
  const shown = text.replace(/<(script|style)\b[\s\S]*?<\/\1\s*>/gi, " ").replace(/<!--[\s\S]*?-->/g, " ");
  const captions = [...shown.matchAll(/\s(?:alt|title)\s*=\s*(?:"([^"]*)"|'([^']*)')/gi)].map((m) => m[1] ?? m[2] ?? "");
  const pieces = shown.split(TAG).map(decodeEntities);
  return [
    ...pieces.flatMap((piece) => {
      const words = wordsOf(piece);
      return words.map((word, i) => ({ word, part: (i === 0 && /^[\p{L}\p{M}\p{N}]/u.test(piece)) || (i === words.length - 1 && /[\p{L}\p{M}\p{N}]$/u.test(piece)) }));
    }),
    ...captions.flatMap((caption) => wordsOf(decodeEntities(caption)).map((word) => ({ word, part: false }))),
  ];
}
/** Text a person reads: more than one word, and no address, date or JSON. */
const isText = (text: string): boolean => {
  const flat = decodeEntities(text.replace(TAG, " ")).trim();
  return /\p{L}{2}\S*\s+\S*[\p{L}\p{N}]/u.test(flat) && !/^(?:https?:\/\/\S+|\w{3}, \d{1,2} \w{3} \d{4}.*|\w{3} \w{3} \d{1,2} [\d:]+ .*)$/.test(flat);
};

/** Every string of a value with the path of its field (`items[].title`); a string that holds JSON is read as that JSON. */
function strings(value: unknown, path: string, take: (path: string, text: string) => void): void {
  if (typeof value === "string") {
    if (/^\s*[[{]/.test(value)) {
      try {
        return strings(JSON.parse(value), path, take);
      } catch {
        // Text that begins with a bracket.
      }
    }
    return take(path, value);
  }
  if (Array.isArray(value)) for (const item of value) strings(item, `${path}[]`, take);
  else if (value !== null && typeof value === "object") for (const [key, item] of Object.entries(value)) strings(item, path ? `${path}.${key}` : key, take);
}

function outputWords(stdout: string): Set<string> {
  const found = new Set<string>();
  const add = (text: string): void => {
    for (const word of wordsOf(text)) found.add(word);
  };
  try {
    // Decoded, so that an escaped line end or quote does not glue two words together.
    const parsed = /^\s*[[{]/.test(stdout) ? (JSON.parse(stdout) as unknown) : decode(stdout);
    strings(parsed, "", (_, text) => add(text));
  } catch {
    // A command that prints plain text.
  }
  add(stdout);
  return found;
}

export interface LostField {
  field: string;
  /** Words of the field's values that the output lacks, each once, in their order. */
  missing: string[];
  /** How many different words the field has in all. */
  of: number;
}

/** The text fields of the answers, and for each the words the output does not have. */
export function lostWords(answers: AnswerLine[], stdout: string): { fields: number; words: number; lost: LostField[] } {
  const values = new Map<string, string[]>();
  for (const { operation, data } of answers) strings(data, "", (path, text) => void (text.trim() && values.set(`${operation} ${path}`, [...(values.get(`${operation} ${path}`) ?? []), text])));
  const printed = outputWords(stdout);
  const all = [...printed].join(" ");
  const lost: LostField[] = [];
  let fields = 0;
  let words = 0;
  for (const [field, texts] of values) {
    if (!texts.some(isText)) continue;
    fields++;
    const own = new Map<string, boolean>();
    for (const { word, part } of texts.flatMap(wordsIn)) own.set(word, (own.get(word) ?? true) && part);
    words += own.size;
    const missing = [...own].filter(([word, part]) => !printed.has(word) && !(part && all.includes(word))).map(([word]) => word);
    if (missing.length) lost.push({ field, missing, of: own.size });
  }
  return { fields, words, lost };
}

export async function runWords(root: string, project: SkillProject, rowId: string, command: string[], force = false): Promise<void> {
  const site = project.api.site;
  const ran = await commandOfRow(root, project, rowId, command, `site-kit words <row id> -- ${site.bin} <command...>`, force);
  if (ran.kind === "write" || ran.spec.handsOver) throw new ToolError(`\`${site.bin} ${ran.path}\` is no command that reads: run \`words\` on the one that shows the item`);
  const run = await runBuilt(root, project, command, { answers: true });
  if (run.code !== 0) {
    process.stdout.write(run.stdout);
    throw new ToolError(`the command failed (exit code ${run.code}), so there is nothing to compare`);
  }
  const answers = run.answers.filter((answer) => typeof answer.data !== "string");
  const pages = run.answers.length - answers.length;
  if (answers.length === 0) throw new ToolError(run.sent.length === 0 ? "the command sent no request, so there is no answer to compare with" : "the site answered with pages or files only: `words` compares JSON answers and page data");
  const { fields, words, lost } = lostWords(answers, run.stdout);
  const missing = lost.reduce((sum, field) => sum + field.missing.length, 0);
  process.stdout.write(
    `${encode({
      words: `${missing} of ${words} words of ${fields} text fields are not in the output`,
      answers: answers.length,
      ...(pages ? { not_compared: `${pages} answer${pages === 1 ? "" : "s"} that ${pages === 1 ? "is a page" : "are pages"}, not data` } : {}),
      ...(lost.length ? { lost: lost.map((field) => ({ field: field.field, missing: `${field.missing.length} of ${field.of}`, words: field.missing.join(" ") })) } : {}),
      help: lost.length
        ? ["Each field here is printed by the command, or named in the row as left out on purpose", "A text cut with \"(truncated, N chars total)\" is in the list: run the command with its flag for the whole text"]
        : ["Nothing is lost for this item. Run it on the ugliest real one too: a table, code, a formula, a shared or quoted item"],
    })}\n`,
  );
}

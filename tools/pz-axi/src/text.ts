import { readFileSync } from "node:fs";
import { basename, extname, resolve } from "node:path";
import { dict, fail, flagBool, flagList, flagString, str, truncate, usage, type FlagSpec, type Parsed } from "axi-site-kit";
import { api } from "./api.ts";
import { htmlText } from "./render.ts";
import { checkedHtml, plainHtml, safeMarkdown, safePlain } from "./compose.ts";

/**
 * The text of a post, an answer, a followup or a reply, on its way in and out: what the user gives
 * (`--body`, `--body-file`, `--attach`), how each editor stores it, how it is printed, and the times
 * the page's forms take.
 *
 * The Markdown editor stores `<md>source</md>`, the rich text editor HTML, the plain text editor the text itself.
 */

/** One line of a text for output, cut at `max` with its full length. */
export const preview = (text: string, max = 200): string => {
  const t = truncate(text.replace(/\s+/g, " ").trim(), max);
  // A cut inside a surrogate pair would print half an emoji.
  return t.truncated ? `${t.text.slice(0, max).replace(/[\ud800-\udbff]$/, "")}... (${t.total} chars)` : t.text;
};

// ---------------------------------------------------------------------------------------------
// In

export function readLocal(path: string, what: string): Buffer {
  try {
    return readFileSync(resolve(path));
  } catch (error) {
    fail("IO_ERROR", `cannot read ${what} ${path}: ${(error as NodeJS.ErrnoException).code ?? String(error)}`, ["Check the path"]);
  }
}

/** `--text`: the third way to give a text, next to Markdown and rich text. */
export const TEXT_FLAG: FlagSpec = { name: "text", type: "string", value: "<text>", desc: "The text as plain text instead of --body: every character arrives as typed (<, &, *, #, `, <md>, line breaks), none is read as Markdown or HTML. The page still draws $$...$$ as a formula and shows several spaces as one (a Markdown code block keeps them)" };
/** The three editors of the page, for a command's `--editor`; `note` says which is the default. */
export const editorFlag = (note: string): FlagSpec => ({ name: "editor", type: "string", value: "<md|rte|plain>", choices: ["md", "rte", "plain"], desc: `md: Markdown editor; rte: rich text editor (the text is HTML); plain: plain text editor (the text as it is, but for <md>...</md> blocks). ${note}` });

/** The text given with `--text`: `stored` takes even an `<md>` in it for text. */
let typed: string | undefined;

/** The text the user gave (`--body`, `--body-file` or `--text`), or undefined; `noun`: what the page calls it (the details of a post, the text of an answer). */
export function bodyText(parsed: Parsed, noun: "details" | "text" = "details"): string | undefined {
  const body = flagString(parsed, "body");
  const file = flagString(parsed, "body-file");
  typed = flagString(parsed, "text");
  if ([body, file, typed].filter((one) => one !== undefined).length > 1) usage(`give the ${noun} with one of --body, --body-file and --text`);
  return file === undefined ? (typed ?? body) : readLocal(file, `the ${noun} file`).toString("utf8");
}

/** The editor the user chose: `--editor`, or the plain text editor by `--text`; undefined for the command's own default. */
export function editorOf(parsed: Parsed): string | undefined {
  const editor = flagString(parsed, "editor");
  if (flagString(parsed, "text") === undefined) return editor;
  if (editor !== undefined && editor !== "plain") usage(`--text is plain text, --editor ${editor} is not: give the text with --body for that editor`);
  return "plain";
}

const MIME: Record<string, string> = {
  ".txt": "text/plain", ".md": "text/markdown", ".csv": "text/csv", ".json": "application/json", ".pdf": "application/pdf", ".zip": "application/zip",
  ".png": "image/png", ".jpg": "image/jpeg", ".jpeg": "image/jpeg", ".gif": "image/gif", ".webp": "image/webp", ".svg": "image/svg+xml",
  ".doc": "application/msword", ".docx": "application/vnd.openxmlformats-officedocument.wordprocessingml.document", ".xlsx": "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
  ".pptx": "application/vnd.openxmlformats-officedocument.presentationml.presentation", ".py": "text/x-python", ".java": "text/x-java", ".c": "text/x-c", ".cpp": "text/x-c++",
};
export const mimeOf = (path: string): string => MIME[extname(path).toLowerCase()] ?? "application/octet-stream";

export interface Upload {
  name: string;
  url: string;
  image: boolean;
}

export interface LocalFile {
  name: string;
  type: string;
  bytes: Buffer;
}

export const localFile = (path: string, what: string): LocalFile => ({ name: basename(path), type: mimeOf(path), bytes: readLocal(path, what) });

/** The editor's Insert file: the site answers the address the text then links. */
export async function uploadFile(nid: string, file: LocalFile): Promise<Upload> {
  const answer = dict(await api.call("upload-file", { body: { file: file.bytes.toString("base64"), type: file.type, name: file.name, nid } }));
  return { name: str(answer.name, file.name), url: str(answer.url), image: file.type.startsWith("image/") };
}

/** Upload each `--attach` file (at the same time). In a dry run nothing is sent: the links are placeholders. */
export async function uploads(parsed: Parsed, nid: string): Promise<Upload[]> {
  const files = flagList(parsed, "attach").map((path) => localFile(path, "the file to attach"));
  if (flagBool(parsed, "dry-run")) return files.map((file) => ({ name: file.name, url: `<address of ${file.name}, given by the upload when sent>`, image: file.type.startsWith("image/") }));
  return Promise.all(files.map((file) => uploadFile(nid, file)));
}

/** How the editor links an uploaded file: Markdown `[name](url)` / `![name](url)`, or HTML (a followup's editor sends the anchor alone, a post's one in a paragraph). */
export function linkOf(file: Upload, editor: string, inline = false): string {
  if (editor === "md") return file.image ? `![${file.name}](${file.url})` : `[${file.name}](${file.url})`;
  const href = file.url.replace(/&/g, "&amp;");
  if (file.image) return `<p><img src="${href}" alt="${file.name}" /></p>`;
  const anchor = `<a href="${href}" target="_blank" rel="noopener">${file.name}</a>`;
  return inline ? anchor : `<p>${anchor}</p>`;
}

/** The stored text of what the user gave (src/compose.ts: nothing of it is lost on the way): inside `<md>` for the Markdown editor; links of uploads at the end. */
export function stored(text: string, editor: string, files: Upload[] = [], inline = false): string {
  const links = files.map((file) => linkOf(file, editor, inline));
  if (editor === "md") return `<md>${[safeMarkdown(text.trim()), ...links].filter(Boolean).join("\n\n")}</md>`;
  return [editor === "rte" ? checkedHtml(text) : text === typed ? plainHtml(text) : safePlain(text), ...links].filter(Boolean).join("");
}

/** Links of uploads added to a stored text as it is (inside its `<md>` when it has one). */
export function appendLinks(text: string, editor: string, files: Upload[]): string {
  if (!files.length) return text;
  const md = /^([\s\S]*?)<md>([\s\S]*)<\/md>\s*$/.exec(text);
  if (md) return `${md[1] ?? ""}<md>${[(md[2] ?? "").trimEnd(), ...files.map((file) => linkOf(file, "md"))].filter(Boolean).join("\n\n")}</md>`;
  return `${text}${files.map((file) => linkOf(file, editor === "md" ? "rte" : editor)).join("")}`;
}

// ---------------------------------------------------------------------------------------------
// Read back

/** The start of a stored text, on one line. */
export const detailsOf = (content: unknown): string => preview(htmlText(content)) || "(empty)";

/** `detailsOf` a text the site answered a write with; when its rest is not what was sent, it says from where on. */
export function readBack(now: unknown, sent: string): string {
  const shown = detailsOf(now);
  const flat = (text: unknown): string => htmlText(text).replace(/\s+/g, " ").trim();
  const [has, had] = [flat(now), flat(sent)];
  if (has === had || shown !== detailsOf(sent)) return shown;
  let at = 0;
  while (has[at] === had[at]) at++;
  return `${shown} (from character ${at + 1} on it reads "${has.slice(at, at + 40)}", not "${had.slice(at, at + 40)}" as sent)`;
}

// ---------------------------------------------------------------------------------------------
// Times

/** The page's client time: "12/21/2026, 4:20:30 PM" (the browser's en-US local time). */
export const clientTime = (): string => new Date().toLocaleString("en-US").replace(/[\u202f\u00a0]/g, " ");

const WHEN = /^(\d{4})-(\d{2})-(\d{2})[ T](\d{2}):(\d{2})(?::00)?\s*(Z|UTC|[+-]\d{2}:?\d{2})?$/i;

/**
 * Epoch milliseconds of a time given as `YYYY-MM-DD HH:MM` (UTC unless it ends in an offset such as
 * `+03:00`). The page's time menus offer only whole and half hours, and only from now on.
 */
export function timeOf(text: string, flag: string, now = Date.now()): number {
  const m = WHEN.exec(text.trim());
  if (!m) usage(`--${flag} takes a time as YYYY-MM-DD HH:MM (UTC, or with an offset such as +03:00), not '${text}'`, [`Example: --${flag} "2027-01-15 09:30"`]);
  const [, y, mo, d, h, mi, zone] = m;
  const offset = !zone || /^(z|utc)$/i.test(zone) ? "Z" : zone.length === 5 ? `${zone.slice(0, 3)}:${zone.slice(3)}` : zone;
  const ms = Date.parse(`${y}-${mo}-${d}T${h}:${mi}:00${offset}`);
  if (Number.isNaN(ms)) usage(`--${flag}: '${text}' is not a real date and time`);
  if (mi !== "00" && mi !== "30") usage(`--${flag}: the page offers whole and half hours only (:00 or :30), not :${mi}`);
  if (ms <= now) usage(`--${flag}: ${text} is not in the future (the page's date picker starts today, at the next half hour)`);
  return ms;
}

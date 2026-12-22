import { cursorView, flagBool, flagList, pickFields, plural, usage, type CursorView, type Dict, type FlagSpec, type Output, type Parsed } from "axi-site-kit";
import { LOOK } from "./look.ts";
import { contextOf, shortRow, wholeRow } from "./post.ts";
import { whole } from "./whole.ts";

/** A list of posts as every command prints it: cut rows for an overview, with `--full` everything; `--fields` chooses columns. */

/** `has` belongs to the cut rows, `attached` to the full ones. */
export const COLUMNS = ["by", "at", "text", "has", "attached", "replies", "reposts", "quotes", "likes", "views", "you", "context"];
export const LINK_NOTE = "The link of a post is https://x.com/i/status/<id>";

export const FULL: FlagSpec = { name: "full", type: "boolean", desc: "Every word of every post, the quoted text, and the addresses of all attachments" };
/** The flags of a list of posts; `own` are the columns only this list has. */
export const shapeFlags = (own: string[] = []): FlagSpec[] => [FULL, { name: "fields", type: "list", value: "<a,b>", desc: "Only these columns (id is always there)", choices: [...own, ...COLUMNS], always: ["id"] }, LOOK];

export const ALL: FlagSpec = { name: "all", type: "boolean", desc: "Everything down to where X stops, whatever --limit says; it waits between its requests" };

export interface Shape {
  full: boolean;
  fields: string[];
  /** The flags again, for the command that goes on below. */
  again: string;
}
export function shapeOf(parsed: Parsed): Shape {
  const [full, fields] = [flagBool(parsed, "full"), flagList(parsed, "fields")];
  const wrong = full ? "has" : "attached";
  if (fields.includes(wrong)) usage(`the column ${wrong} is there ${full ? "without" : "with"} --full only`);
  return { full, fields, again: `${full ? " --full" : ""}${fields.length ? ` --fields ${fields.join(",")}` : ""}${flagBool(parsed, "look") ? " --look" : ""}` };
}

/** One row. Without a post: X names it but does not show it, and it keeps its place. */
export function postLine({ id, post }: { id: string; post?: Dict | undefined }, full: boolean): Output {
  if (post) return { ...(full ? wholeRow(post) : shortRow(post)), context: contextOf(post) };
  return { id, by: "-", at: "-", text: "(X does not show this post: deleted, protected or withheld)", [full ? "attached" : "has"]: "-", replies: "-", reposts: "-", quotes: "-", likes: "-", views: "-", you: "-", context: "-" };
}
/** The rows of a list. With `--full` the texts that X cut inside other posts are read first, in one request for all of them. */
export const postLines = async (rows: Array<{ id: string; post?: Dict | undefined }>, full: boolean): Promise<Output[]> => (full ? await whole(rows) : rows).map((row) => postLine(row, full));
export const chosen = (rows: Output[], fields: string[]): Output[] => (fields.length ? (pickFields(rows as Array<Record<string, unknown>>, fields, ["id"]) as Output[]) : rows);

const CUT = /\.\.\. \((?:more than )?\d+ characters in all\)$/;
/** A list of posts on the screen. When texts in it are cut, `help` says so and how to read them. */
export function postsView(list: CursorView<Output>): Output {
  const cut = list.rows.filter((row) => CUT.test(String(row.text ?? ""))).length;
  return cursorView(cut ? { ...list, help: [`${plural(cut, "text")} here ${cut === 1 ? "is" : "are"} cut: \`x-axi post <id>\` prints one whole, --full on this command all of them`, ...(list.help ?? [])] } : list);
}

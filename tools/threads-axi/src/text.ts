import { existsSync, readFileSync } from "node:fs";
import { flagString, usage, type FlagSpec, type Parsed } from "axi-site-kit";

/** The composer of the page takes 500 characters in one post. */
export const MOST = 500;
export const lengthOf = (text: string): number => [...text].length;

/** What a command is to write: `--text`, or a file for a longer one. */
export const textFlags = (what: string): FlagSpec[] => [
  { name: "text", type: "string", value: "<text>", desc: `${what}. Lines and @names work as they are written` },
  { name: "text-file", type: "string", value: "<path>", desc: "The same from a text file" },
];
export function textOf(parsed: Parsed): string | undefined {
  const [text, file] = [flagString(parsed, "text"), flagString(parsed, "text-file")];
  if (text !== undefined && file !== undefined) usage("--text or --text-file, not both");
  if (file !== undefined && !existsSync(file)) usage(`no such file: ${file}`);
  const given = file === undefined ? text : readFileSync(file, "utf8");
  if (given !== undefined && !given.trim()) usage("the text is empty");
  return given;
}
export const needText = (parsed: Parsed): string => textOf(parsed) ?? usage("the text is missing", ['Give --text "..." or --text-file <path>']);

import { existsSync, readFileSync } from "node:fs";
import { flagString, usage, type FlagSpec, type Parsed } from "axi-site-kit";

/** What a command is to write: `--text`, or a file for a longer one. */
export const textFlags = (what: string): FlagSpec[] => [
  { name: "text", type: "string", value: "<text>", desc: `${what}. An empty line begins a new paragraph; \`**bold**\` and \`*italic*\` work, and \`[words](https://...)\` arrives as \`words (https://...)\`: Substack keeps no words on a link` },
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

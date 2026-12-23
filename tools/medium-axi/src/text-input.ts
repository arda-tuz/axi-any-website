import { readFileSync } from "node:fs";
import { flagString, usage, type FlagSpec, type Parsed } from "axi-site-kit";

/** Text from a flag or a file, as every command here takes it. */
export const TEXT_FLAGS: FlagSpec[] = [
  { name: "text", type: "string", value: "<text>", desc: "The text" },
  { name: "text-file", type: "string", value: "<path>", desc: "The text from a file instead" },
];
export function textOf(parsed: Parsed): string {
  const [text, file] = [flagString(parsed, "text"), flagString(parsed, "text-file")];
  if ((text === undefined) === (file === undefined)) usage("give either --text or --text-file");
  let read = text ?? "";
  if (file !== undefined)
    try {
      read = readFileSync(file, "utf8");
    } catch {
      usage(`cannot read '${file}'`);
    }
  if (!read.trim()) usage("the text is empty");
  return read.trim();
}

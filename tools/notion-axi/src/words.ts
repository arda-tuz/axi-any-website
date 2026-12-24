import { flagList, type Parsed } from "axi-site-kit";
import { parseRef } from "./ids.ts";

/**
 * `<target>... <property=value>...`, the one form in which every command takes properties: a word with a `=` that is no id and no link is
 * a property; the first word is always what is acted on. `--set` says the same for a page whose title could be taken for a property.
 */
export function wordsOf(parsed: Parsed): { names: string[]; set: string[] } {
  const isValue = (word: string, i: number): boolean => i > 0 && word.includes("=") && !parseRef(word);
  return { names: parsed.positionals.filter((word, i) => !isValue(word, i)), set: [...parsed.positionals.filter(isValue), ...flagList(parsed, "set")] };
}

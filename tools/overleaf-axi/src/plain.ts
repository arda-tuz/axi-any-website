import { oneLine, type Output, type Parsed } from "axi-site-kit";

/**
 * LaTeX as it is. The structured output would write every backslash twice and every line end as `\n`; an agent that copies
 * from it into `files edit` would then look for text that is not there. So a text comes after a short head and a line of
 * dashes, untouched. `--json` gives the same as one structured answer.
 */
export async function plain(parsed: Parsed, head: Record<string, string | number | undefined>, text: string): Promise<Output> {
  const kept = Object.fromEntries(Object.entries(head).filter(([, value]) => value !== undefined));
  if (parsed.json) return { ...kept, text };
  const lines = Object.entries(kept).map(([key, value]) => `${key}: ${oneLine(String(value), 2_000)}`);
  await new Promise<void>((written) => process.stdout.write(`${[...lines, "---", text].join("\n")}${text.endsWith("\n") ? "" : "\n"}`, () => written()));
  process.exit(0);
}

export interface Part { text: string; first: number; last: number; of: number }
/** Lines `first` to `last` of a text; without a wish, as many whole lines as fit. */
export function partOf(text: string, range: [number, number] | undefined, room: number): Part {
  const lines = text.split("\n");
  if (lines.length > 1 && lines.at(-1) === "") lines.pop();
  if (range) {
    const [first, last] = [Math.min(range[0], lines.length), Math.min(range[1], lines.length)];
    return { text: lines.slice(first - 1, last).join("\n"), first, last, of: lines.length };
  }
  let used = 0;
  let last = 0;
  while (last < lines.length && (last === 0 || used + (lines[last] as string).length + 1 <= room)) used += (lines[last++] as string).length + 1;
  return { text: lines.slice(0, last).join("\n"), first: 1, last, of: lines.length };
}
/** Each line with its number, as an editor shows it. */
export const numbered = (part: Part): string => part.text.split("\n").map((line, i) => `${String(part.first + i).padStart(String(part.last).length)}  ${line}`).join("\n");

/**
 * What changed between two versions of a text, in one line a reader can check: words that went stand in
 * `[-...-]`, words that came in `{+...+}`, with a few words around each change; `...` stands for what
 * stayed the same.
 */

const CONTEXT = 4;

/** Words with the white space after them, so that joining them gives the text back. */
const tokens = (text: string): string[] => text.match(/\s*\S+/g) ?? [];

interface Step {
  kind: "same" | "gone" | "new";
  words: string[];
}

/** The longest common run of words, by the table when it is small enough, else by the common start and end alone. */
function steps(before: string[], after: string[]): Step[] {
  let head = 0;
  while (head < before.length && head < after.length && before[head] === after[head]) head++;
  let tail = 0;
  while (tail < before.length - head && tail < after.length - head && before[before.length - 1 - tail] === after[after.length - 1 - tail]) tail++;
  const a = before.slice(head, before.length - tail);
  const b = after.slice(head, after.length - tail);
  const out: Step[] = [];
  const push = (kind: Step["kind"], word: string): void => {
    const last = out.at(-1);
    if (last?.kind === kind) last.words.push(word);
    else out.push({ kind, words: [word] });
  };
  for (const word of before.slice(0, head)) push("same", word);
  if (a.length * b.length > 4_000_000) {
    for (const word of a) push("gone", word);
    for (const word of b) push("new", word);
  } else {
    const width = b.length + 1;
    const table = new Uint32Array((a.length + 1) * width);
    const at = (i: number, j: number): number => table[i * width + j] as number;
    for (let i = a.length - 1; i >= 0; i--) for (let j = b.length - 1; j >= 0; j--) table[i * width + j] = a[i]?.trim() === b[j]?.trim() ? at(i + 1, j + 1) + 1 : Math.max(at(i + 1, j), at(i, j + 1));
    let [i, j] = [0, 0];
    while (i < a.length || j < b.length) {
      if (i < a.length && j < b.length && a[i]?.trim() === b[j]?.trim()) {
        push("same", b[j++] as string);
        i++;
      } else if (j >= b.length || (i < a.length && at(i + 1, j) >= at(i, j + 1))) push("gone", a[i++] as string);
      else push("new", b[j++] as string);
    }
  }
  for (const word of before.slice(before.length - tail)) push("same", word);
  return out;
}

/** The change from one text to the next; "" when their words are the same. */
export function wordDiff(before: string, after: string): string {
  const all = steps(tokens(before), tokens(after));
  if (!all.some((step) => step.kind !== "same")) return "";
  return all
    .map(({ kind, words }, i) => {
      const text = words.join("");
      const lead = /^\s*/.exec(text)?.[0] ?? "";
      if (kind === "gone") return `${lead}[-${text.trimStart()}-]`;
      if (kind === "new") return `${lead}{+${text.trimStart()}+}`;
      const first = i === 0;
      const last = i === all.length - 1;
      if (words.length <= (first || last ? CONTEXT : 2 * CONTEXT) + 1) return text;
      return `${first ? "" : words.slice(0, CONTEXT).join("")}${first ? "..." : " ..."}${last ? "" : words.slice(-CONTEXT).join("")}`;
    })
    .join("")
    .trim();
}

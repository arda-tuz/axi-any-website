import { usage } from "axi-site-kit";

/** Commands of TeX that begin with the letters of an escape: `\nabla` is no line break and `\theta` no tab. */
const TEX = new Set(
  ("nabla ne neq neg nu not notin ni nmid nexists nleq ngeq nless ngtr nsubseteq nsupseteq nparallel nRightarrow nLeftarrow nrightarrow nleftarrow natural nearrow nwarrow newline nonumber nolimits normalsize " +
    "theta tau times to top text textbf textit textrm texttt textsf textstyle tfrac tbinom tan tanh tilde therefore triangle triangleq triangleleft triangleright tag tiny thinspace thicksim thickapprox twoheadrightarrow").split(" "),
);

/**
 * A shell passes `\n` in plain quotes as two characters, and an agent means a line break by it. It is one, unless the text has a real
 * line break already: then every backslash stays. A command of TeX in a formula stays too. Where it can be read both ways (`C:\new`,
 * code, `\nabla` outside a formula, a tab before a word) the text is asked for in a form that cannot be misread, or, with `loose`, kept.
 */
export function unescaped(text: string, loose = false): string {
  if (text.includes("\n")) return text;
  const spans = (form: RegExp): Array<readonly [number, number]> => [...text.matchAll(form)].map((hit) => [hit.index, hit.index + hit[0].length] as const);
  const [formulas, exact] = [spans(/\$[^$]*\$/g), spans(/`[^`]*`|\b[A-Za-z]:\\\S*|\\\\\w\S*/g)];
  const inside = (all: Array<readonly [number, number]>, at: number): boolean => all.some(([from, to]) => at > from && at < to);
  return text.replace(/\\([nt])([a-z]+)?/g, (all, kind: string, word: string | undefined, at: number) => {
    // `\\n` is a backslash that was escaped already.
    if (text[at - 1] === "\\") return all;
    const tex = word !== undefined && TEX.has(kind + word);
    if (tex && inside(formulas, at)) return all;
    if (!inside(exact, at) && !tex && (word === undefined || kind === "n")) return `${kind === "n" ? "\n" : "\t"}${word ?? ""}`;
    if (loose) return all;
    return usage(`'${all}' can be a ${kind === "n" ? "line break" : "tab"}${word ? ` and '${word}'` : ""}, or a backslash and '${kind}${word ?? ""}'`, [
      "Give the text through a file or stdin, which is taken letter by letter: `--file <path>`, or `--file - <<'END'`",
      "Or write real line breaks in it: with one in the text, every backslash stays as it is",
    ]);
  });
}

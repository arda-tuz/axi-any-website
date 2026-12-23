import { defineGroupSkill } from "axi-site-kit";

/** What the two generated skills say about this group. */
export default defineGroupSkill({
  start: ["compile run", "compile look", "compile pdf"],
  sections: [{ heading: "Compiling", body: "`compile run` compiles and prints errors, warnings and the missing references with their lines; a mistake in the LaTeX is a result, not a failure of the command. `--last` uses the last compile instead of a new one. `compile where` and `compile source` go from a line to its place in the PDF and back. `compile output <project> output.bbl` is what arXiv wants." }],
  files: [
    { fact: "Compiling, output files, places, export", file: "`src/features/compile/commands.ts`" },
    { fact: "Reading the logs of LaTeX, BibTeX and Biber", file: "`src/features/compile/log.ts`" },
  ],
  facts: [
    { fact: "Output files live on `compiles.overleafusercontent.com` and need `clsiserverid` and `compileGroup`; `output.zip` is answered on the main host only", reliesOn: "`src/features/compile/commands.ts`" },
    { fact: "Compiling another file than the main one needs `rootResourcePath`", reliesOn: "`src/features/compile/commands.ts`" },
  ],
});

import { defineGroupSkill } from "axi-site-kit";

export default defineGroupSkill({
  sections: [{ heading: "Bringing things in", body: "Markdown goes through the official API in about a second; every other file goes through Notion's importer, which takes 5 to 15 seconds and is waited for. A CSV or an Excel file with `--to <database>` adds its rows to that database; to a page it makes a new one. A .zip makes a page for what is in it, and Notion leaves an `Import Log` page among the private pages." }],
  files: [{ fact: "Imports", file: "`src/features/import/commands.ts`, the kinds of files in `files.ts`" }],
  facts: [
    { fact: "An upload address names its own host under amazonaws.com and carries its own signature", reliesOn: "`storage` in `src/site.ts`, `uploadSteps` in `src/features/import/commands.ts`" },
    { fact: "Each kind of file has its task name: `importFile`, `zipImporterParent`, `parallelImportConfluenceExport`", reliesOn: "`importSteps` in `src/features/import/commands.ts`" },
  ],
});

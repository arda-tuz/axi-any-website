import { defineGroupSkill } from "axi-site-kit";

/** What the two generated skills say about this group. */
export default defineGroupSkill({
  start: ["file upload chart.png --to <page>", "file get <page> --out ./files"],
  sections: [
    { heading: "Files and pictures", body: "`file upload <path or address...> --to <page>` uploads and places in one call; `--after <block>`, `--as cover|icon` and `--property <name>` say where. An upload that is put nowhere is gone after an hour. `file get <page> --out <folder>` saves every file of a page. `file text <block>` reads a CSV, a text or a PDF (with `pdftotext` on this computer) without saving it. Notion turns spaces and letters such as ü in file names into `_`." },
  ],
  files: [{ fact: "Uploads, downloads, text of files", file: "`src/features/file/commands.ts`, `upload.ts`" }],
  facts: [
    { fact: "The page's store (`file.notion.com`) wants a cookie that a session can lack; the official API gives addresses that need none", reliesOn: "`file get` in `src/features/file/commands.ts`" },
    { fact: "Above 20 MB a file goes in parts of 10 MB and has to be completed", reliesOn: "`uploadSteps` in `src/features/file/upload.ts`" },
  ],
});

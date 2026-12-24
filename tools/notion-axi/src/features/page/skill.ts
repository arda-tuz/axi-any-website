import { defineGroupSkill } from "axi-site-kit";

/** What the two generated skills say about this group. */
export default defineGroupSkill({
  start: ["page <link, id or title>", "page edit <page> --replace \"in May\" --with \"in June\" --check \"Book the room\"", "page edit <page> --append \"## Next\\n- [ ] Call the bank\"", "page create \"Weekly plan\" --in <page> --file plan.md", "page set <page> Status=Done Due=2026-05-01"],
  sections: [
    {
      heading: "Pages",
      body: "`page <page>` prints the content as Notion's markdown, and `page edit` takes the same text: copy the words to change into `--replace` and `--after` as they were printed. One `page edit` can hold several `--replace ... --with ...`, `--check` and an addition. `--check \"Buy milk\"` ticks a to-do. A long page is cut at a line and says so: `--outline`, then `--section \"<heading>\"`, costs less than `--full`. In a database, `page create \"<title>\" Status=Done --in <database>` makes a row and `page set <page> Status=Done` changes one; several pages can be named at once. `page delete` goes to the trash, `page purge` is for good.",
    },
  ],
  files: [
    { fact: "Reading pages, links, analytics, export", file: "`src/features/page/read.ts`" },
    { fact: "Every change of a page", file: "`src/features/page/write.ts`" },
    { fact: "Sections, outline, comparing markdown", file: "`src/features/page/markdown.ts`" },
    { fact: "Icons, covers, parents, properties as given on the command line", file: "`src/features/page/values.ts`" },
  ],
  facts: [
    { fact: "Notion writes some markdown otherwise than it was sent; the answer to a change is compared by its letters, and what is missing is named", reliesOn: "`holds` in `src/features/page/markdown.ts`" },
    { fact: "The REST API refuses to change the home of a wiki; MCP update-page does it (`--wiki`)", reliesOn: "`page edit` in `src/features/page/write.ts`" },
    { fact: "REST and MCP each know only their own background tasks", reliesOn: "`page task` in `src/features/page/read.ts`" },
    { fact: "`purgeRecordTree` is refused on this plan; the trash window deletes for good with `deleteContentRecords` and `permanentlyDelete`", reliesOn: "`purgeAs` in `src/features/page/write.ts`" },
    { fact: "A wiki goes back to a page only in a transaction marked `isUndoTransaction`", reliesOn: "`page wiki` in `src/features/page/write.ts`" },
    { fact: "Verification needs the Business plan, except for a page in a wiki", reliesOn: "`page verify` in `src/features/page/write.ts`" },
  ],
});

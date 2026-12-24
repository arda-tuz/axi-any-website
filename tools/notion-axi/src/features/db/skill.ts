import { defineGroupSkill } from "axi-site-kit";

/** What the two generated skills say about this group. */
export default defineGroupSkill({
  start: ["db Tasks", "db query Tasks --where \"Status != Done and Due <= today\" --sort Due --columns \"Name, Status, Due\"", "db add Tasks \"Name=Write the report\" Status=Doing Due=2026-05-01", "db set Tasks --where \"Status = Doing and Due < today\" Status=Late"],
  sections: [
    {
      heading: "Databases and rows",
      body: 'Name a database by its id, any link or its exact title; titles are searched in the whole workspace, so take the id once you have it, above all for a change. `db <database>` gives the properties with their options, the views and the first rows. Then `db query <database> --columns "Name, Status" --where "Status != Done and Due < today" --sort Due`: `--where` takes `=`, `!=`, `~` (contains), `starts`, `ends`, `<`, `>`, `empty`, `me`, relative dates, `and`, `or`, `not` and brackets. `--count`, `--group-by` and `--total sum:Hours` add up without reading the rows. Related rows are ids unless you give `--resolve`. Many rows: `db add --rows <csv|json>`; all rows that fit: `db set <database> --where ... --set ...`. Reading, moving or deleting one row is `page`.',
    },
  ],
  files: [
    { fact: "Which database, data source and property a word means; what is kept for ten minutes", file: "`src/features/db/place.ts`" },
    { fact: "The filter language", file: "`src/features/db/filter.ts`" },
    { fact: "Queries, counts, groups, SQL", file: "`src/features/db/query.ts`" },
    { fact: "Rows: values, add, set", file: "`src/features/db/rows.ts`, `src/features/db/values.ts`" },
    { fact: "Databases, properties, data sources, trash", file: "`src/features/db/structure.ts`, `src/features/db/schema.ts`, `src/features/db/options.ts`" },
    { fact: "Templates, automations, forms", file: "`src/features/db/templates.ts`, `src/features/db/automations.ts`, `src/features/db/forms.ts`" },
  ],
  facts: [
    { fact: "The official API silently keeps the old name and color of an option that exists; only the page's own API changes them", reliesOn: "`changedOptions` in `src/features/db/options.ts`" },
    { fact: "The official API takes no comma in the name of an option, and no `null` for a cover", reliesOn: "`src/features/db/structure.ts`" },
    { fact: "A database with one data source is called what that data source is called; its block may still hold an older title", reliesOn: "`databaseTitle` in `src/features/db/place.ts`" },
    { fact: "MCP `create-pages` takes all of its rows or none, so refused rows are sent again one by one", reliesOn: "`db add` in `src/features/db/rows.ts`" },
    { fact: "`queryCollection` counts only through a view of the database, and says nothing for a filter it does not know", reliesOn: "`inPage` in `src/features/db/query.ts`" },
    { fact: "`deleteContentRecords` with `permanentlyDelete` deletes databases and data sources for good; `purgeRecordTree` is refused on this plan", reliesOn: "`db purge` in `src/features/db/structure.ts`" },
    { fact: "`saveDatabaseAutomationDefinition` refuses buttons: their actions are added and deleted one by one", reliesOn: "`db automation` in `src/features/db/automations.ts`" },
    { fact: "A new automation needs a `sourceActionId` in every action, or the site says only `Invalid input`", reliesOn: "`db automation` in `src/features/db/automations.ts`" },
  ],
});

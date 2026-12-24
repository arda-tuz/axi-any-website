import { defineGroupSkill } from "axi-site-kit";

/** What the two generated skills say about this group. */
export default defineGroupSkill({
  start: ["view query Tasks \"By status\""],
  sections: [
    {
      heading: "Views",
      body: "A view is named by its id, its link (`?v=`), or its database and then its name. `view query` runs it and takes everything `db query` takes. `view create` and `view set` have flags for the usual settings, with `--where` and `--sort` as in `db query`; `--configure` takes Notion's own view language for the rest (`notion-axi raw guide view-dsl-spec`). A view cannot change its type: make another and delete the first.",
    },
  ],
  files: [
    { fact: "Flags of a view in Notion's view language and in the official API", file: "`src/features/view/language.ts`" },
    { fact: "A view in words", file: "`src/features/view/read.ts`" },
  ],
  facts: [
    { fact: "MCP `fetch` of a database has all views with names in place of ids, in one request", reliesOn: "`readViews` in `src/features/view/read.ts`" },
    { fact: "A new form is answered without its id; it is the view that was not there before", reliesOn: "`view create` in `src/features/view/commands.ts`" },
    { fact: "`POST /v1/views/{id}/queries` gives ids of rows only, so the saved filter is run on the data source", reliesOn: "`db query` in `src/features/db/query.ts`" },
  ],
});

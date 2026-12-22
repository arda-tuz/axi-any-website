import { defineGroupSkill } from "axi-site-kit";

/** What the two generated skills say about this group. SCAFFOLD EXAMPLE. */
export default defineGroupSkill({
  start: ["books list", "books view"],
  sections: [
    {
      heading: "How the catalogue maps onto commands",
      body: "The catalogue page is `__BIN__ books`; a book's own page is `__BIN__ books view <id>`. Ids are the ones the list prints (`b-101`).",
    },
  ],
  files: [{ fact: "The example catalogue commands", file: "`src/features/books/`" }],
});

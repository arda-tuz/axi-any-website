import { defineGroupSkill } from "axi-site-kit";

/** What the two generated skills say about this group. */
export default defineGroupSkill({
  start: ["lists mine", "lists read"],
  sections: [
    {
      heading: "Lists",
      body: "A list is a named set of accounts whose posts are read together. `x-axi lists` prints those the owner made or follows; `lists read <list>` what one is and its posts, `lists members` and `lists followers` its people; `lists find <words>` and `lists of <person>` find others. A list is named by id, link, or the name of an own or followed one. `lists create` makes a PRIVATE list unless `--public` is given: X tells people who are put into a public list, and nobody learns of a private one. `lists edit`, `add`, `take-out` change an own list. `lists delete` has no undo; `lists follow` and `lists add` to a public list tell somebody. `lists pin`, `unpin` and `order` change the tabs of Home (lists, X's topics, communities).",
    },
  ],
  files: [
    { fact: "Finding and reading lists", file: "`src/features/lists/read.ts`; how a list is named and what it is: `src/features/lists/one.ts`" },
    { fact: "Create, edit, delete, add, take out, follow", file: "`src/features/lists/write.ts`" },
    { fact: "The pinned tabs of Home", file: "`src/features/lists/tabs.ts`; a tab as X describes it: `src/tabs.ts`" },
  ],
  facts: [
    { fact: "In a list of lists X leaves out the owner's id, and the number of members or followers when it is 0; an own list counts as followed", reliesOn: "`listRow` in `src/features/lists/one.ts`" },
    { fact: "A list that does not exist and a private one of somebody else answer alike: with the id alone", reliesOn: "`findList` in `src/features/lists/one.ts`" },
    { fact: "X's suggestions stand among the own lists, in the group `list-to-follow-module`", reliesOn: "`listsIn` in `src/features/lists/one.ts`" },
    { fact: "An update of a list and of the tabs replaces the whole object", reliesOn: "`edit` in `src/features/lists/write.ts`, `order` in `src/features/lists/tabs.ts`" },
    { fact: "A refused add or pin answers 200 with the type `...InvalidRequestResult` or `...ErrorResult`", reliesOn: "`after` of these commands" },
  ],
});

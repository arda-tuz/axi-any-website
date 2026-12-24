import { defineGroupSkill } from "axi-site-kit";

/** What the two generated skills say about this group. */
export default defineGroupSkill({
  start: ["block tick <page> \"call the bank\""],
  sections: [
    { heading: "Blocks", body: "`block tick <page> \"<words>\"` finds a to-do by its words, also inside closed toggles, and ticks it in one call. To change part of a page, take the id from `block <page> --find \"<words>\"` and use `block set`, `move` or `delete`; whole texts are the work of `page`. Rows of a simple table go by number, by the words in their first cell or by id (`block row-set <table> \"Milk\" --set \"Count=3\"`); a database is not a simple table: see `row`. A deleted block comes back with `block restore <id>`." },
  ],
  files: [
    { fact: "Blocks: list, change, move, tables, columns, synced blocks", file: "`src/features/block/commands.ts`; the tree of a page in `tree.ts`, texts in `inline.ts`" },
    { fact: "The invented Notion that the tests of block, comment, suggest, file, folder, skill and memory share", file: "`src/features/block/fake.ts`" },
  ],
  facts: [
    { fact: "`loadBlockSubtree` with `shallow: true` answers a page with all blocks, comments, reactions and people in one request", reliesOn: "`treeOf` in `src/features/block/tree.ts`" },
    { fact: "An append after a block answers with the new blocks and then every block below them", reliesOn: "`block add` in `src/features/block/commands.ts`" },
    { fact: "A transaction may not `update` at `properties`: a title is `set`, any other property wants `updateBlockPropertyValue`", reliesOn: "`src/features/block/commands.ts`" },
    { fact: "`purgeRecordTree` is refused on a free plan with `generic_insufficient_plan_type`", reliesOn: "`block purge` in `src/features/block/commands.ts`" },
  ],
});

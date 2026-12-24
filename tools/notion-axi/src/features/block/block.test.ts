import assert from "node:assert/strict";
import { test } from "node:test";
import { bench } from "./fake.ts";

const it = bench("block");
const short = (id: unknown): string => String(id).replace(/-/g, "");
const idOf = (text: string): string => short(it.desk.block(text).id);

test("the blocks of a page in their order, with depth, kind and what each shows", async () => {
  const list = await it.ok("list", it.desk.page);
  assert.match(list.view, /'deneme fixture', in the order of the page/);
  const rows = list.blocks.map((row: any) => [row.depth, row.type, row.text, row.note]);
  assert.deepEqual(rows[0], [1, "heading_2", "deneme heading", "green"]);
  assert.deepEqual(rows[1], [1, "paragraph", "deneme paragraph with bold, a < b & c, link and a long tail so that something can be quoted from it.", ""]);
  assert.deepEqual(rows.filter((row: any) => row[1] === "table_row").map((row: any) => row[2]), ["deneme item | deneme count", "deneme milk | 2", "deneme bread | 7"]);
  assert.ok(rows.some((row: any) => row[0] === 3 && row[2] === "deneme nested bullet"));
  assert.ok(rows.some((row: any) => row[1] === "table" && row[3] === "3 rows x 2 columns, header row"));
  // The same by the group's name alone, and one request for the whole page.
  it.requests();
  assert.equal((await it.ok("/block", it.desk.page)).blocks.length, rows.length);
  assert.equal(it.requests().filter((one) => one === "block-subtree").length, 1);
  assert.deepEqual((await it.ok("list", it.desk.page, "--type", "todo", "--find", "TWICE")).blocks.map((row: any) => row.text), ["deneme twice", "deneme twice"]);
  assert.ok((await it.ok("list", it.desk.page, "--depth", "1")).blocks.every((row: any) => row.depth === 1));
  assert.match(await it.text("list", it.desk.page, "--full"), /\*\*bold\*\*.*`a < b & c`.*\[link\]\(https:\/\/example\.com\/deneme\?a=1&b=2\)/);
  const second = await it.ok("list", it.desk.page, "--limit", "5", "--offset", "5");
  assert.equal(second.blocks[0].text, rows[5][2]);
  assert.match((await it.ok("list", it.desk.page, "--find", "nowhere")).blocks, /^0 blocks/);
  assert.equal((await it.ok("list", it.desk.page, "--raw")).answer.object, "list");
  await it.no("NOT_FOUND", "list", "0e0e0000-0000-4000-8000-000000000000");
});

test("one block with what is inside it", async () => {
  const one = await it.ok("get", idOf("deneme bullet"));
  assert.deepEqual([one.type, one.text, one.blocks[0].text], ["bulleted_list_item", "deneme bullet", "deneme nested bullet"]);
  assert.match(one.inside_of, /the block/);
  assert.equal((await it.ok("get", idOf("deneme bullet"), "--raw")).block.type, "bulleted_list_item");
  assert.equal((await it.ok("get", idOf("deneme buy milk"))).open_comments, "1 thread");
  await it.no("VALIDATION_ERROR", "get", "words");
});

test("tick a to-do by its words, with one read and one write", async () => {
  it.requests();
  assert.deepEqual(await it.changed("tick", it.desk.page, "buy milk"), { "deneme buy milk": "done" });
  assert.deepEqual(it.requests().filter((one) => /subtree|update|transact|records/.test(one)), ["block-subtree", "rest-block-update"]);
  assert.deepEqual(it.desk.block("deneme buy milk").properties.checked, [["Yes"]]);
  assert.equal((await it.ok("tick", it.desk.page, "buy milk")).outcome, "no-op");
  assert.deepEqual(await it.both("untick", it.desk.page, "deneme buy milk"), { "deneme buy milk": "open" });
  // Inside a closed toggle, by words in another order.
  assert.deepEqual(await it.both("tick", it.desk.page, "toggle inside"), { "deneme inside the toggle": "done" });
  // Several at once, in one transaction.
  assert.deepEqual(await it.changed("tick", it.desk.page, "buy milk", "call the bank"), { "deneme buy milk": "done", "deneme call the bank": "done" });
});

test("two to-dos with the same words are told apart by their ids", async () => {
  const said = await it.no("VALIDATION_ERROR", "tick", it.desk.page, "deneme twice");
  assert.match(said, /2 to-dos hold/);
  const [first, second] = it.desk.all("block").filter((one) => JSON.stringify(one.properties ?? {}).includes("deneme twice")).map((one) => short(one.id));
  assert.deepEqual(await it.changed("tick", it.desk.page, "deneme twice", "--all"), { [`deneme twice (${first})`]: "done", [`deneme twice (${second})`]: "done" });
  assert.deepEqual(await it.changed("untick", second as string), { "deneme twice": "open" });
  assert.match(await it.no("NOT_FOUND", "tick", it.desk.page, "no such thing"), /deneme buy bread/);
});

test("add markdown at the end, at the start, beside a block and inside one", async () => {
  const page = it.desk.page;
  await it.both("add", page, "--text", "- [ ] deneme new one\n- deneme new **two**");
  assert.deepEqual(it.desk.inside(page).slice(-2), ["to_do deneme new one", "bulleted_list_item deneme new two"]);
  await it.both("add", page, "--start", "--text", "deneme very first");
  assert.equal(it.desk.inside(page)[0], "paragraph deneme very first");
  const added = await it.both("add", "--before", idOf("deneme new two"), "--text", "deneme between");
  assert.equal(added.added, "1 block");
  assert.deepEqual(it.desk.inside(page).slice(-3), ["to_do deneme new one", "paragraph deneme between", "bulleted_list_item deneme new two"]);
  await it.both("add", idOf("deneme toggle"), "--blocks", '[{"type":"divider","divider":{}}]');
  assert.equal(it.desk.inside(String(it.desk.block("deneme toggle").id)).at(-1), "divider");
  // What only Notion's own reader understands goes through it, and then to its place.
  await it.both("add", "--after", idOf("deneme very first"), "--text", "<columns>\n<column>\ndeneme west\n</column>\n<column>\ndeneme east\n</column>\n</columns>");
  assert.equal(it.desk.inside(page)[1], "column_list");
  await it.no("VALIDATION_ERROR", "add", page);
  await it.no("VALIDATION_ERROR", "add", page, "--blocks", "{oops");
});

test("change a block: text, kind, colour, language, caption, anything as JSON", async () => {
  const id = idOf("deneme nested bullet");
  assert.deepEqual(await it.both("set", id, "--text", "deneme **changed**", "--type", "to_do", "--checked", "yes", "--color", "green_background"), { text: "deneme **changed**", type: "to_do", checked: "yes", color: "green_background" });
  assert.equal(it.desk.block("deneme changed").format.block_color, "teal_background");
  assert.equal((await it.ok("set", id, "--color", "green_background")).outcome, "no-op");
  const code = short(it.desk.all("block").find((one) => one.type === "code")?.id);
  assert.equal((await it.both("set", code, "--language", "typescript", "--text", "let a = 1 < 2;")).language, "TypeScript");
  const picture = short(it.desk.all("block").find((one) => one.type === "image")?.id);
  assert.equal((await it.both("set", picture, "--caption", "deneme *new* caption")).caption, "deneme *new* caption");
  await it.both("set", id, "--raw", '{"to_do":{"checked":false}}');
  assert.deepEqual(it.desk.block("deneme changed").properties.checked, [["No"]]);
  await it.no("VALIDATION_ERROR", "set", id, "--color", "mauve");
  await it.no("VALIDATION_ERROR", "set", id);
  await it.no("NOTION_ERROR", "set", id, "--raw", '{"code":{"language":"go"}}');
});

test("move, copy, delete and restore blocks", async () => {
  const [bank, bread, toggle] = [idOf("deneme call the bank"), idOf("deneme buy bread"), idOf("deneme toggle")];
  await it.both("move", bank, "--after", bread);
  const texts = it.desk.inside(it.desk.page);
  assert.equal(texts.indexOf("to_do deneme call the bank"), texts.indexOf("to_do deneme buy bread") + 1);
  await it.both("move", bank, bread, "--to", toggle, "--start");
  assert.deepEqual(it.desk.inside(String(it.desk.block("deneme toggle").id)).slice(0, 2), ["to_do deneme call the bank", "to_do deneme buy bread"]);
  await it.both("duplicate", toggle);
  const copies = it.desk.inside(it.desk.page).filter((one) => one === "toggle deneme toggle");
  assert.equal(copies.length, 2);
  assert.deepEqual(await it.both("delete", bread), { [bread]: "in the trash" });
  assert.deepEqual(await it.both("restore", bread), { [bread]: "on the page" });
  assert.deepEqual(await it.both("delete", bread, bank), { [bread]: "in the trash", [bank]: "in the trash" });
  await it.no("NOT_FOUND", "delete", "0e0e0000-0000-4000-8000-000000000000");
});

test("a plan without deleting for good says so, and the block stays", async () => {
  const id = idOf("deneme callout");
  assert.match(await it.no("NOTION_ERROR", "purge", id), /current plan/);
  assert.notEqual(it.desk.get("block", id)?.alive, false);
  assert.match(await it.text("purge", id, "--dry-run"), /block-purge|for good/);
});

test("rows, cells and columns of a simple table", async () => {
  const table = short(it.desk.all("block").find((one) => one.type === "table")?.id);
  const rows = async (): Promise<string[]> => (await it.ok("list", table)).blocks.map((row: any) => row.text);
  await it.both("row-add", table, "--cells", "deneme tea | 3", "--cells", "deneme salt | 1");
  await it.both("row-add", table, "--set", "deneme item=deneme rice", "--after", "1");
  assert.deepEqual(await rows(), ["deneme item | deneme count", "deneme rice | ", "deneme milk | 2", "deneme bread | 7", "deneme tea | 3", "deneme salt | 1"]);
  assert.deepEqual(await it.both("row-set", table, "deneme bread", "--set", "deneme count=8"), { "deneme count": "8" });
  await it.both("row-delete", table, "2", "deneme salt");
  assert.deepEqual(await rows(), ["deneme item | deneme count", "deneme milk | 2", "deneme bread | 8", "deneme tea | 3"]);
  assert.deepEqual(await it.both("table-set", table, "--add-column", "deneme price", "--delete-column", "2", "--header-column", "yes"), { "header column": "yes", columns: "deneme item | deneme price" });
  assert.match(await it.no("VALIDATION_ERROR", "row-set", table, "deneme nothing", "--cells", "a"), /deneme tea/);
  for (const words of [["row-set", table, "2"], ["row-add", table], ["table-set", table], ["move", table]]) await it.no("VALIDATION_ERROR", ...words);
  assert.match(await it.no("VALIDATION_ERROR", "row-set", idOf("deneme heading"), "1", "--cells", "a"), /not a simple table/);
});

test("columns and synced blocks, and back", async () => {
  const [one, two] = [idOf("deneme heading"), idOf("deneme new one")];
  await it.both("columns", one, two, "--ratio", "30,70");
  const outer = it.desk.get("block", String(it.desk.get("block", String(it.desk.block("deneme heading").parent_id))?.parent_id));
  assert.deepEqual([outer?.type, it.desk.inside(String(outer?.id))], ["column_list", ["column", "column"]]);
  const text = idOf("deneme between");
  const made = await it.both("sync", text, "--to", it.desk.page);
  assert.equal(it.desk.inside(it.desk.page).at(-1), "synced_copy");
  await it.both("unsync", String(made.copy));
  assert.equal(it.desk.inside(it.desk.page).at(-1), "paragraph deneme between");
  await it.both("unsync", String(made["synced block"]));
  assert.ok(it.desk.inside(it.desk.page).filter((line) => line === "paragraph deneme between").length === 2);
  await it.no("VALIDATION_ERROR", "unsync", text);
});

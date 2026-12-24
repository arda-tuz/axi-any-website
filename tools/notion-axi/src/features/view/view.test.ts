import assert from "node:assert/strict";
import { after, before, beforeEach, test } from "node:test";
import { openWorld, type TestWorld } from "../../../test/e2e/harness.ts";
import { bare, BOARD, PAGE, TABLE, TASKS, type Notion } from "../db/fake.ts";

type Json = any;
let world: TestWorld;
let site: Notion;

before(async () => {
  world = await openWorld();
  await world.signIn();
  site = world.stateOf<Notion>("view");
});
beforeEach(() => void (site.sent.length = 0));
after(async () => {
  await world.close();
  assert.deepEqual(world.fake.unmatched.map((one) => `${one.method} ${one.path}`), []);
  assert.deepEqual(world.fake.problems, []);
});

const run = async (code: number, ...args: string[]): Promise<Json> => {
  const ran = await world.run(["view", ...args, "--json"]);
  assert.equal(ran.code, code, `${args.join(" ")}: ${ran.stdout}${ran.stderr}`);
  return ran.json();
};
const last = (of: string): Json => site.sent.filter((one) => one.of === of).at(-1)?.body;
const order = (): string[] => site.records.block?.[TASKS].view_ids.map((id: string) => site.records.collection_view?.[id].name);

test("the views of a database in words, and one of them by name, link or id", async () => {
  const { views } = await run(0, bare(TASKS));
  assert.deepEqual(views.map((one: Json) => [one.id, one.name, one.type, one.filter, one.sort]), [[bare(TABLE), "All", "table", "", ""], [bare(BOARD), "By status", "board", "Hours > 2", "Hours desc"]]);
  for (const words of [["Tasks", "by status"], [BOARD], [`https://app.notion.com/p/${bare(TASKS)}?v=${bare(BOARD)}`]]) assert.equal((await run(0, "get", ...words)).filter, "Hours > 2", words.join(" "));
  assert.match(JSON.stringify(await run(2, "get", "Tasks")), /2 views.*By status/);
  assert.match(JSON.stringify(await run(2, "get", "Tasks", "Nope")), /By status/);
});

test("the rows of a view, and narrowed", async () => {
  assert.deepEqual((await run(0, "query", "Tasks", "By status", "--columns", "Name")).rows.map((one: Json) => one.Name), ["Çatı ölç", "Dig"]);
  assert.deepEqual((await run(0, "query", BOARD, "--columns", "Name", "--where", "Hours < 4")).rows.map((one: Json) => one.Name), ["Dig"]);
  assert.equal((await run(0, "query", BOARD, "--count")).rows, 2);
});

test("make a view: what a type cannot be without, filters, on a page, a form", async () => {
  await run(0, "create", "Tasks", "--type", "board", "--name", "Mine", "--where", "Owner = me and Status != Done", "--sort", "Due desc", "--show", "name, due");
  const made = last("view");
  assert.equal(made.configure, 'GROUP BY "Status"; SHOW "Name", "Due"');
  assert.equal(made.database_id, TASKS);
  assert.deepEqual([last("rest").filter.and.length, last("rest").sorts], [2, [{ property: "date", direction: "descending" }]]);
  await run(0, "create", "Tasks", "--type", "chart", "--chart", "column", "--group-by", "Status", "--total", "sum:Hours", "--stack-by", "Okay");
  assert.equal(last("view").configure, 'GROUP BY "Status"; CHART column AGGREGATE sum ON "Hours" STACK BY "Okay"');
  await run(0, "create", "Tasks", "--type", "timeline", "--date", "Due");
  assert.equal(last("view").configure, 'TIMELINE BY "Due"');
  await run(0, "create", "Tasks", "--on", PAGE, "--no-title");
  assert.deepEqual([last("view").parent_page_id, last("view").show_data_source_title, last("view").database_id], [PAGE, false, undefined]);
  const form = await run(0, "create", "Tasks", "--type", "form", "--name", "Ask");
  assert.ok(JSON.stringify(form).includes(bare(site.named("collection_view", "Ask"))));
  assert.ok((await run(0, "create", "Tasks", "--name", "Seen", "--where", "Hours > 1", "--diff")).changed.some((one: Json) => one.what === "filter" && one.after === "Hours > 1"));
  assert.match(JSON.stringify(await run(2, "create", "Tasks", "--type", "map")), /needs a property of the type place/);
});

test("change a view: name, filter, order, quick filters, layout", async () => {
  const changed = JSON.stringify(await run(0, "set", "Tasks", "Mine", "--name", "Benim", "--where", "Hours > 1 or Okay = yes", "--quick", "Status", "--icon", "🔥"));
  for (const part of ["Benim", "Hours > 1 or Okay = yes", "Status", "🔥"]) assert.ok(changed.includes(part), `${part}: ${changed}`);
  assert.deepEqual([last("mcp").name, last("mcp").configure], ["Benim", 'ICON "🔥"']);
  await run(0, "set", "Tasks", "Benim", "--where", "none", "--sort", "none");
  assert.deepEqual(last("rest"), { filter: null, sorts: null });
  await run(0, "set", "Tasks", "Benim", "--group-by", "Status by group hide empty", "--wrap", "yes", "--freeze", "1", "--width", "Name=300", "--configure", "HIDE \"No\"");
  assert.equal(last("mcp").configure, 'GROUP BY "Status" BY GROUP HIDE EMPTY; WRAP CELLS true; FREEZE COLUMNS 1; WIDTH "Name" 300; HIDE "No"');
  assert.match(JSON.stringify(await run(2, "set", "Tasks", "Benim")), /nothing to change/);
});

test("order, copy, delete", async () => {
  await run(0, "order", "Tasks", "By status", "Benim");
  assert.deepEqual(order().slice(0, 3), ["By status", "Benim", "All"]);
  await run(0, "duplicate", "Tasks", "By status", "--as", "Copy");
  assert.deepEqual(order().slice(0, 3), ["By status", "Copy", "Benim"]);
  assert.deepEqual([last("create").type, last("create").filter], ["board", { property: "hour", number: { greater_than: 2 } }]);
  assert.match(JSON.stringify(await run(2, "duplicate", "Tasks", "Ask")), /a form cannot be copied/);
  await run(0, "delete", "Tasks", "Copy", "--dry-run");
  assert.ok(order().includes("Copy"));
  await run(0, "delete", "Tasks", "Copy", "Benim");
  assert.deepEqual(order().filter((name) => name === "Copy" || name === "Benim"), []);
});

import assert from "node:assert/strict";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { after, before, beforeEach, test } from "node:test";
import { openWorld, type TestWorld } from "../../../test/e2e/harness.ts";
import { ADA, bare, BOARD, GARDEN, ME, PAGE, PLAIN, PROJECTS, PROJECTS_SOURCE, ROOF, ROWS, TASKS, TASKS_SOURCE, type Notion } from "./fake.ts";

type Json = any;
let world: TestWorld;
let site: Notion;
const folder = mkdtempSync(join(tmpdir(), "notion-db-"));
const written = (name: string, text: string): string => {
  writeFileSync(join(folder, name), text);
  return join(folder, name);
};

before(async () => {
  world = await openWorld();
  await world.signIn();
  site = world.stateOf<Notion>("db");
});
beforeEach(() => void (site.sent.length = 0));
after(async () => {
  await world.close();
  rmSync(folder, { recursive: true, force: true });
  assert.deepEqual(world.fake.unmatched.map((one) => `${one.method} ${one.path}`), []);
  assert.deepEqual(world.fake.problems, []);
});

const run = async (code: number, ...args: string[]): Promise<Json> => {
  const ran = await world.run(["db", ...args, "--json"]);
  assert.equal(ran.code, code, `${args.join(" ")}: ${ran.stdout}${ran.stderr}`);
  return ran.json();
};
const names = async (...args: string[]): Promise<string[]> => {
  const { rows } = await run(0, "query", bare(TASKS), "--columns", "Name", ...args);
  return Array.isArray(rows) ? rows.map((one: Json) => one.Name) : [];
};
const last = (of: string): Json => site.sent.filter((one) => one.of === of).at(-1)?.body;
const schema = (source: string): Json[] => Object.values(site.records.collection?.[source].schema);
const named = (source: string, name: string): Json => schema(source).find((one) => one.name === name);
const SEEDS = "Buy <seeds> & soil";

test("one call shows the properties, the views and the first rows, whatever names the database", async () => {
  const shown = await run(0, bare(TASKS));
  const text = JSON.stringify(shown);
  for (const part of ["Status", "Doing", "What is to do", "By status", SEEDS]) assert.ok(text.includes(part), `${part}: ${text}`);
  for (const word of [TASKS_SOURCE, `https://app.notion.com/p/${bare(TASKS)}?v=${bare(BOARD)}`, "tasks", ROWS[1]]) assert.ok(JSON.stringify(await run(0, "get", word)).includes("Doing"), word);
  assert.match(JSON.stringify(await run(2, "get", PAGE)), /2 databases on it/);
  assert.match(JSON.stringify(await run(2, "get", PLAIN)), /no database directly on it/);
  assert.equal((await run(1, "get", "Nothing like it")).code, "NOT_FOUND");
  const status = JSON.stringify(await run(0, "get", bare(TASKS), "--property", "status"));
  for (const part of ["Open", "Doing", "Done"]) assert.ok(status.includes(part), status);
});

test("rows with exactly the columns asked for, in order, page by page", async () => {
  const { rows } = await run(0, "query", "Tasks", "--columns", "name, STATUS, Project", "--sort", "Hours desc", "--resolve");
  assert.deepEqual(rows.map((one: Json) => [one.Name, one.Status, one.Project]), [["Çatı ölç", "Done", ""], ["Dig", "Doing", "Garden, front; Roof"], [SEEDS, "Open", "Garden, front"]]);
  // Without --resolve related rows are ids, which costs no second request.
  world.fake.clear();
  assert.match((await run(0, "query", "Tasks", "--columns", "Project", "--limit", "1")).rows[0].Project, new RegExp(bare(GARDEN)));
  assert.equal(world.fake.sent("records").length, 0);
  assert.equal(rows[1].id, bare(ROWS[1]));
  const first = await run(0, "query", "Tasks", "--limit", "2");
  assert.equal(first.rows.length, 2);
  const next = /--after (\S+?)["`\s]/.exec(`${JSON.stringify(first)} `)?.[1] as string;
  assert.deepEqual((await run(0, "query", "Tasks", "--limit", "2", "--after", next)).rows.map((one: Json) => one.Name), ["Çatı ölç"]);
  assert.match(JSON.stringify(await run(2, "query", "Tasks", "--columns", "Statsu")), /Status/);
});

test("the filter language: every kind of property, and, or, not, brackets, raw JSON", async () => {
  const cases: Array<[string, string[]]> = [
    ["Status = Done", ["Çatı ölç"]],
    ["status != done", [SEEDS, "Dig"]],
    ["Name ~ dig", ["Dig"]],
    ["Name starts Buy", [SEEDS]],
    ["Hours > 1 and Hours <= 5", ["Dig", "Çatı ölç"]],
    ["Hours < 2 or Hours >= 5", [SEEDS, "Çatı ölç"]],
    ["Due empty", ["Çatı ölç"]],
    ["Due not empty", [SEEDS, "Dig"]],
    ["Due < 2026-05-10", [SEEDS]],
    ["Due >= 2026-05-20", ["Dig"]],
    ["Okay = yes", ["Dig", "Çatı ölç"]],
    ["Owner = me", [SEEDS]],
    ["Tags ~ urgent", ["Çatı ölç"]],
    ["Project ~ Roof", ["Dig"]],
    ["Twice > 5", ["Dig", "Çatı ölç"]],
    ["(Status = Open or Status = Done) and Hours > 2", ["Çatı ölç"]],
    ["not (Status = Open or Status = Done)", ["Dig"]],
  ];
  for (const [filter, wanted] of cases) assert.deepEqual(await names("--where", filter), wanted, filter);
  assert.deepEqual(await names("--where", "Hours > 1", "--where", "Okay = yes", "--where", "Status = Doing"), ["Dig"]);
  assert.deepEqual(await names("--filter", '{"property":"Hours","number":{"equals":5}}'), ["Çatı ölç"]);
  assert.match(JSON.stringify(await run(2, "query", "Tasks", "--where", "Statu = Done")), /Status/);
  assert.match(JSON.stringify(await run(2, "query", "Tasks", "--filter", "{x")), /not a JSON object/);
});

test("archived rows, a saved view, a file, and what `query` counts", async () => {
  assert.deepEqual(await names("--archived", "only"), ["Old one"]);
  assert.deepEqual(await names("--view", "By status"), ["Çatı ölç", "Dig"]);
  const file = join(folder, "out.csv");
  assert.match((await run(0, "query", "Tasks", "--columns", "Name,Hours,Tags", "--csv", file)).left_out, /Status.*--columns all/);
  // The number of a formula is a number.
  assert.equal(typeof (await run(0, "query", "Tasks", "--columns", "Name,Twice", "--where", "Twice > 5")).rows[0].Twice, "number");
  const lines = readFileSync(file, "utf8").trim().split(/\r?\n/);
  assert.equal(lines.length, 4);
  assert.match(lines[1] as string, /Buy <seeds> & soil,1,a & b/);
  const counted = await run(0, "query", "Tasks", "--count", "--where", "Hours > 2");
  assert.equal(counted.rows, 2);
  const { groups } = await run(0, "query", "Tasks", "--group-by", "Status", "--total", "sum:Hours", "--total", "percent-checked:Okay");
  assert.deepEqual(groups.map((one: Json) => [one.Status, one.rows, one["sum of Hours"], one["percent-checked of Okay"]]), [["Open", 1, 1, "0%"], ["Doing", 1, 3, "100%"], ["Done", 1, 5, "100%"]]);
  // The page has no groups by a number or a text: those are counted here.
  assert.deepEqual((await run(0, "query", "Tasks", "--group-by", "Hours")).groups.map((one: Json) => [String(one.Hours), one.rows]), [["1", 1], ["3", 1], ["5", 1]]);
  const project = (await run(0, "query", "Tasks", "--group-by", "Project")).groups;
  assert.equal(project.find((one: Json) => one.Project === "Garden, front").rows, 2);
});

test("SQL goes to the MCP server with its parameters", async () => {
  const { rows } = await run(0, "query", "Tasks", "--sql", 'SELECT Name, count(*) AS n FROM db WHERE Status = ?', "--param", "Doing");
  assert.deepEqual(rows, [{ Name: "Dig", n: 1 }]);
  const { query, params, data_source_urls: urls } = last("sql");
  assert.deepEqual([params, urls], [["Doing"], [`collection://${TASKS_SOURCE}`]]);
  assert.match(query, new RegExp(TASKS_SOURCE));
  await run(0, "query", "Tasks", "Projects", "--sql", "SELECT a.Name FROM db1 a JOIN db2 b ON a.Name = b.Name");
  assert.deepEqual(last("sql").data_source_urls, [TASKS_SOURCE, PROJECTS_SOURCE].map((id) => `collection://${id}`));
});

test("add a row with every kind of value, and say what is wrong with one", async () => {
  const added = await run(0, "add", "Tasks", "--set", "name=İlk, <b>", "--set", "Status=Doing", "--set", "Hours=2.5", "--set", "Due=2026-06-01 to 2026-06-03", "--set", "Tags=urgent, yepyeni", "--set", "Owner=me", "--set", "Project=Roof", "--set", "Okay=yes", "--text", "# Hi\\nthere");
  assert.match(JSON.stringify(added), /new_options.*yepyeni/);
  const { properties, markdown, parent } = last("row");
  assert.equal(parent.data_source_id, TASKS_SOURCE);
  assert.equal(markdown, "# Hi\nthere");
  assert.deepEqual([properties.Name.title[0].text.content, properties.Status, properties.Hours, properties.Due.date.end, properties.Owner.people[0].id, properties.Project.relation[0].id, properties.Okay], ["İlk, <b>", { status: { name: "Doing" } }, { number: 2.5 }, "2026-06-03", ME, ROOF, { checkbox: true }]);
  for (const [value, says] of [["Statsu=Done", /Status/], ["Hours=many", /number/], ["Twice=4", /nobody can set it/], ["Project=Nowhere", /none there is called/], ["Owner=nobody", /nobody in this workspace/]] as const) assert.match(JSON.stringify(await run(2, "add", "Tasks", "--set", value)), says, value);
  site.sent.length = 0;
  const dry = await run(0, "add", "Tasks", "--set", "Name=Not made", "--dry-run");
  assert.match(JSON.stringify(dry), /Not made/);
  assert.equal(site.sent.length, 0);
  await run(0, "delete", "Tasks", "--dry-run");
});

test("many rows from CSV, JSON and stdin; what is refused is named and the rest gets in", async () => {
  const csv = written("rows.csv", 'Name,Hours,Tags\n"Bir, iki",1,urgent\nÜç,2,\n"Dört ""4""",3,"urgent, a & b"\n');
  const many = await run(0, "add", "Projects", "--rows", written("p.json", '[{"Name":"P1","Budget":5},{"name":"P2"}]'));
  assert.match(JSON.stringify(many), /added 2 rows/);
  await run(0, "add", "Tasks", "--rows", csv, "--set", "Status=Open");
  assert.deepEqual(last("rows").pages.map((one: Json) => [one.properties.Name, one.properties.Hours, one.properties.Status]), [["Bir, iki", 1, "Open"], ["Üç", 2, "Open"], ['Dört "4"', 3, "Open"]]);
  // The site takes a request with many rows as a whole or not at all: refused, each row goes alone.
  world.fake.override("mcp-create-rows", { body: { result: { content: [{ type: "text", text: JSON.stringify({ code: "validation_error", status: 400, message: "no" }) }], isError: true }, jsonrpc: "2.0", id: 1 } }, 1);
  const before = site.rows.length;
  const apart = await run(0, "add", "Projects", "--rows", written("q.jsonl", '{"Name":"Q1"}\n{"Name":"Q2"}\n{"Name":"Q3"}'));
  assert.match(JSON.stringify(apart), /added 3 rows/);
  assert.equal(site.rows.length, before + 3);
  world.fake.override("rest-row-create", { status: 400, body: { object: "error", status: 400, code: "validation_error", message: "this one not" } }, 1);
  const part = JSON.stringify(await run(1, "add", "Projects", "--rows", written("r.json", '[{"Name":"R1"},{"Name":"R2"}]')));
  assert.match(part, /this one not/);
  assert.match(part, /R1|R2/);
  assert.equal(site.rows.length, before + 4);
});

test("change one row, several, or all that fit; += and -= on lists", async () => {
  const one = await run(0, "set", ROWS[0], "--set", "status=Done", "--set", "Due=");
  assert.match(JSON.stringify(one), /Done/);
  assert.deepEqual([site.value(ROWS[0], "Status").name, site.value(ROWS[0], "Due")], ["Done", null]);
  await run(0, "set", ROWS[0], "--set", "Tags+=urgent", "--set", "Project-=Garden, front");
  assert.deepEqual([site.value(ROWS[0], "Tags").map((tag: Json) => tag.name), site.value(ROWS[0], "Project")], [["a & b", "urgent"], []]);
  await run(0, "set", ROWS[1], ROWS[2], "--set", "Hours=9");
  assert.deepEqual([site.value(ROWS[1], "Hours"), site.value(ROWS[2], "Hours")], [9, 9]);
  const all = await run(0, "set", "Tasks", "--where", "Hours = 9", "--set", "Okay=no");
  assert.match(JSON.stringify(all), /changed 2 rows/);
  assert.equal(site.value(ROWS[1], "Okay"), false);
  assert.equal((await run(0, "set", "Tasks", "--where", "Hours = 99", "--set", "Okay=no")).outcome, "no-op");
  assert.equal((await run(2, "set", "Tasks", "--set", "Okay=no")).code, "VALIDATION_ERROR");
});

test("a property renamed elsewhere: the kept schema is read again once", async () => {
  await run(0, "get", "Projects");
  named(PROJECTS_SOURCE, "Budget").name = "Money";
  await run(0, "add", "Projects", "--set", "Name=After", "--set", "Money=7");
  assert.equal(last("row").properties.Money.number, 7);
  named(PROJECTS_SOURCE, "Money").name = "Budget";
  // The old name is still in the kept schema, and it is the site that refuses it.
  assert.match(JSON.stringify(await run(2, "add", "Projects", "--set", "Name=Late", "--set", "Money=8")), /Budget/);
});

test("make a database from a list of properties, from SQL, and of a ready-made type", async () => {
  await run(0, "create", "Yeni", "--parent", PAGE, "-p", "Ad:title", "-p", "Durum:status(Var, Yok)", "-p", "Para:number(euro)", "-p", "Üst:relation(self)", "--icon", "🎯", "--description", "bir şey");
  const { initial_data_source: first, icon, description } = last("database");
  assert.deepEqual([Object.keys(first.properties).slice(0, 3), icon, description[0].text.content], [["Ad", "Durum", "Para"], { type: "emoji", emoji: "🎯" }, "bir şey"]);
  const made = site.records.collection?.[site.named("collection", "Yeni")];
  assert.deepEqual(Object.values(made.schema).map((one: Json) => [one.name, one.type]), [["Ad", "title"], ["Durum", "status"], ["Para", "number"], ["Üst", "relation"]]);
  await run(0, "create", "Tablo", "--parent", PAGE, "--schema", 'CREATE TABLE ("Ad" TITLE, "Not" RICH_TEXT)');
  assert.deepEqual(Object.values(site.records.collection?.[site.named("collection", "Tablo")].schema).map((one: Json) => one.name), ["Ad", "Not"]);
  await run(0, "create", "İşler", "--parent", PAGE, "--type", "tasks");
  assert.equal(last("database").database_type, "tasks");
  assert.match(JSON.stringify(await run(2, "create", "Bad", "--parent", PAGE, "-p", "X:colour")), /colour/);
});

test("change what a database is called and how it looks", async () => {
  await run(0, "edit", "Tablo", "--title", "Tablo 2", "--description", "yeni", "--icon", "📦", "--lock", "yes");
  const collection = site.records.collection?.[site.named("collection", "Tablo 2")];
  assert.deepEqual([collection.description, collection.icon], [[["yeni"]], "📦"]);
  assert.equal(site.records.block?.[collection.parent_id].format.block_locked, true);
  await run(0, "edit", "Tasks", "--pin", "Status, Due");
  assert.deepEqual(last("source-change").page_layout.main.find((one: Json) => one.pinnedProperties).pinnedProperties, ["Status", "Due"]);
  assert.match(JSON.stringify(await run(2, "edit", "Tablo 2")), /nothing to change/);
});

test("properties: add, rename, another type, options, delete, a button", async () => {
  await run(0, "property", "Projects", "--add", "Kind:select(Big, Small)", "--add", "Tasks link:relation(Tasks)");
  assert.deepEqual(named(PROJECTS_SOURCE, "Kind").options.map((one: Json) => one.value), ["Big", "Small"]);
  assert.equal(named(PROJECTS_SOURCE, "Tasks link").collection_id, TASKS_SOURCE);
  await run(0, "property", "Projects", "--rename", "Kind=Size");
  assert.ok(named(PROJECTS_SOURCE, "Size"));
  await run(0, "property", "Projects", "--type", "Size:multi_select");
  assert.equal(named(PROJECTS_SOURCE, "Size").type, "multi_select");
  await run(0, "property", "Projects", "--add", "Go:button");
  assert.ok(named(PROJECTS_SOURCE, "Go").automation_id);
  await run(0, "property", "Projects", "--ddl", 'ADD COLUMN "Extra" NUMBER');
  assert.equal(named(PROJECTS_SOURCE, "Extra").type, "number");
  await run(0, "property", "Tasks", "--options", "Tags+=yeni=red", "--options", "Tags: urgent -> acil");
  assert.deepEqual(named(TASKS_SOURCE, "Tags").options.map((one: Json) => one.value).filter((one: string) => /yeni$|acil|urgent/.test(one) && one !== "yepyeni"), ["acil", "yeni"]);
  await run(0, "property", "Tasks", "--type", "No:unique_id(TSK)");
  await run(0, "property", "Projects", "--remove", "Size");
  assert.equal(named(PROJECTS_SOURCE, "Size"), undefined);
  assert.match(JSON.stringify(await run(2, "property", "Projects", "--remove", "Sizes")), /Budget/);
});

test("data sources: a second one, its name, and away with it", async () => {
  await run(0, "source", "Projects", "--add", "Archive");
  assert.equal(site.records.block?.[PROJECTS].format.collection_pointers.length, 2);
  await run(0, "query", "Projects", "--source", "Archive");
  await run(0, "source", "Projects", "--link", "Tasks");
  assert.deepEqual([last("view").data_source_id, last("view").database_id], [TASKS_SOURCE, PROJECTS]);
  await run(0, "source", "Projects", "--source", "Archive", "--rename", "Attic");
  assert.ok(site.named("collection", "Attic"));
  await run(0, "source", "Projects", "--source", "Attic", "--remove");
  assert.equal(site.records.collection?.[site.named("collection", "Attic")]?.alive ?? false, false);
});

test("templates: list, add, default, repeat, and a row made from one", async () => {
  await run(0, "template", "Tasks", "--add", "Haftalık", "--set", "Status=Open", "--text", "- [ ] bir");
  assert.equal(last("rows").pages[0].as_template, true);
  assert.match(JSON.stringify(await run(0, "templates", "Tasks")), /Haftalık/);
  await run(0, "template", "Tasks", "haftalık", "--default", "yes");
  await run(0, "template", "Tasks", "Haftalık", "--repeat", "weekly on monday at 9");
  assert.equal(last("repeat").recurrence.frequency, "week");
  assert.match(JSON.stringify(await run(0, "templates", "Tasks")), /mon/i);
  await run(0, "add", "Tasks", "--template", "Haftalık", "--set", "Name=Bu hafta");
  assert.equal(last("row").template.type, "template_id");
  await run(0, "template", "Tasks", "Haftalık", "--repeat", "off");
  assert.equal(last("repeat").action, "delete");
  assert.match(JSON.stringify(await run(2, "add", "Tasks", "--template", "Yok", "--set", "Name=x")), /Haftalık/);
});

test("automations: list, add, change, pause, delete, and what a button does", async () => {
  await run(0, "automation", "Tasks", "--add", "Done stamp", "--when", "Status = Done", "--do", "set Okay=yes");
  const id = site.named("automation", "Done stamp");
  assert.match(JSON.stringify(await run(0, "automations", "Tasks")), /Done stamp.*Status.*Okay/);
  await run(0, "automation", "Tasks", "Done stamp", "--name", "Stamp");
  assert.equal(site.records.automation?.[id].properties.name, "Stamp");
  await run(0, "automation", "Tasks", "Stamp", "--state", "paused");
  assert.equal(site.records.automation?.[id].status, "disabled");
  await run(0, "automation", "Tasks", "Stamp", "--delete");
  assert.equal(site.records.automation?.[id], undefined);
  await run(0, "automation", "Projects", "Go", "--do", "set Budget=1");
  await run(0, "automation", "Projects", "Go", "--do", "set Budget=2");
  assert.equal(site.records.automation?.[named(PROJECTS_SOURCE, "Go").automation_id].action_ids.length, 1);
});

test("a form: its questions, whether it is open, an answer", async () => {
  site.addView(TASKS, TASKS_SOURCE, "Ask", "form", {});
  await run(0, "get", "Tasks", "--fresh");
  assert.match(JSON.stringify(await run(0, "form", "Tasks", "Ask")), /Question/);
  await run(0, "submit", "Tasks", "Ask", "--set", "Name=Cevap");
  assert.deepEqual(last("form").blockProperties.title, [["Cevap"]]);
});

test("sub-items, dependencies, a database of tasks", async () => {
  await run(0, "features", "Tasks", "--sub-items", "on");
  assert.ok(schema(TASKS_SOURCE).filter((one) => one.type === "relation" && one.collection_id === TASKS_SOURCE).length >= 2);
  await run(0, "features", "Tasks", "--dependencies", "on");
  assert.ok(schema(TASKS_SOURCE).filter((one) => one.type === "relation" && one.collection_id === TASKS_SOURCE).length >= 4);
  await run(0, "features", "Tasks", "--tasks", "on");
  assert.match(JSON.stringify(site.records.collection?.[TASKS_SOURCE].format), /app_config_uri|app_uri_map|app_id/);
});

test("copy, trash, restore, delete for good", async () => {
  const copy = await run(0, "duplicate", "Projects", "--title", "Kopya");
  assert.deepEqual([copy.outcome, copy.changed.find((one: Json) => one.what === "title").after], ["applied", "Kopya"]);
  assert.ok(site.named("collection", "Kopya"));
  assert.equal(site.named("collection", "Projects (1)"), undefined);
  const id = site.named("collection", "Tablo 2");
  const block = site.records.collection?.[id].parent_id as string;
  await run(0, "delete", block);
  assert.equal(site.records.block?.[block].alive, false);
  await run(0, "restore", block);
  assert.equal(site.records.block?.[block].alive, true);
  await run(0, "purge", block);
  assert.equal(site.records.block?.[block], undefined);
  assert.ok(site.records.block?.[PROJECTS]);
  assert.ok([ADA, GARDEN].every(Boolean));
});

test("a day is the day of this computer, not of UTC, for the rows and for their number", async () => {
  // Fourteen hours ahead and twelve behind: at any time of the day one of them has another date than UTC.
  for (const zone of ["Etc/GMT-14", "Etc/GMT+12"]) {
    const hours = zone === "Etc/GMT-14" ? 14 : -12;
    const ran = async (where: string): Promise<Json[]> => {
      const from = world.fake.requests.length;
      const { code, stdout } = await world.run(["db", "query", bare(TASKS), "--where", where, "--json"], { env: { TZ: zone } });
      assert.equal(code, 0, stdout);
      return world.fake.requests.slice(from).filter((one) => one.fixture === "rest-rows" || one.fixture === "query-collection").map((one) => one.body as Json);
    };
    const today = new Date(Date.now() + hours * 3_600_000).toISOString().slice(0, 10);
    const begin = (day: string, next = 0): string => new Date(Date.parse(`${day}T00:00Z`) - hours * 3_600_000 + next * 86_400_000).toISOString();
    const rows = (sent: Json[]): Json => sent.find((one) => one.page_size)?.filter;
    const due = rows(await ran("Due = today"));
    if (hours > 0) assert.deepEqual(due.and.map((one: Json) => one.date), [{ on_or_after: begin(today) }, { before: begin(today, 1) }]);
    else assert.deepEqual(due.date, { equals: today });
    assert.deepEqual(rows(await ran("created >= 2026-05-20")).created_time, { on_or_after: begin("2026-05-20") });
    assert.deepEqual(rows(await ran("created = today")).and.map((one: Json) => one.created_time), [{ on_or_after: begin(today) }, { before: begin(today, 1) }]);
    // Groups may be two levels deep: a day inside an `or` inside an `and` is spread over it.
    if (hours > 0) assert.deepEqual(rows(await ran("(Due = 2026-05-20 or Name = x) and Name not empty")).and.map((one: Json) => Object.keys(one)[0]), ["or", "or", "property"]);
  }
});

test("a used-up allowance of SQL queries says when it fills up again, and what works meanwhile", async () => {
  world.fake.drift("mcp-query", () => ({ jsonrpc: "2.0", id: 1, result: { isError: true, content: [{ type: "text", text: "Your workspace has used up its Query Data Source allowance for SQL and rows-mode queries. Everyone in the workspace and every connected app share this allowance. Retrying now will fail the same way. The allowance resets in about 8 minutes. View mode still works." }] } }), 1);
  const said = await run(1, "query", bare(TASKS), "--sql", "SELECT Name FROM db");
  assert.equal(said.code, "RATE_LIMITED");
  assert.match(said.error, /in about 8 minutes$/);
  assert.match(JSON.stringify(said.help), /--group-by/);
});

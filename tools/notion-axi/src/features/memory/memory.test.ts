import assert from "node:assert/strict";
import { test } from "node:test";
import { bench } from "../block/fake.ts";

const it = bench("memory");
const list = async (...words: string[]): Promise<any[]> => {
  const { memories } = await it.ok("list", ...words);
  return typeof memories === "string" ? [] : memories;
};

test("the memories with their type and text, of one type, page by page", async () => {
  const all = await list();
  assert.deepEqual(all.map((one) => one.memory).sort(), ["deneme capture memory", "deneme prefers short mails", "deneme second memory"]);
  assert.equal(all.find((one) => one.memory === "deneme capture memory").text, "deneme body");
  assert.deepEqual((await list("--type", "preference")).map((one) => [one.memory, one.type]), [["deneme prefers short mails", "Preference"]]);
  const first = await it.ok("/memory", "--limit", "2");
  assert.equal(first.memories.length, 2);
  assert.match(JSON.stringify(first), /--after/);
  assert.equal((await list("--limit", "2", "--after", "2")).length, 1);
  assert.deepEqual(await list("--type", "People"), []);
  await it.no("VALIDATION_ERROR", "list", "--type", "Nothing");
});

test("save a memory, find it, change it and forget it", async () => {
  const made = await it.both("add", "deneme drinks tea", "--type", "profile", "--text", "deneme **green** tea");
  assert.deepEqual([made.memory, made.type], ["deneme drinks tea", "Profile"]);
  const id = String(made.id);
  assert.equal((await list())[0].id, id);
  assert.deepEqual((await it.ok("search", "green")).memories.map((one: any) => one.id), [id]);
  assert.match((await it.ok("search", "nowhere")).memories, /^0 memories/);
  assert.equal((await it.ok("show", id)).text, "deneme **green** tea");
  assert.deepEqual(await it.both("set", id, "--memory", "deneme drinks coffee", "--type", "Preference", "--text", "deneme black"), { memory: "deneme drinks coffee", type: "Preference", text: "deneme black" });
  assert.deepEqual(await it.both("forget", id), { [id]: "in the trash" });
  assert.ok(!(await list()).some((one) => one.id === id));
  await it.no("VALIDATION_ERROR", "set", id);
  await it.no("NOT_FOUND", "show", "0e0e0000-0000-4000-8000-000000000000");
});

test("the About page, read and written", async () => {
  assert.equal((await it.ok("about")).text, "deneme likes tea");
  assert.deepEqual(await it.both("about-set", "--text", "deneme likes coffee"), { text: "deneme likes coffee" });
  assert.equal((await it.ok("about")).text, "deneme likes coffee");
  await it.no("VALIDATION_ERROR", "about-set");
});

test("an account that never saved a memory", async () => {
  (it.desk as unknown as { empty: (now: boolean) => void }).empty(true);
  assert.match((await it.ok("list")).memories, /^0 memories/);
  await it.no("NOT_FOUND", "about");
  await it.no("NOT_FOUND", "about-set", "--text", "x");
  await it.changed("add", "deneme first");
  assert.ok((await list()).some((one) => one.memory === "deneme first" && one.type === "Notes"));
});

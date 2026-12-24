import assert from "node:assert/strict";
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { after, test } from "node:test";
import { bench } from "../block/fake.ts";

const it = bench("skill");
const here = mkdtempSync(join(tmpdir(), "deneme-"));
after(() => rmSync(here, { recursive: true, force: true }));
const PLAIN = "0e0eda7a7375496a82cecf0e8df201b7";
const skills = async (...words: string[]): Promise<any[]> => {
  const { skills: found } = await it.ok("list", ...words);
  return typeof found === "string" ? [] : found;
};
const idOf = async (name: string): Promise<string> => (await skills()).find((one) => one.name === name).id;

test("the skills that are turned on, with what they are for and where they show", async () => {
  const all = await skills();
  assert.deepEqual(all.map((one) => [one.name, one.auto, one.shows]), [["deneme import", "on", "chat"], ["deneme made", "on", "chat"], ["deneme quiet", "off", "chat"], ["deneme report", "on", "chat editor"]]);
  assert.equal(all[0].description, "Use for deneme 1.");
  assert.equal((await it.ok("/skill")).skills.length, 4);
  assert.deepEqual((await skills("--connected")).map((one) => one.name), all.map((one) => one.name));
});

test("one skill: its words without the head, its settings and its use", async () => {
  const shown = await it.ok("show", await idOf("deneme report"));
  assert.deepEqual([shown.skill.name, shown.skill.description, shown.instructions, shown.settings.editor, shown.skill.used], ["deneme report", "Use for deneme 4.", "deneme body 4", "on", "0 times"]);
  await it.no("NOT_FOUND", "show", "0e0e0000-0000-4000-8000-000000000000");
});

test("make a skill from Markdown, with the description that the first request drops", async () => {
  const path = join(here, "weekly.md");
  writeFileSync(path, "---\nname: deneme weekly\ndescription: Use it on Fridays\n---\n\n# deneme steps\n");
  const made = await it.both("create", "--file", path);
  assert.deepEqual([made.name, made.description], ["deneme weekly", "Use it on Fridays"]);
  const shown = await it.ok("show", String(made.skill));
  assert.deepEqual([shown.skill.description, shown.instructions, shown.settings.enabled], ["Use it on Fridays", "# deneme steps", "on"]);
  await it.no("VALIDATION_ERROR", "create", "deneme", "--text", "words");
  await it.no("VALIDATION_ERROR", "create", "deneme", "-d", "words");
});

test("a page becomes a skill", async () => {
  assert.deepEqual(await it.both("convert", PLAIN, "-d", "Use it for deneme"), { enabled: "on", description: "Use it for deneme" });
  assert.equal((await it.ok("show", PLAIN)).instructions, "deneme steps");
});

test("bring a folder in, as a new skill and over one that is there, and save one", async () => {
  const folder = join(here, "deneme-folder");
  mkdirSync(folder);
  await it.no("IO_ERROR", "upload", folder);
  writeFileSync(join(folder, "SKILL.md"), "no head");
  await it.no("VALIDATION_ERROR", "upload", folder);
  writeFileSync(join(folder, "SKILL.md"), "---\nname: deneme folder\ndescription: Use it for folders\n---\n\ndeneme inside\n");
  const made = await it.both("upload", folder);
  assert.equal((await it.ok("show", String(made.skill))).instructions, "deneme inside");
  const over = await it.both("upload", join(folder, "SKILL.md"), "--to", await idOf("deneme made"));
  assert.equal(over.name, "deneme folder");
  assert.ok(!(await skills()).some((one) => one.name === "deneme made"));
  const saved = await it.ok("download", String(made.skill), "--out", join(here, "out"));
  assert.match(saved.saved, /^1 skill with [1-9]/);
  assert.match(readFileSync(saved.files.find((one: string) => one.endsWith("SKILL.md")), "utf8"), /^---\nname/);
});

test("where a skill shows, turning it off and on, and deleting it", async () => {
  const id = await idOf("deneme quiet");
  assert.deepEqual(await it.both("set", id, "--auto", "on", "--connected", "off", "--after-meetings", "on"), { auto: "on", connected: "off", "after-meetings": "on" });
  assert.ok(!(await skills("--connected")).some((one) => one.id === id));
  await it.no("VALIDATION_ERROR", "set", id);
  assert.deepEqual(await it.both("disable", id), { [id]: "off" });
  assert.equal((await it.ok("disable", id)).outcome, "no-op");
  assert.ok(!(await skills()).some((one) => one.id === id));
  assert.deepEqual(await it.both("enable", id), { [id]: "on" });
  assert.deepEqual(await it.both("delete", id), { [id]: "in the trash" });
  assert.ok(!(await skills()).some((one) => one.id === id));
});

test("Notion's plugins, and one of them saved", async () => {
  const { plugins } = await it.ok("plugins");
  assert.equal(plugins[0].name, "notion-skills-updater");
  assert.match((await it.ok("plugin-download", plugins[0].id, "--out", join(here, "plugins"))).saved, /files?$/);
});

import assert from "node:assert/strict";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { after, test } from "node:test";
import { bench } from "../block/fake.ts";

const it = bench("folder");
const here = mkdtempSync(join(tmpdir(), "deneme-"));
after(() => rmSync(here, { recursive: true, force: true }));
const FOLDER = "0e0e40b2964a492d834be8b54c944c3d";
const paths = async (folder = FOLDER): Promise<string[]> => {
  const { items } = await it.ok("show", folder);
  return typeof items === "string" ? [] : items.map((one: any) => `${one.type} ${one.path}`);
};
const local = (name: string): string => {
  writeFileSync(join(here, name), "deneme bytes");
  return join(here, name);
};

test("what is in a folder, and in the folders inside it", async () => {
  assert.deepEqual(await paths(), ["folder deneme sub", "file deneme.csv", "file deneme_resim_.png"]);
  assert.match((await it.ok("/folder", FOLDER)).view, /the folder 'deneme folder/);
  await it.no("NOT_FOUND", "show", "0e0e0000-0000-4000-8000-000000000000");
  await it.no("VALIDATION_ERROR", "show", "words");
  await it.no("VALIDATION_ERROR", "show", it.desk.page || "0e0e53e5-7149-4fff-8b5a-4a5ec8a792dd");
});

test("make a folder on a page and one inside it, put files in and download it all", async () => {
  const made = await it.both("create", "deneme contracts", "--in", "0e0e53e5-7149-4fff-8b5a-4a5ec8a792dd");
  const folder = String(made.id);
  assert.deepEqual(await paths(folder), []);
  assert.match((await it.ok("get", folder, "--out", here)).files, /^0 files/);
  const inner = String((await it.both("create", "deneme inner", "--in", folder)).id);
  const added = await it.both("add", folder, local("deneme a.txt"), local("deneme b.txt"));
  assert.match(String(added.added), /deneme a\.txt \(12 B\), deneme b\.txt/);
  await it.changed("add", inner, local("deneme a.txt"), "--name", "deneme c.txt");
  assert.deepEqual(await paths(folder), ["folder deneme inner", "file deneme inner/deneme c.txt", "file deneme a.txt", "file deneme b.txt"]);
  const got = await it.ok("get", folder, "--out", join(here, "out"));
  assert.match(got.saved, /^3 of 3 files/);
  assert.equal(readFileSync(join(here, "out", "deneme inner", "deneme c.txt"), "utf8"), "a,b\n1,2\n");
  await it.no("IO_ERROR", "add", folder, join(here, "nothing"));
});

test("take items out, rename and delete", async () => {
  await it.both("remove", FOLDER, "deneme.csv", "deneme sub");
  assert.deepEqual(await paths(), ["file deneme_resim_.png"]);
  assert.match(await it.no("VALIDATION_ERROR", "remove", FOLDER, "deneme.csv"), /deneme_resim_\.png/);
  assert.deepEqual(await it.both("rename", FOLDER, "deneme other"), { title: "deneme other" });
  assert.equal((await it.ok("rename", FOLDER, "deneme other")).outcome, "no-op");
  assert.deepEqual(await it.both("delete", FOLDER), { [FOLDER]: "in the trash" });
  await it.no("NOT_FOUND", "delete", "0e0e0000-0000-4000-8000-000000000000");
});

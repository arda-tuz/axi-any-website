import assert from "node:assert/strict";
import { existsSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { after, test } from "node:test";
import { bench } from "../block/fake.ts";

const it = bench("file");
const short = (id: unknown): string => String(id).replace(/-/g, "");
const folder = mkdtempSync(join(tmpdir(), "deneme-"));
after(() => rmSync(folder, { recursive: true, force: true }));
const local = (name: string, content: string | Buffer = "deneme bytes"): string => {
  writeFileSync(join(folder, name), content);
  return join(folder, name);
};
const files = async (...words: string[]): Promise<any[]> => {
  const { files: found } = await it.ok("list", it.desk.page, ...words);
  return typeof found === "string" ? [] : found;
};

test("the files of a page with cover, kinds, names and sizes, in one request", async () => {
  it.requests();
  const all = await files();
  assert.equal(it.requests().filter((one) => one === "file-subtree").length, 1);
  assert.deepEqual(all.map((one) => one.type).slice(0, 4), ["cover", "image", "pdf", "file"]);
  assert.deepEqual([all[2].name, all[2].size, all[2].where], ["deneme.pdf", "382 B", "Notion"]);
  assert.deepEqual((await files("--type", "pdf")).map((one) => one.name), ["deneme.pdf"]);
  assert.match((await it.ok("list", it.desk.page, "--type", "video")).files, /^0 files/);
});

test("upload files, and put them on a page by their type in the same command", async () => {
  it.requests();
  const made = await it.changed("upload", local("deneme new.png"), "--to", it.desk.page);
  assert.match(String(made.added), /^[0-9a-f]{32} image deneme new\.png$/);
  assert.deepEqual(it.requests().filter((one) => /upload|append/.test(one)), ["rest-upload-create", "rest-upload-send", "file-block-append"]);
  assert.equal((await files()).at(-1).name, "deneme new.png");
  await it.both("upload", local("deneme sound.mp3"), local("deneme film.mp4"), "--after", short(it.desk.block("deneme heading").id), "--caption", "deneme **caption**");
  const [, first, second] = it.desk.inside(it.desk.page);
  assert.match(`${first} ${second}`, /^audio .*video /);
  assert.match(it.requests().includes("rest-upload-send") ? "sent" : "", /sent/);
  await it.both("upload", local("deneme.html"), "--to", it.desk.page, "--start", "--kind", "file");
  assert.match(it.desk.inside(it.desk.page)[0] as string, /^file/);
  await it.both("upload", local("deneme cover.jpg"), "--to", it.desk.page, "--as", "cover");
  assert.equal((await files("--type", "cover"))[0].name, "deneme cover.jpg");
  const kept = await it.both("upload", local("deneme a.txt"), "--to", it.desk.page, "--property", "deneme files");
  assert.equal(kept["deneme files"], "deneme old.txt, deneme a.txt");
  assert.equal((await it.both("upload", local("deneme b.txt"), "--to", it.desk.page, "--property", "deneme files", "--replace"))["deneme files"], "deneme b.txt");
});

test("a file over 20 MB goes in parts", async () => {
  const path = local("deneme big.zip", Buffer.alloc(21 * 1024 * 1024));
  it.requests();
  await it.changed("upload", path);
  assert.deepEqual(it.requests().filter((one) => /upload/.test(one)), ["rest-upload-create", "rest-upload-send", "rest-upload-send", "rest-upload-send", "rest-upload-complete"]);
  const { uploads } = await it.ok("list");
  assert.deepEqual([uploads[0].name, uploads[0].status], ["deneme big.zip", "uploaded"]);
  const shown = await it.ok("show", uploads[0].id);
  assert.deepEqual([shown.name, shown.status], ["deneme big.zip", "uploaded"]);
  assert.match((await it.ok("list", "--status", "expired")).uploads, /^0 uploads/);
  await it.no("NOT_FOUND", "show", "0e0e0000-0000-4000-8000-000000000000");
});

test("what cannot be uploaded is said before anything is sent", async () => {
  it.requests();
  await it.no("IO_ERROR", "upload", join(folder, "nothing.png"));
  await it.no("IO_ERROR", "upload", local("empty.txt", ""));
  await it.no("VALIDATION_ERROR", "upload", local("a.png"), "--as", "icon");
  assert.ok(!it.requests().some((one) => /upload/.test(one)));
});

test("download the files of a page, with the store that needs no cookie when the first one refuses", async () => {
  const out = join(folder, "out");
  const got = await it.ok("get", it.desk.page, "--type", "pdf,file", "--out", out);
  assert.match(got.saved, /^(\d+) of \1 files/);
  assert.equal(readFileSync(join(out, "deneme.pdf"), "utf8"), "a,b\n1,2\n");
  it.fake.override("file-bytes", { status: 403, body: "Forbidden", headers: { "content-type": "text/plain" } });
  it.requests();
  const other = join(folder, "other");
  const again = await it.ok("get", short((await files("--type", "pdf"))[0].id), "--out", other);
  assert.match(again.saved, /^1 of 1 file/);
  assert.ok(it.requests().includes("file-store"));
  it.fake.restore();
  assert.ok(existsSync(join(other, "deneme.pdf")) && readdirSync(other).length <= 2);
  assert.match((await it.ok("get", it.desk.page, "--links", "--type", "pdf")).files[0].address, /signature=/);
  assert.match((await it.ok("get", short(it.desk.block("deneme heading").id))).files, /^0 files/);
});

test("the text of a file, of an upload, and of one that has none", async () => {
  const of = async (name: string): Promise<string> => (await files()).find((one) => one.name === name).id;
  const read = await it.ok("text", await of("deneme.csv"));
  assert.deepEqual([read.file, read.text.trim()], ["deneme.csv", "a,b\n1,2"]);
  assert.match((await it.ok("text", await of("deneme new.png"))).text, /holds no text: its type is image\/png/);
  await it.changed("upload", local("deneme long.csv"), "--to", it.desk.page);
  const id = await of("deneme long.csv");
  const cut = await it.ok("text", id);
  assert.ok(cut.text.length < 6100 && /--full/.test(cut.help[0]));
  assert.ok((await it.ok("text", id, "--full")).text.length > 10000);
  assert.equal((await it.ok("text", "0e0e3621-0ba0-4db1-86f1-4855b2e71bd1", "--upload")).text.trim(), "a,b\n1,2");
  await it.no("VALIDATION_ERROR", "text", short(it.desk.block("deneme heading").id));
});

test("the room the files take", async () => {
  it.fake.override("file-space-storage", { body: { storedBytes: 3 * 1024 * 1024 } });
  assert.match((await it.ok("storage")).files_take, /^3(\.0)? MB \(3145728 bytes\)$/);
  it.fake.restore();
});

import assert from "node:assert/strict";
import { readFileSync, statSync } from "node:fs";
import { join } from "node:path";
import { after, before, test } from "node:test";
import { openWorld, type TestWorld } from "../../../test/e2e/harness.ts";
import { CODE, idOf, TABLE } from "./fake.ts";

let world: TestWorld;

before(async () => {
  world = await openWorld();
  await world.signIn();
});

after(async () => {
  assert.deepEqual(world.fake.unmatched.map((r) => `${r.method} ${r.path}`), []);
  assert.deepEqual(world.fake.problems, []);
  await world.close();
});

const run = async (...args: string[]): Promise<any> => {
  const result = await world.run(["article", ...args, "--json"]);
  assert.equal(result.code, 0, result.stdout);
  return result.json();
};

/** The whole text; `at` says where a picture is. */
const expected = (at: (n: number, web: string) => string): string => [
  "👩‍🚀 Trees are **tall** and [our guide ](https://garden.example/guide)says why. See https://garden.example/oak.",
  "## Which trees",
  "- Oak\n   - Red oak\n- Elm\n  in the north",
  "### In order",
  "1. Dig\n2. Plant",
  `![photo 1](${at(1, "https://pbs.twimg.com/media/valley?format=jpg&name=orig")})\n_The valley / in spring_`,
  TABLE,
  CODE,
  "> A tree is patient.\n> So am I.",
  "---",
  `> Post ${idOf(2)} by @second_writer (Second Writer), 2026-01-05 10:00:\n> A post\n> in two lines\n> [photo https://pbs.twimg.com/media/inside?format=jpg&name=orig]`,
  `> Post ${idOf(900)} (X does not show this post: deleted, protected or withheld)`,
  `[video 2](${at(2, "https://video.twimg.com/amplify_video/1/vid/avc1/1280x640/film.mp4?tag=1")})`,
  '(SOMETHING_NEW: {"said":"words nobody expected"})',
  "The last words.",
].join("\n\n");

test("article prints the whole text as Markdown: headings, lists, links, tables, code, pictures, embedded posts, and parts it does not know", async () => {
  const answer = await run(`https://x.com/sample_writer/article/${idOf(1)}`);
  assert.equal(answer.text, expected((_, web) => web));
  assert.equal(answer.article.title, "On trees");
  assert.equal(answer.article.by, "@sample_writer (Sample Writer)");
  assert.equal(answer.article.published, "2026-01-05 10:00");
  assert.equal(answer.article.changed, "2026-01-06 10:00");
  assert.equal(answer.article.cover, "https://pbs.twimg.com/media/cover?format=jpg&name=orig");
});

test("article says when a post is no article, does not exist, or is no post", async () => {
  const plain = await world.run(["article", idOf(2)]);
  assert.equal(plain.code, 1);
  assert.match(plain.stdout, /is not an article[\s\S]*x-axi post /);
  const unknown = await world.run(["article", "download", idOf(900)]);
  assert.equal(unknown.code, 1);
  assert.match(unknown.stdout, /code: NOT_FOUND/);
  assert.equal((await world.run(["article", "trees"])).code, 2);
  assert.match((await world.run(["article", "https://x.com/i/article/2000000000000000001"])).stdout, /inner id/);
});

test("article download saves the text with its cover, pictures and videos beside it, once, and goes on after a failure", async () => {
  const out = join(world.work, "article");
  world.fake.override("article-video", { status: 404, body: "" }, 1);
  const broken = await world.run(["article", "download", idOf(1), "--out", out, "--json"]);
  assert.equal(broken.code, 1);
  assert.match(broken.json().result, /^the text and 2 of 3 pictures and videos on disk.*1 failed/);
  const saved = await run("download", idOf(1), "--out", out);
  assert.deepEqual(saved.files.map((f: any) => [f.n, f.kind, f.status]), [[0, "cover", "exists"], [1, "photo", "exists"], [2, "video", "downloaded"]]);
  for (const file of saved.files) assert.equal(statSync(file.path).size, file.bytes);
  assert.ok(world.fake.sent("article-video").every((r) => r.path.includes("1280x640")));
  const text = readFileSync(saved.text.path, "utf8");
  assert.ok(text.startsWith("# On trees\n\n@sample_writer (Sample Writer), 2026-01-05 10:00 UTC\n"));
  assert.ok(text.endsWith(`![cover](${idOf(1)}-0.jpg)\n\n${expected((n) => `${idOf(1)}-${n}.${n === 1 ? "jpg" : "mp4"}`)}\n`));
  assert.equal(saved.text.status, "exists");
});

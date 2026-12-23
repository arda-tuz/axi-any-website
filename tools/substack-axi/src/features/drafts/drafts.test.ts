import assert from "node:assert/strict";
import { writeFileSync } from "node:fs";
import { join } from "node:path";
import { test } from "node:test";
import { bench, changed, ids } from "../../../test/e2e/bench.ts";
import { worldOf } from "../../../test/e2e/substack.ts";
import { PLAIN, TIMED } from "./fake.ts";

const it = bench("drafts");
const kept = (): Record<number, any> => worldOf(it.world.fake).drafts;

test("drafts list and view: what is in a draft, who may answer, and when it goes out", async () => {
  const rows = await it.rows("list", "--all");
  assert.deepEqual(ids(rows), [`c-${PLAIN}`, `c-${TIMED}`]);
  assert.equal(rows[0].has, "image");
  assert.equal(rows[1].publishes_at, "2099-01-15 09:30");
  const one = await it.ok("view", `c-${TIMED}`);
  assert.equal(one.draft.who_can_reply, "me");
  assert.equal(one.place.row, "2 of the 2 shown");
  await it.no("NOT_FOUND", "view", "c-1");
});

test("drafts save sends text, links and marks the way the page's composer does", async () => {
  const done = await it.ok("save", "--text", "One **bold** line\nand [a word](https://garden.example)\n\nLast", "--link", "https://garden.example/a", "--who", "paid");
  // Substack puts the address in the place of the words of a link: they go beside it, and all of it arrives.
  assert.equal(done.outcome, "applied", JSON.stringify(done));
  const id = Number(String(changed(done).draft).slice(2));
  assert.match(kept()[id].body, /and a word \(https:\/\/garden\.example\)/);
  const body = it.sent("note-draft");
  assert.equal(body.replyMinimumRole, "paid_subscriber");
  assert.equal(body.attachmentIds.length, 1);
  assert.deepEqual(body.bodyJson.content.map((line: any) => (line.content ?? []).map((piece: any) => [piece.text, piece.marks?.[0].type])), [[["One ", undefined], ["bold", "bold"], [" line", undefined]], [["and ", undefined], ["a word (", undefined], ["https://garden.example", "link"], [")", undefined]], [["Last", undefined]]]);
  assert.equal(kept()[id].attachments[0].linkMetadata.url, "https://garden.example/a");
  await it.ok("delete", `c-${id}`);
  assert.equal(kept()[id], undefined);
});

test("a picture and a poll are made first, then named by the draft; what Substack would drop is refused", async () => {
  const picture = join(it.world.work, "pot.png");
  writeFileSync(picture, Buffer.from("89504e47", "hex"));
  await it.ok("save", "--image", picture);
  assert.equal(it.sent("note-image").image, "data:image/png;base64,iVBORw==");
  assert.equal(it.sent("note-draft").attachmentIds.length, 1);
  await it.ok("save", "--text", "Which?", "--poll", "Oak", "--poll", "Pine", "--poll-hours", "72");
  assert.deepEqual(it.sent("note-poll"), { options: ["Oak", "Pine"], expiry: 72 });
  const before = Object.keys(kept()).length;
  await it.no("VALIDATION_ERROR", "save", "--poll", "Oak", "--poll", "Pine", "--link", "https://garden.example");
  await it.no("VALIDATION_ERROR", "save", "--poll", "Oak");
  await it.no("VALIDATION_ERROR", "save", "--image", join(it.world.work, "none.png"));
  await it.no("VALIDATION_ERROR", "save");
  assert.equal(Object.keys(kept()).length, before);
});

test("a changed text leaves the time, the pictures and who may answer as they were", async () => {
  const done = await it.ok("edit", `c-${TIMED}`, "--text", "Even later");
  assert.equal(done.outcome, "applied");
  const draft = kept()[TIMED];
  assert.deepEqual([draft.body, draft.trigger_at, draft.reply_minimum_role], ["Even later", "2099-01-15T09:30:00.000Z", "only_me"]);
  await it.ok("edit", `c-${PLAIN}`, "--text", "A whole thought");
  assert.deepEqual(it.sent("draft-edit").attachmentIds, ["img-7"]);
});

test("schedule takes a time with or without a zone, unschedule takes it away", async () => {
  await it.ok("schedule", `c-${PLAIN}`, "--at", "2099-03-01T12:00+03:00");
  assert.equal(kept()[PLAIN].trigger_at, "2099-03-01T09:00:00.000Z");
  assert.equal(kept()[PLAIN].body.length > 0, true);
  await it.ok("unschedule", `c-${PLAIN}`);
  assert.equal(kept()[PLAIN].trigger_at, null);
  for (const time of ["2001-01-01 10:00", "tomorrow"]) await it.no("VALIDATION_ERROR", "schedule", `c-${PLAIN}`, "--at", time);
});

test("publishing is the browser's step: the command names the draft and sends nothing", async () => {
  const before = worldOf(it.world.fake).writes.length;
  const answer = await it.no("NEEDS_BROWSER", "publish", `c-${PLAIN}`);
  assert.match(answer.batch[0].input.url, new RegExp(`draftId=${PLAIN}$`));
  assert.equal(answer.read_back, `substack-axi note view c-${PLAIN}`);
  assert.equal(worldOf(it.world.fake).writes.length, before);
});

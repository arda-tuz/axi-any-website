import assert from "node:assert/strict";
import { test } from "node:test";
import { bench, changed, ids } from "../../../test/e2e/bench.ts";
import { MINE, ONMINE } from "../../../test/e2e/threads.ts";

const it = bench("notifications");

test("what happened, by kinds, with the post or person behind it", async () => {
  const all = await it.rows("list", "--all");
  assert.deepEqual(all.map((row: any) => [row.who, row.what, row.post]), [["herb_ann", "Replied to you (new)", ONMINE], ["bo_sails", "like (new)", MINE], ["dee_asks", "Requested to follow you (earlier)", "-"], ["harbor.news", "Suggested for you (earlier)", "-"]]);
  const only = await it.ok("list", "--only", "replies");
  assert.deepEqual(only.notifications.map((row: any) => row.text), ["A fine post"]);
  assert.match(only.page, /\/activity\/replies$/);
  assert.equal(it.sent("notifications-list").selected_filters, "text_post_app_replies");
  await it.no("VALIDATION_ERROR", "list", "--only", "gossip");
});

test("the number of new ones, and marking all as seen", async () => {
  assert.equal((await it.ok("count")).new_notifications, 2);
  assert.deepEqual(changed(await it.ok("seen")), { new: "0" });
  assert.match((await it.ok("seen")).result, /no-op/);
  assert.equal((await it.ok("count")).new_notifications, 0);
});

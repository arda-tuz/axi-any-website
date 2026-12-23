import assert from "node:assert/strict";
import { test } from "node:test";
import { bench, ids } from "../../../test/e2e/bench.ts";
import { HERBS, SHIPS } from "../../../test/e2e/substack.ts";
import type { PubState } from "./fake.ts";

const it = bench("pub");
const state = (): PubState => it.world.stateOf<PubState>("pub");
/** The fake has one host for all publications: this says which one answers. */
const at = (id: number): void => void (state().world.here = id);

test("a publication: what it is, what it costs, and the reader's subscription", async () => {
  const herbs = await it.ok("view", "herbs");
  assert.equal(herbs.publication.payments, "free only");
  assert.match(herbs.publication.you, /subscribed \(free\) since 2026-11-05/);
  const ships = await it.ok("view", String(SHIPS));
  assert.match(JSON.stringify(ships.publication), /7.*usd.*month|usd 7/i);
  assert.ok(ships.actions.some((act: any) => /pub subscribe ships/.test(act.command)));
  await it.no("VALIDATION_ERROR", "view", "not a name");
});

test("its posts by order and words, its people and what it recommends", async () => {
  assert.deepEqual(ids(await it.rows("posts", "herbs", "--all")), ["p-902", "p-901"]);
  assert.deepEqual(ids(await it.rows("posts", "herbs", "--sort", "top", "--all")), ["p-901", "p-902"]);
  assert.deepEqual(ids(await it.rows("posts", "herbs", "--search", "mint")), ["p-901"]);
  assert.deepEqual(ids(await it.rows("people", "herbs")), ["@herb_ann"]);
  assert.deepEqual(ids(await it.rows("people", "www.ships.example")), ["@herb_ann"]);
  assert.deepEqual((await it.rows("list")).map((row) => [row.id, row.membership, row.emails]), [["herbs", "free", "on"]]);
});

test("everything a publication recommends, those the account subscribes to as well", async () => {
  // `/recommendations/from` leaves out what the account reads; the list 0 has it.
  const all = await it.ok("recommends", "herbs");
  assert.deepEqual(all.publications.map((row: any) => [row.id, row.address]), [["ships", "https://www.ships.example"], ["herbs", "https://herbs.substack.com"]]);
  assert.match(all.showing, /whole list/);
  assert.equal(all.not_shown, undefined);
  state().counted = 31;
  const part = await it.ok("recommends", "herbs");
  assert.match(part.count, /2 of 31/);
  assert.match(part.not_shown, /^29 you subscribe to/);
  assert.doesNotMatch(part.showing, /whole list/);
  assert.match(JSON.stringify(await it.ok("recommends", String(SHIPS))), /0 publications/);
  // A domain of its own is no name below substack.com.
  assert.match(JSON.stringify(await it.ok("lists", "www.ships.example")), /https:\/\/www\.ships\.example\/recommendations/);
});

test("a publication that moved to another host is followed there for its archive and its people", async () => {
  for (const command of ["posts", "people"]) {
    state().world.moved = "herbs.example";
    assert.ok((await it.rows(command, "www.herbs.example")).length);
    assert.equal(state().world.moved, undefined, `${command}: the old host was asked first`);
  }
});

test("a domain that is no longer Substack's gives no posts that no command could open", async () => {
  it.world.fake.override("pub-archive", { status: 200, body: { posts: [{ id: 8757509572881, slug: "x", title: "Elsewhere", post_date: "2026-11-20T09:30:00.000Z" }], nextCursor: null } }, 1);
  assert.match((await it.no("NOT_FOUND", "posts", "left.example")).error, /has left Substack/);
});

test("subscribe for free with the account's own address, and end it", async () => {
  at(SHIPS);
  assert.equal((await it.ok("subscribe", "ships")).outcome, "applied");
  assert.equal(it.sent("pub-subscribe").email, "sample.reader@example.com");
  assert.equal((await it.ok("subscribe", "ships")).outcome, "no-op");
  assert.equal((await it.ok("unsubscribe", "ships")).outcome, "applied");
  assert.deepEqual(state().subscriptions.map((one) => one.publication_id), [HERBS]);
  assert.equal((await it.ok("unsubscribe", "ships")).outcome, "no-op");
  await it.no("NOT_FOUND", "hide", "ships");
  at(HERBS);
});

test("e-mails off and on, hidden and shown on the profile", async () => {
  const mine = (): any => state().subscriptions[0];
  await it.ok("hide", "herbs");
  assert.equal(mine().visibility, "private");
  await it.ok("show", "herbs");
  assert.equal(mine().visibility, "public");
  // A free subscription without e-mails is shown nowhere: the way back has to work all the same.
  assert.equal((await it.ok("emails-off", "herbs")).outcome, "applied");
  assert.equal(mine().email_disabled, true);
  assert.equal((await it.ok("emails-on", "herbs")).outcome, "applied");
  assert.equal(mine().email_disabled, false);
});

test("the lists a publication keeps, by number or short name, and the newest posts of one", async () => {
  state().counted = 31;
  assert.deepEqual((await it.rows("lists", "herbs")).map((row) => [row.id, row.name, row.holds]), [["0", "Recommendations", "31 publications"], ["63", "Boats", "1 publication"]]);
  assert.deepEqual(ids(await it.rows("one-list", "herbs", "boats")), ["ships"]);
  // The site gives 20 and no second part: the answer says so instead of looking whole.
  const first = await it.ok("one-list", "herbs", "0");
  assert.match(first.not_shown, /first 20.*pub recommends herbs/);
  assert.match(first.count, /2 of 31/);
  assert.deepEqual(ids(await it.rows("list-feed", "herbs", "63", "--all")), ["p-903", "c-701"]);
  const none = await it.no("NOT_FOUND", "one-list", "herbs", "planes");
  assert.match(JSON.stringify(none.help), /63 .*Boats/);
});

test("a paid subscription is not ended here", async () => {
  Object.assign(state().subscriptions[0], { membership_state: "subscribed" });
  await it.no("FORBIDDEN", "unsubscribe", "herbs");
  assert.equal(state().subscriptions.length, 1);
});

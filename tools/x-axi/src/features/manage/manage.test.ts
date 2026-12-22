import assert from "node:assert/strict";
import { after, before, beforeEach, test } from "node:test";
import { openWorld, type TestWorld } from "../../../test/e2e/harness.ts";
import { CALLS, IN_COMMUNITY, OTHER, OTHERS_REPLY, OWN, REPLY, REPOST, SECOND, type ManageState } from "./fake.ts";

let world: TestWorld;
let state: ManageState;

before(async () => {
  world = await openWorld();
  state = world.stateOf<ManageState>("manage");
  await world.signIn();
});
beforeEach(() => {
  state.writes = [];
});
after(async () => {
  assert.deepEqual(world.fake.unmatched.map((r) => `${r.method} ${r.path}`), []);
  assert.deepEqual(world.fake.problems, []);
  await world.close();
});

const call = async (code: number, ...args: string[]): Promise<any> => {
  const result = await world.run(["manage", ...args, "--json"]);
  assert.equal(result.code, code, result.stdout);
  return result.json();
};
/** Done, seen in the read after it, with exactly these requests. */
const applied = async (sent: string[], ...args: string[]): Promise<any> => {
  const answer = await call(0, ...args);
  assert.equal(answer.outcome, "applied", JSON.stringify(answer));
  assert.deepEqual(state.writes, sent);
  state.writes = [];
  return answer;
};
/** Nothing is sent: it is so already, or it is refused. */
const still = async (...args: string[]): Promise<void> => {
  assert.equal((await call(0, ...args)).outcome, "no-op");
  assert.deepEqual(state.writes, []);
};
const refused = async (code: number, pattern: RegExp, ...args: string[]): Promise<void> => {
  assert.match((await call(code, ...args)).error, pattern);
  assert.deepEqual(state.writes, []);
};

test("manage pin names the post it replaces, unpin leaves none, and only an own post is taken", async () => {
  const dry = await call(0, "pin", OWN, "--dry-run");
  assert.match(JSON.stringify(dry), new RegExp(`it takes the place of ${SECOND}`));
  assert.deepEqual(state.writes, []);
  const done = await applied([`manage-pin ${OWN}`], "pin", OWN);
  assert.match(done.way_back, new RegExp(`manage pin ${SECOND}`));
  assert.equal(state.pinned, OWN);
  await still("pin", OWN);
  await still("unpin", SECOND);
  await applied([`manage-unpin ${OWN}`], "unpin", `https://x.com/sample_reader/status/${OWN}`);
  assert.equal(state.pinned, "");
  await refused(1, /is by @herb_ann, not by you/, "pin", OTHER);
  await refused(2, new RegExp(`is a repost: use the id of the post itself, ${OTHER}`), "pin", REPOST);
  await refused(1, /X shows no post/, "pin", "2000000000000009999");
  state.refuse = "yes";
  assert.match((await call(1, "pin", OWN)).error, /did not take the change/);
  assert.equal(state.pinned, "");
});

test("manage highlight and unhighlight read the tab's own mark, and say when the account has no Highlights", async () => {
  await still("unhighlight", OWN);
  await applied([`manage-highlight ${OWN}`], "highlight", OWN);
  await still("highlight", OWN);
  await applied([`manage-unhighlight ${OWN}`], "unhighlight", OWN);
  state.canHighlight = false;
  await refused(1, /they belong to Premium/, "highlight", OWN);
  state.canHighlight = true;
  await refused(1, /not by you/, "highlight", OTHER);
});

test("manage who-can-reply sends X's name for each group, opens the post again, and refuses what X does not offer", async () => {
  await still("who-can-reply", OWN, "everyone");
  await applied([`manage-limit ${OWN} Community`], "who-can-reply", OWN, "following");
  const next = await applied([`manage-limit ${OWN} MyNetwork`], "who-can-reply", OWN, "network");
  assert.match(next.way_back, new RegExp(`manage who-can-reply ${OWN} following`));
  await applied([`manage-limit ${OWN} ByInvitation`], "who-can-reply", OWN, "mentioned");
  await applied([`manage-limit ${OWN} Verified`], "who-can-reply", OWN, "verified");
  state.network = false;
  await refused(1, /does not offer this account 'Accounts you follow & who they follow'/, "who-can-reply", OWN, "network");
  await refused(1, /does not offer this account 'Subscribers'/, "who-can-reply", OWN, "subscribers");
  await applied([`manage-open ${OWN}`], "who-can-reply", OWN, "everyone");
  await refused(2, /not one of everyone, verified, following/, "who-can-reply", OWN, "friends");
  await refused(2, /there the community decides/, "who-can-reply", IN_COMMUNITY, "verified");
  await refused(1, /not by you/, "who-can-reply", OTHER, "verified");
});

test("manage hide-reply hides a reply below an own post, show-reply brings it back, read from the page of hidden replies", async () => {
  await still("show-reply", REPLY);
  const done = await applied([`manage-hide ${REPLY}`], "hide-reply", REPLY);
  assert.match(done.way_back, /show-reply \d+`; not proven over HTTP: .*'Unhide reply'/);
  assert.match(done.target, new RegExp(`below your post ${OWN}`));
  await still("hide-reply", REPLY);
  await applied([`manage-show ${REPLY}`], "show-reply", REPLY);
  await refused(2, /is not a reply/, "hide-reply", OWN);
  await refused(1, /started by @herb_ann, not by you/, "hide-reply", OTHERS_REPLY);
});

test("manage mute and unmute switch the notifications of a conversation", async () => {
  await still("unmute", OTHER);
  const dry = await call(0, "mute", OTHER, "--dry-run");
  assert.match(dry.way_back, /manage unmute \d+`; not proven over HTTP: .*'Unmute this conversation'/);
  await applied([`manage-mute ${OTHER}`], "mute", OTHER);
  await still("mute", OTHER);
  await applied([`manage-unmute ${OTHER}`], "unmute", OTHER);
});

test("manage leave leaves at once, only where the owner is mentioned, and reports a refusal", async () => {
  await refused(2, /does not mention you/, "leave", OTHER);
  assert.match((await call(0, "leave", CALLS, "--dry-run")).way_back, /^none: /);
  assert.deepEqual(state.writes, []);
  state.refuse = "Failed";
  assert.match((await call(1, "leave", CALLS)).error, /it answered 'Failed'/);
  state.writes = [];
  await applied([`manage-leave ${CALLS}`], "leave", CALLS);
  await still("leave", CALLS);
});

test("manage note-request asks once, with a reason and a source, and says why X refuses", async () => {
  assert.match((await call(0, "note-request", OTHER, "--dry-run")).way_back, /^none: /);
  await refused(2, /at most 2000 characters, this one 2001/, "note-request", OTHER, "--reason", "x".repeat(2001));
  state.refuse = "RateLimit";
  const limited = await call(1, "note-request", OTHER);
  assert.match(limited.error, /the daily limit of requests is reached/);
  state.writes = [];
  await applied([`manage-ask-note ${OTHER} https://x.com/i/status/${CALLS} Moss cures nothing`], "note-request", OTHER, "--reason", "Moss cures nothing", "--source", `https://x.com/herb_ann/status/${CALLS}`);
  await still("note-request", OTHER);
  state.noted.add(CALLS);
  await still("note-request", CALLS);
});

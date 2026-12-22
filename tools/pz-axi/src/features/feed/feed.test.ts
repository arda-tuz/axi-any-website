import assert from "node:assert/strict";
import { after, before, test } from "node:test";
import { fixtureOf, openWorld, type TestWorld } from "../../../test/e2e/harness.ts";
import { CLASS, GROUP, OTHER_CLASS, type FeedState, type Post } from "./fake.ts";

/**
 * The feed group, end to end: the CLI runs as a subprocess against the fake Piazza and the tests
 * read what an agent reads. parity.md names these tests by title as the evidence of each row.
 */
let world: TestWorld;
let state: FeedState;
const C = ["--class", CLASS];

before(async () => {
  world = await openWorld();
  state = world.stateOf<FeedState>("feed");
  await world.signIn();
});

after(async () => {
  try {
    // Every request the CLI sent was one the page was seen sending, and the fake stayed inside the fixtures' shapes.
    assert.deepEqual(world.fake.unmatched.map((r) => `${r.method} ${r.path}`), []);
    assert.deepEqual(world.fake.problems, []);
  } finally {
    await world.close();
  }
});

/** What the CLI sent to one operation during `run`, as the request bodies' params. */
async function sending<T>(ids: string[], run: () => Promise<T>): Promise<{ result: T; sent: Record<string, Array<Record<string, unknown>>> }> {
  const before = Object.fromEntries(ids.map((id) => [id, world.fake.sent(id).length]));
  const result = await run();
  const sent = Object.fromEntries(ids.map((id) => [id, world.fake.sent(id).slice(before[id]).map((r) => ((r.body as { params?: Record<string, unknown> } | null | undefined)?.params ?? {}))]));
  return { result, sent };
}

test("feed lists the class feed under the page's headings, with its marks, and pages through it", async () => {
  const { result: first, sent } = await sending(["feed-my-feed", "page-class"], () => world.run(["feed", ...C]));
  assert.equal(first.code, 0, first.stdout);
  assert.match(first.stdout, /view: "All Posts of class kfeedclass0001, Date - Newest"/);
  assert.match(first.stdout, /count: 30 of 45 posts\n/);
  assert.match(first.stdout, /drafts: "1 saved draft above the feed/);
  assert.match(first.stdout, /posts\[30\]\{id,heading,type,subject,marks,date,changed,snippet\}:/);
  // The page's headings and labels: Pinned first, "Last week" printed "Last Week", the week ranges.
  assert.match(first.stdout, /@45,Pinned,note,"deneme pinned: course rules",Instr; pinned,/);
  assert.match(first.stdout, /@43,Today,note,deneme note 43,unread; 1 update since you last viewed this; Instr,/);
  assert.match(first.stdout, /@42,Last Week,note,deneme note 42,private,/);
  assert.match(first.stdout, /@41,Last Week,question,deneme question 41 about hw1,unanswered; students' answer,"2026-12-10 01:00 UTC","-",deneme body with a < b & c and \*\*markdown\*\*/);
  assert.match(first.stdout, /@38,Week 12\/7 - 12\/13,question,[^\n]*instructors' answer; 1 unresolved followup,/);
  assert.match(first.stdout, /feed --class kfeedclass0001 --offset 30` for the 15 below/);
  // One feed request, of the most the site sends at once, with the class page for the saved order alongside.
  assert.deepEqual(sent["feed-my-feed"], [{ nid: CLASS, sort: "date_desc", offset: 0, limit: 170 }]);
  assert.equal(sent["page-class"]?.length, 1);

  // The next rows. What the class page said is kept, so one request.
  const { result: rest, sent: again } = await sending(["feed-my-feed", "page-class"], () => world.run(["feed", ...C, "--offset", "30", "--json"]));
  assert.match(rest.json().help.join(" "), /feed --class kfeedclass0001` for the rows above/);
  const json = rest.json();
  assert.equal(json.posts.length, 15);
  assert.equal(json.count, "15 of 45 posts");
  assert.equal(json.showing, "rows 31 to 45 of 45; 30 above, this is the end");
  assert.equal(json.posts[14].id, "@1");
  assert.equal(again["page-class"]?.length, 0);
  assert.equal(again["feed-my-feed"]?.length, 1);

  // Past the end.
  const past = await world.run(["feed", ...C, "--offset", "100"]);
  assert.equal(past.code, 0, past.stdout);
  assert.match(past.stdout, /45 posts/);
  assert.match(past.stdout, /nothing: row 101 is past the end of the 45 rows/);

  const small = (await world.run(["feed", ...C, "--limit", "5", "--json"])).json();
  assert.equal(small.posts.length, 5);
  assert.match(small.help.join(" "), /feed --limit 5 --class kfeedclass0001 --offset 5` for the 40 below/);
});

test("feed names the group of a group post and marks a reading-list post; the page's own bins: a running session's questions on top, My Reading List for students only", async () => {
  const [pinned, today, second, third] = state.posts as [Post, Post, Post, Post];
  const kept = [pinned, today, second, third].map((post) => ({ ...post }));
  Object.assign(today, { bucket: "must-reads", extra: { mr: 1, mrp: 1 } });
  Object.assign(second, { extra: { feed_groups: GROUP.id } });
  Object.assign(third, { extra: { live: "l2", upvotes: 2 } });
  state.live = { sessions: { l2: { id: "l2" } }, current: "l2" };
  try {
    const student = await world.run(["feed", ...C, "--limit", "4", "--fresh"]);
    assert.match(student.stdout, /posts\[4\]\{[^}]*\}:\n {2}@42,Live Q&A,[^\n]*2 upvotes[^\n]*\n {2}@45,Pinned,[^\n]*\n {2}@44,My Reading List,[^\n]*Added to reading list \(required\)[^\n]*\n {2}@43,Today,[^\n]*group deneme-lab-a/);
    assert.doesNotMatch(student.stdout, /@43,[^\n]*private/);
    // An instructor's page has no reading-list bin: the post stands under its date.
    state.role = 10;
    const instructor = (await world.run(["feed", ...C, "--limit", "4", "--fresh", "--json"])).json();
    const moved = instructor.posts.find((one: { id: string }) => one.id === "@44");
    assert.match(moved.heading, /^(?:Yesterday|This Week|Last Week|Week \d+\/\d+ - \d+\/\d+)$/);
    assert.match(moved.marks, /Added to reading list \(required\)/);
    // The session ended: its question goes back under the site's own heading.
    state.live = { sessions: { l2: { id: "l2" } } };
    const ended = (await world.run(["feed", ...C, "--limit", "4", "--json"])).json();
    assert.equal(ended.posts.find((one: { id: string }) => one.id === "@42").heading, "Last Week");
  } finally {
    [pinned, today, second, third].forEach((post, k) => {
      delete post.extra;
      Object.assign(post, kept[k]);
    });
    state.role = 0;
    state.live = {};
    await world.run(["feed", ...C, "--fresh"]);
  }
});

test("home shows the unread posts of the saved class", async () => {
  const saved = await world.run(["config", "set", "class", CLASS]);
  assert.equal(saved.code, 0, saved.stdout);
  const { result: home, sent } = await sending(["network.filter_feed"], () => world.run([]));
  assert.equal(home.code, 0, home.stdout);
  assert.match(home.stdout, /unread: "3 unread posts in class kfeedclass0001, newest first"/);
  assert.match(home.stdout, /unread_posts\[3\]\{id,type,subject,date\}:\n {2}@43,note,deneme note 43,/);
  assert.match(home.stdout, /feed --filter unread` for every unread post/);
  assert.deepEqual(sent["network.filter_feed"], [{ nid: CLASS, sort: "date_desc", unread: 1, hidden: "both" }]);
  // A class the feed cannot be read in: the rest of the home view still shows.
  await world.run(["config", "set", "class", OTHER_CLASS]);
  const refused = await world.run([]);
  assert.equal(refused.code, 0, refused.stdout);
  assert.match(refused.stdout, /user: Sample Student/);
  assert.match(refused.stdout, /unread: "not read: Piazza does not allow this: Not enrolled \(FORBIDDEN\)"/);
  // The tests below pass --class themselves; the saved class must not stand in for a forgotten one.
  await world.run(["config", "unset", "class"]);
});

test("feed of a class the account is not in is refused with the site's words", async () => {
  const result = await world.run(["feed", "--class", OTHER_CLASS, "--sort", "newest"]);
  assert.equal(result.code, 1);
  assert.match(result.stdout, /error: "Piazza does not allow this: Not enrolled"/);
  assert.match(result.stdout, /code: FORBIDDEN/);
  assert.equal(result.stderr, "");
});

test("feed --filter applies one filter of the Filters menu as the page sends it, and says so when nothing is there", async () => {
  const { result: unread, sent } = await sending(["network.filter_feed", "feed-my-feed"], () => world.run(["feed", ...C, "--filter", "unread"]));
  assert.equal(unread.code, 0, unread.stdout);
  assert.match(unread.stdout, /view: "Unread Posts of class kfeedclass0001, Date - Newest"/);
  assert.match(unread.stdout, /count: 3 of 3 posts/);
  assert.match(unread.stdout, /@36,Week 12\/7 - 12\/13,note,deneme note 36,unread; 3 updates since you last viewed this,/);
  assert.deepEqual(sent["network.filter_feed"], [{ nid: CLASS, sort: "date_desc", unread: 1, hidden: "both" }]);
  assert.deepEqual(sent["feed-my-feed"], []);

  const following = (await world.run(["feed", ...C, "--filter", "following", "--json"])).json();
  assert.deepEqual(following.posts.map((p: { id: string }) => p.id), ["@42", "@41", "@32"]);
  const mine = (await world.run(["feed", ...C, "--filter", "my-public-posts", "--json"])).json();
  assert.equal(mine.posts.length, 2);

  const { result: unanswered, sent: asked } = await sending(["network.filter_feed"], () => world.run(["feed", ...C, "--filter", "unanswered", "--json"]));
  assert.deepEqual(asked["network.filter_feed"]?.[0], { nid: CLASS, sort: "date_desc", unanswered: 1, hidden: "both" });
  assert.ok(unanswered.json().posts.every((p: { marks: string }) => /unanswered/.test(p.marks)));

  const due = await world.run(["feed", ...C, "--filter", "due-for-answer"]);
  assert.equal(due.code, 0);
  assert.match(due.stdout, /posts: 0 posts in Posts due for answer of class kfeedclass0001/);

  const both = await world.run(["feed", ...C, "--filter", "unread", "--folder", "exam"]);
  assert.equal(both.code, 2);
  assert.match(both.stdout, /the page applies one filter or one folder, not both/);
  const unknown = await world.run(["feed", ...C, "--filter", "starred"]);
  assert.equal(unknown.code, 2);
  assert.match(unknown.stdout, /unread, updated, unanswered, unresolved/);
});

test("feed folders lists the folder bar with its unread counts; feed --folder shows one folder", async () => {
  const { result: folders, sent } = await sending(["feed-my-feed"], () => world.run(["feed", "folders", ...C]));
  assert.equal(folders.code, 0, folders.stdout);
  assert.match(folders.stdout, /count: 6 of 6 folders/);
  assert.match(folders.stdout, /folders\[6\]\{id,unread\}:\n {2}hw1,0\n {2}hw2,0\n {2}exam,2\n {2}logistics,1\n {2}lab,0\n {2}other,0\n/);
  assert.deepEqual(sent["feed-my-feed"], [{ nid: CLASS, sort: "date_desc", offset: 0, limit: 1 }]);

  const { result: exam, sent: filtered } = await sending(["network.filter_feed"], () => world.run(["feed", ...C, "--folder", "exam", "--json"]));
  const json = exam.json();
  assert.equal(json.count, "8 of 8 posts");
  assert.match(json.view, /^folder exam of class kfeedclass0001/);
  assert.ok(json.posts.every((p: { subject: string }) => p.subject.startsWith("deneme")));
  assert.deepEqual(filtered["network.filter_feed"], [{ nid: CLASS, sort: "date_desc", folder: 1, filter_folder: "exam" }]);

  const none = await world.run(["feed", ...C, "--folder", "nosuchfolder"]);
  assert.equal(none.code, 1, none.stdout);
  assert.match(none.stdout, /error: class kfeedclass0001 has no folder 'nosuchfolder'/);
  assert.match(none.stdout, /Its folders: hw1, hw2, exam, logistics, lab, other/);
});

test("feed search finds posts with the matching words in bold, and says so when nothing matches", async () => {
  const { result: found, sent } = await sending(["feed-search"], () => world.run(["feed", "search", "question", "4", ...C]));
  assert.equal(found.code, 0, found.stdout);
  assert.match(found.stdout, /view: "search of class kfeedclass0001 for 'question 4', in the order of the site"/);
  assert.match(found.stdout, /results: 2 results/);
  assert.match(found.stdout, /@44,Today,question,deneme question 44 about hw2,instructors' answer,"2026-12-13 07:00 UTC","-","deneme \*\*question 4\*\*4 about hw2 deneme body of post 44,/);
  // A word bold in the post and matched by the search is bold once.
  const bold = (await world.run(["feed", "search", "markdown", ...C, "--json"])).json();
  assert.equal(bold.posts.length, 1);
  assert.match(bold.posts[0].snippet, /c and \*\*markdown\*\*\.\.\.$/);
  assert.deepEqual(sent["feed-search"], [{ nid: CLASS, sort: "date_desc", query: "question 4" }]);

  const none = await world.run(["feed", "search", "zzzz", ...C]);
  assert.equal(none.code, 0);
  assert.match(none.stdout, /posts: 0 posts match 'zzzz' in class kfeedclass0001\n/);
  const missing = await world.run(["feed", "search", ...C]);
  assert.equal(missing.code, 2);
});

test("feed drafts lists the saved drafts, and says so when there are none", async () => {
  const listed = await world.run(["feed", "drafts", ...C]);
  assert.equal(listed.code, 0, listed.stdout);
  assert.match(listed.stdout, /count: 1 of 1 draft/);
  assert.match(listed.stdout, /drafts\[1\]\{id,type,summary,to,folders,details,saved\}:\n {2}kfeeddraft0001,question,deneme draft question,Entire Class,hw1,deneme draft body,"2026-12-13 10:00 UTC"/);

  // A draft for a group names the group; a scheduled post is not a draft: it is in the Scheduled bin.
  const draft = state.drafts[0] as FeedState["drafts"][number];
  state.drafts.push({ ...draft, id: "kfeeddraft0002", summary: "deneme group draft", group: GROUP.id }, { ...draft, id: "kfeeddraft0003", summary: "deneme scheduled", scheduled: Date.parse("2027-01-04T09:00:00Z") });
  const bins = await world.run(["feed", "drafts", ...C]);
  assert.match(bins.stdout, /drafts\[2\]/);
  assert.match(bins.stdout, /deneme group draft,"?Class Group: deneme-lab-a/);
  assert.doesNotMatch(bins.stdout, /deneme scheduled/);
  assert.match(bins.stdout, /instr-posting scheduled --class kfeedclass0001` for the 1 scheduled post/);
  const top = (await world.run(["feed", ...C, "--json"])).json();
  assert.match(top.drafts, /^2 saved drafts above the feed/);
  assert.match(top.scheduled, /^1 scheduled post above the feed/);
  state.drafts.splice(1);

  const saved = state.drafts.splice(0);
  try {
    const none = await world.run(["feed", "drafts", ...C]);
    assert.equal(none.code, 0);
    assert.match(none.stdout, /drafts: 0 drafts saved in class kfeedclass0001 \(the page shows no Drafts bucket\)/);
    const feed = (await world.run(["feed", ...C, "--limit", "1", "--json"])).json();
    assert.equal(feed.drafts, undefined);
  } finally {
    state.drafts.push(...saved);
  }
});

test("feed sort saves the order and the feed follows it; --sort reads in another order without saving it", async () => {
  const preview = (await world.run(["feed", "sort", "oldest", ...C, "--dry-run", "--json"])).json();
  assert.equal(preview.dry_run, "nothing was sent");
  assert.deepEqual(preview.would_send.body, { method: "user.set", params: { stat: "feed.sort", val: "date_asc" } });
  assert.equal((state.config.feed as Record<string, unknown>).sort, "date_desc");

  const { result: saved, sent } = await sending(["feed-pref-set"], () => world.run(["feed", "sort", "oldest", ...C]));
  assert.equal(saved.code, 0, saved.stdout);
  assert.match(saved.stdout, /result: saved the feed order Date - Oldest/);
  assert.deepEqual(sent["feed-pref-set"], [{ stat: "feed.sort", val: "date_asc" }]);
  assert.equal((state.config.feed as Record<string, unknown>).sort, "date_asc");

  // The next read follows the saved order without --fresh and asks once, in that order.
  const { result: oldest, sent: reads } = await sending(["feed-my-feed"], () => world.run(["feed", ...C, "--limit", "3", "--json"]));
  const json = oldest.json();
  assert.match(json.view, /Date - Oldest$/);
  assert.deepEqual(json.posts.map((p: { id: string }) => p.id), ["@1", "@2", "@3"]);
  assert.deepEqual(reads["feed-my-feed"]?.map((p) => p.sort), ["date_asc"]);

  // --sort reads in another order for this call only; the page's activity orders count each post's log.
  const most = (await world.run(["feed", ...C, "--sort", "most-activity", "--limit", "2", "--json"])).json();
  assert.match(most.view, /Most Activity$/);
  assert.equal(most.posts[0].id, "@32");
  assert.equal(most.posts[0].heading, "Most Activity");
  assert.equal(most.count, "2 of 45 posts");
  const updated = (await world.run(["feed", ...C, "--sort", "updated", "--limit", "1", "--json"])).json();
  assert.equal(updated.posts[0].id, "@35");
  assert.equal(updated.posts[0].changed, "2027-01-12 13:00 UTC", "the order Last Updated goes by this time, not by the post's own");
  // The top bar, the other classes, time and order stand beside the feed: nothing of it only in --help.
  for (const beside of ["Resources: `pz-axi resources", "other classes: `pz-axi account classes`", "--since <date or age>", "--sort <order>", "every file of the class"]) assert.ok(updated.tabs.includes(beside), beside);
  assert.equal((state.config.feed as Record<string, unknown>).sort, "date_asc");

  const back = await world.run(["feed", "sort", "newest", ...C, "--diff"]);
  assert.equal(back.code, 0, back.stdout);
  assert.match(back.stdout, /sort,Date - Oldest,Date - Newest/);
  assert.equal((state.config.feed as Record<string, unknown>).sort, "date_desc");
  const bad = await world.run(["feed", "sort", "random", ...C]);
  assert.equal(bad.code, 2);
});

test("feed options shows the view options; set-option turns one off and on as the page does", async () => {
  const shown = await world.run(["feed", "options", ...C]);
  assert.equal(shown.code, 0, shown.stdout);
  assert.match(shown.stdout, /sort: Date - Newest \(newest\)/);
  assert.match(shown.stdout, /options\[4\]\{option,page,state\}:\n {2}descriptions,Show Descriptions,on\n {2}helper-icons,Show Helper Icons,on\n {2}followup-count,Show Followup Count,off\n {2}tooltips,Show Tooltips,on/);

  const { result: off, sent } = await sending(["feed-pref-set", "feed-pref-unset"], () => world.run(["feed", "set-option", "tooltips", "off", ...C, "--diff"]));
  assert.equal(off.code, 0, off.stdout);
  assert.match(off.stdout, /result: turned Show Tooltips off/);
  assert.match(off.stdout, /tooltips,on,off/);
  assert.deepEqual(sent["feed-pref-set"], [{ stat: "no_tips", val: 1 }]);
  const { result: on, sent: unset } = await sending(["feed-pref-unset"], () => world.run(["feed", "set-option", "tooltips", "on", ...C]));
  assert.equal(on.code, 0, on.stdout);
  assert.deepEqual(unset["feed-pref-unset"], [{ stat: "no_tips" }]);
  assert.equal("no_tips" in state.config, false);

  const desc = await world.run(["feed", "set-option", "descriptions", "off", ...C, "--diff"]);
  assert.match(desc.stdout, /descriptions,on,off/);
  assert.equal(state.config.feed_details, "no");
  await world.run(["feed", "set-option", "descriptions", "on", ...C]);
  const count = await world.run(["feed", "set-option", "followup-count", "on", ...C, "--diff"]);
  assert.match(count.stdout, /followup-count,off,on/);
  assert.equal((state.config.feed as Record<string, unknown>).followup_count, 1);
  await world.run(["feed", "set-option", "followup-count", "off", ...C]);
  const icons = (await world.run(["feed", "set-option", "helper-icons", "off", ...C, "--dry-run", "--json"])).json();
  assert.deepEqual(icons.would_send.body.params, { stat: "feed.icons", val: 0 });

  const wrong = await world.run(["feed", "set-option", "tooltips", "maybe", ...C]);
  assert.equal(wrong.code, 2);
  assert.match(wrong.stdout, /the state is on or off/);
});

test("feed glance shows Class at a Glance: what needs attention, the class's numbers and who is online", async () => {
  const { result: glance, sent } = await sending(["feed-class-stats", "network.filter_feed"], () => world.run(["feed", "glance", ...C, "--fresh"]));
  assert.equal(glance.code, 0, glance.stdout);
  assert.match(glance.stdout, /attention\[3\]\{state,what\}:\n {2}Needs Attention,3 unread posts\n {2}All caught up,No unanswered questions\n {2}Needs Attention,1 unanswered followups\n/);
  assert.match(glance.stdout, /total_posts: 47\ntotal_contributions: 120\nstudents_enrolled: 30\nlicense_status: contribution-supported\ninstructor_engagement: 14 instructor responses\nstudent_participation: 5 student responses\nonline_now: 2 people/);
  assert.doesNotMatch(glance.stdout, /avg_response|notice|folder_summary/);
  assert.match(glance.stdout, /open the unread posts,pz-axi feed --filter unread --class kfeedclass0001\n/);
  // The feed's own answer carries the unread marks and the people online: neither is asked for apart.
  assert.deepEqual([sent["feed-class-stats"]?.length, sent["network.filter_feed"]?.length], [1, 0]);

  state.network.status = "inactive";
  state.online = 0;
  state.stats.responseTime = 5400;
  try {
    const inactive = (await world.run(["feed", "glance", ...C, "--fresh", "--json"])).json();
    assert.equal(inactive.notice, "This class has been made inactive. No posts will be allowed until an instructor reactivates the class.");
    assert.equal(inactive.online_now, "0 people");
  } finally {
    state.network.status = "active";
    state.online = 2;
    state.stats.responseTime = null;
  }
});

test("feed folder-summary shows a folder's summary when the class offers one, and says why not otherwise", async () => {
  const off = await world.run(["feed", "folder-summary", "exam", ...C, "--fresh"]);
  assert.equal(off.code, 1);
  assert.match(off.stdout, /does not offer folder summaries/);
  assert.equal(world.fake.sent("feed-folder-summary").length, 0);

  state.network.summarize = true;
  state.summaries.exam = "deneme summary of the exam folder";
  try {
    const { result: shown, sent } = await sending(["feed-folder-summary"], () => world.run(["feed", "folder-summary", "exam", ...C, "--fresh"]));
    assert.equal(shown.code, 0, shown.stdout);
    assert.match(shown.stdout, /folder: exam\nposts: 8\nsummary: deneme summary of the exam folder\nsummarized: "2026-12-14 08:00 UTC"/);
    assert.deepEqual(sent["feed-folder-summary"], [{ nid: CLASS, folder: "exam" }]);
    const glance = (await world.run(["feed", "glance", ...C, "--json"])).json();
    assert.ok(glance.actions.some((one: { command: string }) => /feed folder-summary <folder>/.test(one.command)));
    const missing = await world.run(["feed", "folder-summary", "nosuchfolder", ...C]);
    assert.equal(missing.code, 1);
    assert.match(missing.stdout, /code: NOT_FOUND/);
  } finally {
    state.network.summarize = false;
    delete state.summaries.exam;
  }
});

test("feed mark-all-read previews what it would send, then marks every post read and the unread filter is empty", async () => {
  const preview = (await world.run(["feed", "mark-all-read", ...C, "--dry-run", "--json"])).json();
  assert.deepEqual(preview.would_send.body, { method: "network.mark_all", params: { nid: CLASS, read: "read" } });
  assert.equal(world.fake.sent("feed-mark-all").length, 0);
  assert.equal(state.posts.filter((p) => p.isNew).length, 3);

  const done = await world.run(["feed", "mark-all-read", ...C, "--diff"]);
  assert.equal(done.code, 0, done.stdout);
  assert.match(done.stdout, /result: marked every post of class kfeedclass0001 read/);
  assert.match(done.stdout, /unread,3 unread posts,0 unread posts/);
  assert.equal(state.posts.filter((p) => p.isNew).length, 0);

  const unread = await world.run(["feed", ...C, "--filter", "unread"]);
  assert.match(unread.stdout, /posts: 0 posts in Unread Posts of class kfeedclass0001/);
  const glance = (await world.run(["feed", "glance", ...C, "--json"])).json();
  assert.deepEqual(glance.attention[0], { state: "All caught up", what: "No unread posts" });
});

// ---------------------------------------------------------------------------------------------- What the blind review found

test("feed list: `as_of` calls the rows fresh, and the saved order of the last day saves the request of the class page", async () => {
  await world.run(["feed", "list", "--filter", "unanswered", ...C, "--fresh"]);
  const { result: again, sent } = await sending(["page-class", "network.filter_feed"], () => world.run(["feed", "list", "--filter", "unanswered", ...C, "--json"]));
  assert.match(again.json().as_of, /^\d{4}-\d\d-\d\d \d\d:\d\d UTC$/);
  assert.deepEqual([sent["page-class"]?.length, sent["network.filter_feed"]?.length], [0, 1]);
});

test("feed --since and --until take dates, times and ages, in the feed, a filter, a folder and a search, with the total of the span", async () => {
  // The dates of the fake's posts: 26 hours apart, @45 on 2026-12-14 09:00 UTC, @39 on 2026-12-07 21:00.
  const { result: week, sent } = await sending(["feed-my-feed"], () => world.run(["feed", ...C, "--since", "2026-12-07", "--until", "2026-12-10", "--limit", "2", "--json"]));
  const json = week.json();
  assert.equal(json.view, `All Posts of class ${CLASS}, since 2026-12-07 00:00 UTC, until 2026-12-10 23:59 UTC, Date - Newest`);
  assert.equal(json.count, "2 of 3 posts");
  assert.deepEqual(json.posts.map((p: { id: string }) => p.id), ["@41", "@40"]);
  assert.match(json.help.join(" "), /feed --since "2026-12-07" --until "2026-12-10" --limit 2 --class kfeedclass0001 --offset 2` for the 1 below/);
  assert.equal(sent["feed-my-feed"]?.length, 1);
  const time = (await world.run(["feed", ...C, "--since", "2026-12-14 12:00+03:00", "--json"])).json();
  assert.deepEqual(time.posts.map((p: { id: string }) => p.id), ["@45"]);

  // An age counts back from now.
  const first = state.posts[0] as Post;
  const kept = first.updated;
  first.updated = new Date(Date.now() - 60 * 60 * 1000).toISOString();
  try {
    const recent = (await world.run(["feed", ...C, "--since", "3h", "--json"])).json();
    assert.deepEqual(recent.posts.map((p: { id: string }) => p.id), ["@45"]);
    assert.equal(recent.count, "1 of 1 post");
    const older = (await world.run(["feed", ...C, "--until", "30m", "--limit", "1", "--json"])).json();
    assert.equal(older.count, "1 of 45 posts");
  } finally {
    first.updated = kept;
  }

  const following = (await world.run(["feed", ...C, "--filter", "following", "--since", "2026-12-10", "--json"])).json();
  assert.deepEqual(following.posts.map((p: { id: string }) => p.id), ["@42", "@41"]);
  const found = (await world.run(["feed", "search", "question", ...C, "--until", "2026-12-01", "--limit", "1", "--json"])).json();
  assert.match(found.results, /^15 results, 11 of them in this span$/);
  assert.equal(found.count, "1 of 11 posts");
  const none = await world.run(["feed", ...C, "--since", "2027-01-01"]);
  assert.match(none.stdout, /0 posts in the feed of class kfeedclass0001, since 2027-01-01 00:00 UTC/);

  for (const [args, said] of [
    [["--since", "yesterday"], /--since takes a date \(2026-12-20\).*not 'yesterday'/],
    [["--since", "2026-02-31"], /'2026-02-31' is not a real date/],
    [["--since", "2026-12-10", "--until", "2026-12-01"], /is after --until/],
  ] as Array<[string[], RegExp]>) {
    const wrong = await world.run(["feed", ...C, ...args]);
    assert.equal(wrong.code, 2, wrong.stdout);
    assert.match(wrong.stdout, said);
  }
});

test("feed --around shows a post with its neighbours and where they stand; a post that is not in the feed is NOT_FOUND", async () => {
  const { result, sent } = await sending(["feed-my-feed"], () => world.run(["feed", ...C, "--around", "@40", "--limit", "5", "--json"]));
  const near = result.json();
  assert.deepEqual(near.posts.map((p: { id: string }) => p.id), ["@42", "@41", "@40", "@39", "@38"]);
  assert.equal(near.showing, "rows 4 to 8 of 45; 3 above, 37 below");
  assert.equal(sent["feed-my-feed"]?.length, 1);
  // At an end of the feed the rows stay as many.
  const last = (await world.run(["feed", ...C, "--around", "kfeedpost00001", "--json"])).json();
  assert.equal(last.posts.length, 11);
  assert.equal(last.posts[10].id, "@1");
  const missing = await world.run(["feed", ...C, "--around", "999"]);
  assert.equal(missing.code, 1);
  assert.match(missing.stdout, /@999 is not in the feed of class kfeedclass0001/);
  assert.match(missing.stdout, /code: NOT_FOUND/);
  const mixed = await world.run(["feed", ...C, "--around", "40", "--filter", "unread"]);
  assert.equal(mixed.code, 2);
});

test("feed of a class with more posts than the site sends at once says so, and pages, spans and neighbours go past the first answer", async () => {
  const kept = state.posts.splice(0);
  const oldest = kept.at(-1) as Post;
  state.posts.push(...kept);
  for (let i = 1; i <= 160; i++) {
    state.posts.push({ ...oldest, id: `kfeedolder${String(i).padStart(4, "0")}`, nr: 1000 + i, subject: `deneme older ${i} <b>x</b> | "q", 漢字 \u202e`, updated: new Date(Date.parse(oldest.updated) - i * 3600 * 1000).toISOString() });
  }
  try {
    const top = (await world.run(["feed", ...C, "--limit", "2", "--json"])).json();
    assert.equal(top.count, "2 of more than 170 posts (the site sends 170 at a time and gives no total)");
    const { result: far, sent } = await sending(["feed-my-feed"], () => world.run(["feed", ...C, "--offset", "200", "--json"]));
    assert.equal(far.json().count, "5 of 205 posts");
    assert.deepEqual(sent["feed-my-feed"]?.map((p) => p.offset), [0, 170]);
    const { result: near, sent: asked } = await sending(["feed-my-feed"], () => world.run(["feed", ...C, "--around", "1150", "--limit", "3", "--json"]));
    assert.deepEqual(near.json().posts.map((p: { id: string }) => p.id), ["@1149", "@1150", "@1151"]);
    assert.equal(asked["feed-my-feed"]?.length, 2);
    // A span that ends inside the first answer needs no second one, and has a total.
    const { result: span, sent: one } = await sending(["feed-my-feed"], () => world.run(["feed", ...C, "--since", "2026-12-12", "--json"]));
    assert.equal(span.json().count, "3 of 3 posts");
    assert.equal(one["feed-my-feed"]?.length, 1);
  } finally {
    state.posts.splice(0, state.posts.length, ...kept);
  }
});

test("feed --filter reading-list shows the Reading List as the page's Filters menu does", async () => {
  const post = state.posts[4] as Post;
  post.extra = { mr: 1 };
  try {
    const { result, sent } = await sending(["network.filter_feed"], () => world.run(["feed", ...C, "--filter", "reading-list", "--json"]));
    assert.match(result.json().view, /^Reading List of class kfeedclass0001/);
    assert.deepEqual(result.json().posts.map((p: { id: string }) => p.id), ["@41"]);
    assert.deepEqual(sent["network.filter_feed"], [{ nid: CLASS, sort: "date_desc", "must-reads": 1 }]);
  } finally {
    delete post.extra;
  }
});

test("feed list: the teammate post counts its open searches, as the page's label does", async () => {
  const answer = structuredClone((fixtureOf("network.get_my_feed-drafts").response as Record<string, any>).body);
  Object.assign(answer.result.feed[0], { subject: "Search for Teammates!", bucket_name: "Pinned" });
  Object.assign(answer.result, { no_open_teammate_search: 1, feed: answer.result.feed.slice(0, 1), more: false });
  world.fake.override("feed-my-feed", { status: 200, body: answer }, 1);
  const feed = (await world.run(["feed", "list", "--sort", "newest", ...C, "--json"])).json();
  assert.match(feed.posts[0].marks, /1 Open Teammate Search$/);
});

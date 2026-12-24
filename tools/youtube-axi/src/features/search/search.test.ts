import assert from "node:assert/strict";
import { test } from "node:test";
import { bench, cells, ids } from "../../../test/e2e/bench.ts";
import { ANN, CEM, CLIP, LIVE, MINT, SAGE, SHIP, SOON, THEIRS } from "../../../test/e2e/youtube.ts";

const it = bench("search");

test("search prints every kind of result as the page has it, and goes on below", async () => {
  const found = await it.ok("all", "mint", "--limit", "20", "--fields", "kind,title,by,channel,length,views,when,watched,note,section,text");
  assert.deepEqual(cells(found.results, "id", "kind", "by", "channel", "length", "views", "note", "section"), [
    [ANN, "channel", "Ann Herb", "@herb_ann", "-", "-", "51.2K subscribers, subscribed, bell: personalized", "-"],
    [MINT, "video", "Ann Herb", "@herb_ann", "12:34", "1.2M", "4K", "-"],
    [SHIP, "video", "Bo Sails", "@bo_sails", "62:05", "88K", "4K", "People also watched"],
    [LIVE, "live", "Bo Sails", "@bo_sails", "-", "412", "-", "People also watched"],
    [THEIRS, "playlist", "Ann Herb", "@herb_ann", "-", "-", "2 videos", "-"],
    [CLIP, "short", "-", "-", "-", "20K", "-", "-"],
    [CEM, "channel", "Çem Quiet", "@çem", "-", "-", "12 subscribers, subscribed, bell: all", "-"],
    [SAGE, "video", "Ann Herb", "@herb_ann", "1:01", "9K", "-", "-"],
    [SOON, "upcoming", "Ann Herb", "@herb_ann", "-", "0", "-", "-"],
  ]);
  assert.equal(found.results[8].when, "starts 2027-03-01 09:30 UTC");
  assert.equal(found.youtube_estimates, "48120 results");
  assert.equal(found.ads_left_out, 1);
  assert.match(found.results[1].text, /How mint grows/);
});

test("each filter of the page goes out as YouTube packs it", async () => {
  // Taken from the addresses that the page itself makes for these choices.
  const PAGE: Array<[string[], string | undefined]> = [
    [[], undefined],
    [["--type", "video"], "EgIQAQ%3D%3D"],
    [["--type", "channel"], "EgIQAg%3D%3D"],
    [["--type", "playlist"], "EgIQAw%3D%3D"],
    [["--when", "week"], "EgIIAw%3D%3D"],
    [["--length", "over-20"], "EgIYAg%3D%3D"],
    [["--features", "hd"], "EgIgAQ%3D%3D"],
    [["--features", "live"], "EgJAAQ%3D%3D"],
    [["--sort", "popularity"], "CAM%3D"],
    [["--type", "video", "--when", "month"], "EgQIBBAB"],
  ];
  for (const [flags, params] of PAGE) {
    await it.ok("all", "mint", "--limit", "1", ...flags);
    assert.equal(it.sent("search").params, params, flags.join(" "));
  }
  assert.match(JSON.stringify(await it.no("VALIDATION_ERROR", "all", "mint", "--when", "ever")), /today, week, month, year/);
});

test("a corrected spelling and an empty answer are said, not hidden", async () => {
  assert.equal((await it.ok("all", "mnit")).spelling, "Showing results for mint");
  const none = await it.ok("all", "nothing at all");
  assert.match(none.results, /^0 results/);
  assert.equal(none.youtube_says, "No results found");
});

test("suggest prints what the search box offers, without the account's cookies", async () => {
  assert.deepEqual(ids(await it.rows("suggest", "mint")), ["minting", "mint & tea"]);
  assert.equal(it.world.fake.sent("suggest").at(-1)?.headers.cookie, undefined);
  assert.match((await it.ok("suggest", "zz")).suggestions, /^0 suggestions/);
});

import assert from "node:assert/strict";
import { test } from "node:test";
import { openWorld } from "./harness.ts";
import { MINE } from "./threads.ts";

/**
 * The answers as they were captured, read by the commands. The groups' tests run against an invented Threads whose answers this
 * project writes itself: a wrong idea of the site's fields would stand in both, and a changed capture would be noticed by nothing.
 * Here no handler answers, only the fixture files, and what the commands print is written down by hand from those files.
 */
const EXPECTED: Array<[command: string, columns: string, rows: unknown[][]]> = [
  // The first one, while the invented own post still answers: the captured post belongs to somebody else.
  [`manage pending ${MINE}`, "id by text replies likes", [["text 14", "@text 11", "text 6", 4, 22]]],
  ["saved folders", "id name posts icon color", [["1000000000000001", "text 2", 3, "text 4", "text 5"], ["1000000000000006", "text 7", 3, "text 4", "text 8"]]],
  ["saved list", "id by text has replies reposts quotes likes you", [["text 20", "@text 5", "text 34", "video", 13, 14, 15, 39, "liked, saved"]]],
  ["people followers @x", "id name followers verified private", [["@text 1", "text 2", 4, "no", "no"], ["@text 5", "text 6", 0, "no", "no"]]],
  ["people posts @x", "id by text replies reposts quotes likes note", [["text 18", "@text 4", "text 16", 12, 13, 14, 50, "part 10 of 8"], ["text 61", "@text 4", "text 59", 55, 56, 57, 83, "part 10 of 8"]]],
  ["feed list", "id by text has replies reposts quotes likes", [["text 26", "@text 12", "text 34", "2 pictures", 0, 18, 0, 53]]],
  ["explore people", "id name followers", [["@text 2", "text 4", 3], ["@text 7", "text 9", 8]]],
  ["feed tabs", "id name kind", [["for-you", "text 1", "timeline"], ["10000000000000006", "text 5", "feed"]]],
  ["feeds mine", "id name community", [["10000000000000002", "text 1", "text 1 (text 3)"]]],
  ["communities find x", "id title members new_posts", [["text 2", "text 2", 4, 3]]],
  ["communities members x", "id name followers", [["@text 3", "text 5", 4], ["@text 7", "text 9", 8]]],
  ["search posts x", "id by text replies reposts quotes likes", [["text 21", "@text 7", "text 19", 16, 17, 0, 28], ["text 42", "@text 33", "text 40", 16, 38, 12, 59]]],
  ["search people x", "id name followers verified you", [["@text 1", "text 3", 4, "yes", "you follow"], ["@text 5", "-", 7, "no", "-"]]],
  ["notifications list", "id who what text post", [["text 9", "text 4", "text 6 (earlier)", "text 5", "text 19"]]],
  ["react likes", "id by text replies reposts quotes likes", [["text 20", "@text 5", "text 34", 13, 14, 15, 39], ["text 53", "@text 44", "text 51", 9, 49, 0, 63]]],
  ["comments list DPoem000001", "id level answers by text replies likes", [["text 14", 1, "post", "@text 10", "text 5", 4, 21], ["text 35", 1, "post", "@text 31", "text 28", 26, 39]]],
  ["drafts list", "id text posts quotes", [["1000000000000001", "text 7", 1, "-"]]],
  ["messages list", "id with last unread muted", [["1000000000000002", "@text 9", "text 14", "no", "no"]]],
  ["messages read 2700000000000001", "id by text note", [["text 9", "@text 5", "text 11", "answers text 13"], ["text 13", "@text 5", "text 14", "-"]]],
  ["manage archived", "id by text replies reposts quotes likes", [["text 17", "@text 4", "text 15", 14, 0, 0, 0]]],
];

test("every group that reads takes the captured answers right, field by field", async () => {
  const world = await openWorld({ log: false });
  await world.signIn();
  try {
    for (const [command, columns, rows] of EXPECTED) {
      const left = command.includes(MINE) ? ["post-one"] : [];
      for (const { id, request, response } of world.fake.fixtures) if (request.path === "/api/graphql" && request.effect === "read" && !left.includes(id)) world.fake.override(id, { body: response.body, unchecked: true }, 50);
      const answer = await world.run([...command.split(" "), "--json"]);
      assert.equal(answer.code, 0, `${command}: ${answer.stdout}`);
      const list = Object.entries(answer.json() as Record<string, any>).find(([key, value]) => key !== "author_goes_on" && Array.isArray(value) && value[0]?.id !== undefined)?.[1] ?? [];
      assert.deepEqual(list.map((row: any) => columns.split(" ").map((column) => row[column])), rows, command);
    }
    // The post itself is no row: it stands in several answers at once.
    const { post } = (await world.run(["post", "view", "DPoem000001", "--json"])).json() as any;
    assert.deepEqual([post.id, post.by, post.text, post.replies, post.reposts, post.likes, post.sent_on, post.views], ["text 18", "@text 4 (text 6)", "text 17", 8, 0, 52, 16, 1]);
  } finally {
    await world.close();
  }
});

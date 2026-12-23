import assert from "node:assert/strict";
import { test } from "node:test";
import { bench, changed, ids } from "../../../test/e2e/bench.ts";
import { FILM, KEPT, POEM, POLL } from "../../../test/e2e/threads.ts";
import type { SavedState } from "./fake.ts";

const it = bench("saved");
const folders = (): Record<string, any> => it.world.stateOf<SavedState>("saved").folders;
const HARBORS = "2100000000000001";

test("the saved posts, those of one folder, and the ones with certain words", async () => {
  assert.deepEqual(ids(await it.rows("list", "--all")), [POLL, KEPT]);
  assert.deepEqual(ids(await it.rows("list", "--folder", "harbors")), [KEPT]);
  assert.deepEqual((await it.rows("folders")).map((row: any) => [row.id, row.name, row.posts, row.color, row.icon]), [[HARBORS, "Harbors", 1, "blue", "book"], ["2100000000000002", "To cook", 0, "green", "food"], ["2100000000000003", "to cook", 0, "gray", "none"]]);
  assert.deepEqual(ids(await it.rows("search", "harbor", "six", "--all")), [KEPT]);
  assert.match(JSON.stringify(await it.ok("search", "zebra", "--all")), /0 posts/);
  // Two folders have the name: the caller chooses, the tool does not.
  assert.match(JSON.stringify(await it.no("VALIDATION_ERROR", "list", "--folder", "to cook")), /2100000000000002.*2100000000000003/);
  assert.match(JSON.stringify((await it.no("NOT_FOUND", "list", "--folder", "none")).help), /Harbors/);
});

test("save, file, move and take out", async () => {
  assert.deepEqual(changed(await it.ok("add", POEM, "--folder", "Harbors")), { saved: "yes", 'in "Harbors"': "yes" });
  assert.deepEqual(folders()[HARBORS].posts, [KEPT, POEM]);
  assert.match((await it.ok("add", POEM, "--folder", "Harbors")).result, /no-op/);
  await it.ok("move", POEM, "--from", "Harbors", "--to", "2100000000000002");
  assert.deepEqual([folders()[HARBORS].posts, folders()["2100000000000002"].posts], [[KEPT], [POEM]]);
  assert.match((await it.no("VALIDATION_ERROR", "move", POEM, "--from", "Harbors", "--to", "2100000000000002")).error, /not in folder "Harbors"/);
  // Out of a folder it stays saved; out of the saved ones it leaves every folder.
  assert.deepEqual(changed(await it.ok("remove", POEM, "--folder", "2100000000000002")), { 'in "To cook"': "no" });
  assert.deepEqual(ids(await it.rows("list", "--all")), [POLL, POEM, KEPT]);
  await it.ok("remove", KEPT);
  assert.deepEqual(folders()[HARBORS].posts, []);
  assert.match((await it.ok("remove", KEPT)).result, /no-op/);
});

test("a folder is made with a first post, renamed and deleted", async () => {
  await it.no("VALIDATION_ERROR", "create-folder", "Seeds");
  const made = await it.ok("create-folder", "Seeds", "--post", FILM, "--color", "green");
  assert.equal(made.outcome, "applied");
  const [id, folder] = Object.entries(folders()).find(([, one]) => one.name === "Seeds") as [string, any];
  assert.deepEqual([folder.color, folder.icon, folder.posts], ["GREEN", "NONE", [FILM]]);
  assert.match((await it.no("VALIDATION_ERROR", "create-folder", "seeds", "--post", FILM)).error, /already/);
  assert.deepEqual(changed(await it.ok("edit-folder", "Seeds", "--name", "Seeds and pots")), { name: "Seeds and pots" });
  assert.equal(folders()[id].color, "GREEN");
  await it.no("VALIDATION_ERROR", "edit-folder", "Seeds and pots");
  await it.ok("delete-folder", "Seeds and pots");
  assert.equal(folders()[id], undefined);
});

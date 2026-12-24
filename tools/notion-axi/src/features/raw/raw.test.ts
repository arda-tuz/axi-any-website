import assert from "node:assert/strict";
import { chmodSync, mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { after, before, test } from "node:test";
import { openWorld, type TestWorld } from "../../../test/e2e/harness.ts";

let world: TestWorld;
const json = async (...args: string[]): Promise<any> => (await world.run(["raw", ...args, "--json"])).json();

before(async () => {
  world = await openWorld();
  await world.signIn();
});
after(async () => {
  assert.deepEqual(world.fake.problems, []);
  await world.close();
});

test("the official API: any method and path, a body from members, from JSON and from stdin", async () => {
  assert.equal((await json("rest", "GET", "users/me")).answer.object, "user");
  // The address as the documentation writes it, and the short one, are the same request.
  assert.equal((await json("rest", "get", "https://api.notion.com/v1/users/me")).answer.object, "user");
  const sent = await json("rest", "PATCH", "pages/x", "-p", "in_trash=false", "-p", "icon.emoji=🌿", "-p", "icon.type=emoji", "--dry-run");
  assert.match(JSON.stringify(sent.would_send), /in_trash.{1,5}false/);
  assert.match(JSON.stringify(sent.would_send), /🌿/);
  assert.ok((await json("rest", "PATCH", "anything/x", "-p", "in_trash=false")).answer.id);
  assert.ok((await json("rest", "DELETE", "anything/x")).answer.id);
  const typed = await world.run(["raw", "rest", "POST", "search", "--body", "-", "--json"], { stdin: '{"query":"deneme","page_size":1}' });
  assert.equal(typed.code, 0, typed.stdout);
  assert.equal((typed.json() as any).answer.object, "list");
  assert.equal((await world.run(["raw", "rest", "GET", "users/me", "-p", "a=1"])).code, 2);
  assert.equal((await world.run(["raw", "rest", "FETCH", "users/me"])).code, 2);
  assert.equal((await world.run(["raw", "rest", "POST", "search", "--body", "[1]"])).code, 2);
});

test("the MCP server: its tools, one schema, a call, a refusal, its guides", async () => {
  const all = await json("tools");
  assert.ok(all.tools.length > 60, `${all.tools.length} tools`);
  assert.ok(all.tools.some((tool: any) => tool.name === "update-page"));
  assert.ok(all.tools.every((tool: any) => tool.what.length <= 93));
  assert.ok((await json("tools", "notion-update-page")).schema.properties);
  assert.match((await json("tools", "nothing")).error, /no tool 'nothing'/);
  assert.ok((await json("mcp", "get-self")).answer);
  const refused = await json("mcp", "no-such-tool");
  assert.equal(refused.code, "NOT_FOUND");
  assert.match(refused.error, /Could not find page/);
  assert.ok((await json("guide")).guides.length > 5);
  assert.ok((await json("guide", "view-dsl-spec")).text);
  assert.equal((await json("guide", "nothing")).code, "NOT_FOUND");
});

test("the page's own API and Notion's own tool", async () => {
  assert.ok((await json("page", "getActiveExportTasks", "-p", "spaceId=x")).answer);
  // A stand-in for `ntn`: what it prints and how it ends come through as they are.
  const bin = join(world.home, "bin");
  mkdirSync(bin, { recursive: true });
  writeFileSync(join(bin, "ntn"), '#!/bin/sh\necho "ran $*"\n[ "$1" = fail ] && exit 3\nexit 0\n');
  chmodSync(join(bin, "ntn"), 0o755);
  const env = { PATH: `${bin}:${process.env.PATH}` };
  assert.match((await world.run(["raw", "ntn", "--", "workers", "list", "--json"], { env })).stdout, /ran workers list --json/);
  const failed = await world.run(["raw", "ntn", "--", "fail"], { env });
  assert.equal(failed.code, 1);
  assert.match(failed.stdout, /exit: 3/);
});

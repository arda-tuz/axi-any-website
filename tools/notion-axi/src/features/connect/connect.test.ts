import assert from "node:assert/strict";
import { chmodSync, existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { after, before, test } from "node:test";
import { connected, openWorld, SESSION, type TestWorld } from "../../../test/e2e/harness.ts";
import type { ConnectDesk } from "./fake.ts";

type Json = Record<string, any>;
const SPACE = "0e0e18de-293e-4f2a-8292-b63833aea3a4";
const OTHER = "0e0ed19b-f5be-4d3e-8627-a36ba6abd546";
let world: TestWorld;
let desk: ConnectDesk;
let tools: string;
/** A stand-in for Notion's own command line tool: what it was asked goes to a file, its token comes from another. */
const NTN = `#!/bin/sh
echo "$*" >> "$HOME/ntn.log"
case "$*" in
  "auth token --plain") [ -s "$HOME/ntn.token" ] && cat "$HOME/ntn.token" || { echo "error: No auth token found" >&2; exit 1; } ;;
  "login --no-browser") echo "Open this URL in your browser to log in:"; echo; echo "  https://app.notion.com/workers/cli-login?verificationCode=ABC-123" ;;
  "login poll") exit 0 ;;
  "logout") rm -f "$HOME/ntn.token" ;;
  *) exit 2 ;;
esac
`;
before(async () => {
  world = await openWorld();
  await world.signIn();
  desk = world.stateOf("connect");
  tools = join(world.work, "tools");
  mkdirSync(tools, { recursive: true });
  writeFileSync(join(tools, "ntn"), NTN);
  chmodSync(join(tools, "ntn"), 0o755);
});
after(async () => {
  await world.close();
  assert.deepEqual(world.fake.unmatched.map((request) => `${request.method} ${request.path}`), []);
  assert.deepEqual(world.fake.problems, []);
});
const run = (args: string[], path = `${tools}:/usr/bin:/bin`) => world.run(["connect", ...args, "--json"], { env: { PATH: path } });
const ok = async (...args: string[]): Promise<Json> => {
  const result = await run(args);
  assert.equal(result.code, 0, `${args.join(" ")}: ${result.stdout}${result.stderr}`);
  return result.json();
};
const no = async (code: string, ...args: string[]): Promise<Json> => {
  const result = await run(args);
  assert.notEqual(result.code, 0, result.stdout);
  assert.equal(result.json().code, code, result.stdout);
  return result.json();
};
const states = (answer: Json): Json => Object.fromEntries(answer.connections.map((row: Json) => [row.way, row.state]));
const token = (text: string): void => writeFileSync(join(world.home, "ntn.token"), text);
const asked = (): string => readFileSync(join(world.home, "ntn.log"), "utf8");
const until = async (what: () => boolean): Promise<void> => {
  for (let i = 0; i < 100 && !what(); i++) await new Promise((resolve) => setTimeout(resolve, 50));
  assert.ok(what());
};

test("the three connections, with workspace and end", async () => {
  const seen = await ok();
  assert.deepEqual(states(seen), { page: "works", rest: "works", mcp: "works" });
  assert.deepEqual(seen.connections.map((row: Json) => [row.workspace, row.as]), [["all of the account", "Sample Reader"], ["Workshop", "Sample Reader"], ["Workshop", "Sample Reader"]]);
  assert.match(seen.connections[1].lasts, /^until 2027-01-01/);
  desk.workspace = { id: OTHER, name: "Elsewhere" };
  assert.equal(states(await ok()).mcp, "works, for another workspace");
  desk.workspace = { id: SPACE, name: "Workshop" };
});

test("a connection that is missing or refused is told apart", async () => {
  assert.match((await ok("off", "mcp")).removed, /stored connection/);
  assert.equal((await ok("off", "mcp")).outcome, "no-op");
  writeFileSync(join(world.state, "rest.json"), JSON.stringify({ token: "revoked" }));
  await run(["off", "rest"]);
  writeFileSync(join(world.state, "rest.json"), JSON.stringify({ token: "revoked" }));
  const seen = await ok();
  assert.deepEqual(states(seen), { page: "works", rest: "refused", mcp: "missing" });
  assert.deepEqual(seen.actions.slice(0, 2).map((row: Json) => row.command), ["notion-axi connect rest", "notion-axi connect mcp"]);
  const start = (await world.run(["--json"], { env: { PATH: `${tools}:/usr/bin:/bin` } })).stdout;
  assert.match(start, /connect mcp/);
  await no("VALIDATION_ERROR", "off", "page");
  connected(world);
});

test("a token from a file is checked before it is stored", async () => {
  const file = join(world.work, "token.txt");
  writeFileSync(file, "wrong-token\n");
  await no("AUTH_REQUIRED", "rest", "--token-file", file);
  assert.ok(!existsSync(join(world.state, `rest-${SPACE}.json`)));
  writeFileSync(file, `${SESSION.rest}\n`);
  assert.equal((await ok("rest", "--token-file", file)).workspace, "Workshop");
  assert.deepEqual(JSON.parse(readFileSync(join(world.state, `rest-${SPACE}.json`), "utf8")), { token: SESSION.rest });
  await no("VALIDATION_ERROR", "rest", "--token-file", join(world.work, "nowhere.txt"));
  await ok("off", "rest");
});

test("the official API is connected through ntn", async () => {
  assert.equal((await ok("rest")).outcome, "no-op");
  await ok("off", "rest");
  const step = await no("NEEDS_BROWSER", "rest");
  assert.deepEqual([step.code_to_compare, step.page], ["ABC-123", "https://app.notion.com/workers/cli-login?verificationCode=ABC-123"]);
  await until(() => asked().includes("login poll"));
  await no("AUTH_REQUIRED", "rest", "--finish");
  token(SESSION.rest);
  assert.equal((await ok("rest", "--finish")).workspace, "Workshop");
  assert.equal(states(await ok()).rest, "works");
  assert.match((await ok("off", "rest")).removed, /ntn/);
  const without = await run(["rest"], "/usr/bin:/bin");
  assert.match(without.stdout, /not installed/);
  assert.match(without.stdout, /ntn\.dev/);
  connected(world);
});

test("the MCP server is connected through the browser", async () => {
  assert.equal((await ok("mcp")).outcome, "no-op");
  const start = async (): Promise<{ back: string; state: string }> => {
    const step = await no("NEEDS_BROWSER", "mcp", "--again");
    const page = new URL(step.page);
    assert.deepEqual([page.pathname, page.searchParams.get("client_id"), page.searchParams.get("code_challenge_method")], ["/authorize", "example-client", "S256"]);
    return { back: page.searchParams.get("redirect_uri") as string, state: page.searchParams.get("state") as string };
  };
  const first = await start();
  assert.equal((await fetch(`${first.back}?state=other&code=good-code`)).status, 400);
  assert.match(await (await fetch(`${first.back}?state=${first.state}&code=bad-code`)).text(), /did not give the connection/);
  assert.ok(!existsSync(join(world.state, `mcp-${SPACE}.json`)));
  const second = await start();
  desk.access = SESSION.mcp;
  assert.match(await (await fetch(`${second.back}?state=${second.state}&code=good-code`)).text(), /connected to Workshop/);
  const grant = JSON.parse(readFileSync(join(world.state, `mcp-${SPACE}.json`), "utf8"));
  assert.deepEqual([grant.client_id, grant.access_token, grant.refresh_token], ["example-client", SESSION.mcp, "example-refresh"]);
  const third = await start();
  assert.match(await (await fetch(`${third.back}?state=${third.state}&error=access_denied`)).text(), /no access/);
  assert.equal(states(await ok()).mcp, "works");
});

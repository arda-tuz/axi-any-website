import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { openProjectWorld, type ProjectWorld } from "axi-site-kit/testing";
import { site } from "../../src/site.ts";

/**
 * The test world: a fake of Notion's three ways in (the page, the official API, the MCP server) made of the fixtures, a temp state
 * folder, a temp HOME, and `run`, which starts the CLI as a subprocess. Tests assert on stdout and the exit code, because that is
 * all an agent ever sees. What a feature needs (state, paging, a write that the next read shows) is in its group's `fake.ts`.
 */
export const ROOT = join(import.meta.dirname, "..", "..");
export const MAIN = "https://app.notion.com";
export const API = "https://api.notion.com";
export const MCP = "https://mcp.notion.com";
export const FILES = "https://file.notion.com";
export const STORE = "https://prod-files-secure.s3.us-west-2.amazonaws.com";
export const STORAGE = "https://amazonaws.com";
export const PACKS = "https://s3.us-west-2.amazonaws.com";
/** The session of the test account, with a token for each way in. These values exist only inside the tests. */
export const SESSION = { cookie: "test-session-7f3a", rest: "test-rest-51d0", mcp: "test-mcp-88ce" };

export function sessionCookies(): Record<string, string> {
  return Object.fromEntries(site.session.requiredCookies.map((name) => [name, SESSION.cookie]));
}

export type TestWorld = ProjectWorld;

/** Give the test account its two official connections, as `connect` would store them. */
export function connected(world: TestWorld): void {
  mkdirSync(world.state, { recursive: true });
  writeFileSync(join(world.state, "rest.json"), JSON.stringify({ token: SESSION.rest }));
  writeFileSync(join(world.state, "mcp.json"), JSON.stringify({ client_id: "test-client", access_token: SESSION.mcp, refresh_token: "test-refresh", expires_at: Date.now() + 86_400_000 }));
}

/** One world per test file. `signIn()` stores the test account's session the way a user does: `auth import`, read from stdin. */
export async function openWorld(options: { log?: boolean } = {}): Promise<TestWorld> {
  const world = await openProjectWorld({
    root: ROOT,
    bin: "notion-axi",
    origins: { main: MAIN, api: API, mcp: MCP, uploads: API, files: FILES, store: STORE, packs: PACKS, storage: STORAGE },
    session: sessionCookies,
    ...(options.log === false ? { log: false } : {}),
    setup: (fake) => {
      // Signed in means: the cookie on the page, the token of its own on each of the two others.
      const token = { [API]: SESSION.rest, [MCP]: SESSION.mcp } as Record<string, string>;
      // Making a connection is what gives the token, so its two requests come without one; an upload address carries its own signature.
      const connecting = (request: { origin: string; path: string }): boolean => request.origin === MCP && ["/register", "/token"].includes(request.path);
      fake.requireSession((request) => (connecting(request) || request.origin === STORAGE ? true : [MAIN, FILES].includes(request.origin) ? request.cookies.token_v2 === SESSION.cookie : request.headers.authorization === `Bearer ${token[request.origin]}`));
    },
  });
  connected(world);
  return world;
}

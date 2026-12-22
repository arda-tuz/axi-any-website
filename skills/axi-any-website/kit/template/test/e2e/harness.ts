import { join } from "node:path";
import { openProjectWorld, type ProjectWorld } from "axi-site-kit/testing";
import { site } from "../../src/site.ts";

/**
 * The test world of this project: a fake of the site made of the recon fixtures (the site's own
 * in `fixtures/`, and each feature group's), a temp state folder, a temp HOME, and `run`, which
 * starts the CLI as a subprocess. Tests assert on stdout and the exit code, because that is all
 * an agent ever sees.
 *
 * This file holds what is true of the site as a whole: its origins, the test account's session
 * and the rule that says who is signed in. What a feature needs (state, paging, a write that the
 * next read shows) is in that group's `fake.ts`.
 *
 * `npm test` runs every test file against the BUILT CLI (`dist/`). `npm run test:group -- <group>`
 * runs one group's tests against the source, with that group's fixtures and fake alone and a log
 * of its own, so several groups can be built and tested at the same time.
 *
 * SCAFFOLD EXAMPLE: an invented bookshop. Replace the origins and the session with the real site's.
 */
export const ROOT = join(import.meta.dirname, "..", "..");
export const MAIN = "__ORIGIN__";
export const FILES = "https://static.bookshop.example";
/** The session of the test account. These values exist only inside the tests. */
export const SESSION = { sid: "test-session-7f3a", csrf: "test-csrf-91bc" };

/**
 * The cookies of the test account, by name. The NAMES are not written here: they are read from
 * `session` in src/site.ts (every required cookie, and every cookie a token is made from), so
 * changing the session there does not turn these tests red. What a test session cannot follow
 * by itself is a token that is no longer made from a cookie: then the handlers that ask for the
 * token (search the groups' fake.ts for SESSION.csrf) are the place to edit.
 */
export function sessionCookies(): Record<string, string> {
  const cookies: Record<string, string> = {};
  for (const name of site.session.requiredCookies) cookies[name] = SESSION.sid;
  for (const token of Object.values(site.session.tokens ?? {})) if (token.refresh.from === "cookie") cookies[token.refresh.cookie] = SESSION.csrf;
  return cookies;
}

export type TestWorld = ProjectWorld;

/** One world per test file. `signIn()` stores the test account's session the way a user does: `auth import`, read from stdin. */
export function openWorld(options: { log?: boolean } = {}): Promise<TestWorld> {
  return openProjectWorld({
    root: ROOT,
    bin: "__BIN__",
    origins: { main: MAIN, files: FILES },
    session: sessionCookies,
    ...(options.log === false ? { log: false } : {}),
    setup: (fake) => {
      // Signed in means: the request carries the test account's session cookie. The script bundle is public.
      const cookies = sessionCookies();
      fake.requireSession((request) => site.session.requiredCookies.every((name) => request.cookies[name] === cookies[name]), { except: ["asset-app"] });
    },
  });
}

import { join } from "node:path";
import { openProjectWorld, type ProjectWorld } from "axi-site-kit/testing";
import { site } from "../../src/site.ts";
import { answered, installShared, signedRight } from "./youtube.ts";

/**
 * The test world of this project: a fake of YouTube made of the fixtures (the site's own in `fixtures/`, and each feature
 * group's), a temp state folder, a temp HOME, and `run`, which starts the CLI as a subprocess. Tests assert on stdout and
 * the exit code, because that is all an agent ever sees.
 *
 * This file holds what is true of the site as a whole: its origins and the test account's session. The invented channels,
 * videos and comments are in `youtube.ts`; what a feature does with them is in its `fake.ts`.
 *
 * `npm test` runs every test file against the BUILT CLI (`dist/`). `npm run test:group -- <group>` runs one group's tests
 * against the source, with that group's fixtures and fake alone and a log of its own.
 */
export const ROOT = join(import.meta.dirname, "..", "..");
/** Every host of `src/site.ts`: a test that could reach a real server would do so the day a command changes. */
const ORIGINS = { main: site.origin, ...Object.fromEntries(Object.entries(site.hosts ?? {}).map(([name, { origin }]) => [name, origin])) };
/** The session of the test account. These values exist only inside the tests. */
export const SESSION = { sid: "test-session-7f3a", sapisid: "test-sapisid-91bc" };
export const sessionCookies = (): Record<string, string> => Object.fromEntries(site.session.requiredCookies.map((name) => [name, name === "SAPISID" ? SESSION.sapisid : SESSION.sid]));

export type TestWorld = ProjectWorld;
/** What is public: no cookie goes there. */
export const PUBLIC = ["suggest", "frames"];
/** A visitor without a session gets status 200 and an answer that says so. */
export const SIGNED_OUT = { status: 200, headers: { "content-type": "application/json; charset=UTF-8" }, body: answered({}, false), unchecked: true };

/** One world per test file. `signIn()` stores the test account's session the way a user does: `auth import`, read from stdin. */
export function openWorld(options: { log?: boolean } = {}): Promise<TestWorld> {
  return openProjectWorld({
    root: ROOT,
    bin: site.bin,
    origins: ORIGINS,
    session: sessionCookies,
    ...(options.log === false ? { log: false } : {}),
    setup: (fake) => {
      installShared(fake);
      const cookies = Object.entries(sessionCookies());
      const there = new Set(fake.fixtures.map(({ id }) => id));
      fake.requireSession((request) => cookies.every(([name, value]) => request.cookies[name] === value) && signedRight(request, SESSION.sapisid), { except: PUBLIC.filter((id) => there.has(id)), response: SIGNED_OUT });
    },
  });
}

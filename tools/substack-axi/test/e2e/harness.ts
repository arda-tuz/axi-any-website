import { readFileSync } from "node:fs";
import { join } from "node:path";
import { openProjectWorld, type ProjectWorld } from "axi-site-kit/testing";
import { site } from "../../src/site.ts";
import { installShared } from "./substack.ts";

/**
 * The test world of this project: a fake of Substack made of the fixtures (the site's own in `fixtures/`, and each feature
 * group's), a temp state folder, a temp HOME, and `run`, which starts the CLI as a subprocess. Tests assert on stdout and
 * the exit code, because that is all an agent ever sees.
 *
 * This file holds what is true of the site as a whole: its origins, the test account's session and who is signed in. The
 * invented people, publications, posts and notes are in `substack.ts`; what a feature does with them is in its `fake.ts`.
 *
 * `npm test` runs every test file against the BUILT CLI (`dist/`). `npm run test:group -- <group>` runs one group's tests
 * against the source, with that group's fixtures and fake alone and a log of its own.
 */
export const ROOT = join(import.meta.dirname, "..", "..");
/** Every host of `src/site.ts`: a test that could reach a real server would do so the day a command changes. */
const ORIGINS = { main: site.origin, ...Object.fromEntries(Object.entries(site.hosts ?? {}).map(([name, { origin }]) => [name, origin])) };
/** The session of the test account. This value exists only inside the tests. */
export const SESSION = { sid: "test-session-7f3a" };

/** The endpoints of the recorded surface, as the program of the page names them; a test puts into `gone` what a new version drops. */
const known = Object.keys(JSON.parse(readFileSync(join(ROOT, "contract", "baseline.json"), "utf8")).surface?.endpoints ?? {});
export const gone = new Set<string>();

/** The cookies of the test account; their names are read from `session` in src/site.ts. */
export const sessionCookies = (): Record<string, string> => Object.fromEntries(site.session.requiredCookies.map((name) => [name, SESSION.sid]));

export type TestWorld = ProjectWorld;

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
      // The program of the page: its start page names a file, that file the parts, and a part the endpoints that the
      // recorded surface knows. `gone` is what a new version of the site no longer names.
      fake.handle("page-home", () => ({ body: '<!DOCTYPE html><script src="https://substackcdn.com/bundle/static/js/main.1a2b.js"></script>' }));
      fake.handle("asset-main", () => ({ body: 'r.u=e=>"static/js/async/"+({7:"feed"}[e]||e)+"."+{7:"9f8e",12:"77aa"}[e]+".js"' }));
      fake.handle("asset-part", ({ path }) => ({ body: path.includes("feed") ? known.filter((one) => !gone.has(one)).map((one) => `f(\`${one.replaceAll("{}", "${e.id}")}\`)`).join(",") : "f()" }));
      // Signed in means: the request carries the test account's cookie. The start page and the program files are public.
      fake.requireSession((request) => Object.entries(sessionCookies()).every(([name, value]) => request.cookies[name] === value), { except: ["page-home", "asset-main", "asset-part"], response: { status: 401, body: { errors: [{ msg: "Please sign in" }] } } });
    },
  });
}

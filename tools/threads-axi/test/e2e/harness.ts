import { readFileSync } from "node:fs";
import { join } from "node:path";
import { openProjectWorld, type ProjectWorld } from "axi-site-kit/testing";
import { switchName } from "../../src/client-code.ts";
import { site } from "../../src/site.ts";
import { installShared, startPage, worldOf } from "./threads.ts";

/**
 * The test world of this project: a fake of Threads made of the fixtures (the site's own in `fixtures/`, and each feature
 * group's), a temp state folder, a temp HOME, and `run`, which starts the CLI as a subprocess. Tests assert on stdout and
 * the exit code, because that is all an agent ever sees.
 *
 * This file holds what is true of the site as a whole: its origins, the test account's session and who is signed in. The
 * invented people and posts are in `threads.ts`; what a feature does with them is in its `fake.ts`.
 *
 * `npm test` runs every test file against the BUILT CLI (`dist/`). `npm run test:group -- <group>` runs one group's tests
 * against the source, with that group's fixtures and fake alone and a log of its own.
 */
export const ROOT = join(import.meta.dirname, "..", "..");
/** Every host of `src/site.ts`: a test that could reach a real server would do so the day a command changes. */
const ORIGINS = { main: site.origin, ...Object.fromEntries(Object.entries(site.hosts ?? {}).map(([name, { origin }]) => [name, origin])) };
/** The session of the test account. These values exist only inside the tests. */
export const SESSION = { sid: "test-session-7f3a", csrf: "test-csrf-91bc" };

/** The operations of the recorded surface, `<id>/<name>` with their switches; a test puts into `gone` what a new version drops. */
const known: Record<string, string[]> = JSON.parse(readFileSync(join(ROOT, "contract", "baseline.json"), "utf8")).surface?.endpoints ?? {};
export const gone = new Set<string>();

export const sessionCookies = (): Record<string, string> => Object.fromEntries(site.session.requiredCookies.map((name) => [name, name === "csrftoken" ? SESSION.csrf : SESSION.sid]));

/** The program of the page: more than a hundred small files, each with some of the operations as Threads' own code writes them. */
const COUNT = 104;
const fileOf = (n: number): string => (n % 2 ? `v4/yA/r/f${n}.js` : `v4i7/yB/l/en_US/f${n}.js`);
const programOf = (n: number): string =>
  Object.entries(known)
    .filter(([key], i) => i % COUNT === n && !gone.has(key))
    .map(([key, switches]) => {
      const [id, name] = key.split("/") as [string, string];
      return `__d("${name}_threadsRelayOperation",[],(function(t,n,r,o,a,i){a.exports="${id}"}),null);params:{id:n("${name}_threadsRelayOperation"),metadata:{},name:"${name}",operationKind:"${/Mutation$/.test(name) ? "mutation" : "query"}",text:null,providedVariables:{${switches.map((one) => `${switchName(one)}:n("x")`).join(",")}}}`;
    })
    .join(";");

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
      const world = worldOf(fake);
      installShared(fake);
      const files = Array.from({ length: COUNT }, (_, n) => `<script src="https://static.cdninstagram.com/rsrc.php/${fileOf(n)}?_nc_x=1"></script>`).join("");
      fake.handle(["page-home", "page-1", "page-2", "page-3", "page-profile", "page-profile-tab"], () => ({ body: startPage(world).replace("</html>", `${files}</html>`) }));
      fake.handle(["asset-4", "asset-5"], ({ path }) => ({ body: programOf(Number(/f(\d+)\.js$/.exec(path)?.[1])) }));
      // Signed in means: the request carries the test account's cookies. Without them Threads answers everything with its
      // start page, status 200. The files are public.
      const cookies = Object.entries(sessionCookies());
      fake.requireSession((request) => cookies.every(([name, value]) => request.cookies[name] === value), { except: ["asset-4", "asset-5", "file-picture", "file-video"], response: { status: 200, headers: { "content-type": 'text/html; charset="utf-8"' }, body: startPage(world, false) } });
    },
  });
}

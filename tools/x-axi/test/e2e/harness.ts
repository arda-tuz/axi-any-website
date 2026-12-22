import { join } from "node:path";
import { openProjectWorld, type ProjectWorld } from "axi-site-kit/testing";
import { switchName } from "../../src/client-code.ts";
import { CHAT_OPERATIONS, OPERATIONS } from "../../src/operation-table.ts";
import { site } from "../../src/site.ts";
import { LONG_TEXTS, opened, variablesOf } from "./timeline.ts";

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
 */
export const ROOT = join(import.meta.dirname, "..", "..");
/** Every host of `src/site.ts`: a test that could reach a real server would do so the day a command changes. */
const ORIGINS = { main: site.origin, ...Object.fromEntries(Object.entries(site.hosts ?? {}).map(([name, { origin }]) => [name, origin])) };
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
    bin: "x-axi",
    origins: ORIGINS,
    session: sessionCookies,
    ...(options.log === false ? { log: false } : {}),
    setup: (fake) => {
      // The client code names every operation the way X's bundles do, so `discover` finds what each group declares.
      const code = Object.entries(OPERATIONS).map(([name, { id, kind, switches }]) => `params:{id:\`${id}\`,metadata:{},name:\`${name}\`,operationKind:\`${kind}\`,text:null,providedVariables:{${switches.map((short) => `${switchName(short)}:x`).join(",")}}}`).join(";");
      fake.handle("asset-chunk", () => ({ body: code }));
      const chat = Object.entries(CHAT_OPERATIONS).map(([name, { id, kind }]) => `this.a=\`${id}\`,this.b=\`${name}\`}zl5(){return\`${kind} ${name}\``).join(";");
      fake.handle("chat-chunk", () => ({ body: chat }));
      // The long texts that X leaves out inside other posts: each group's fake adds its own to `LONG_TEXTS`.
      const noted = (id: string): unknown => ({ __typename: "Tweet", rest_id: id, details: { full_text: "", created_at_ms: 1 }, ...(LONG_TEXTS.has(id) ? { note_tweet: { note_tweet_results: { result: { text: LONG_TEXTS.get(id)?.text } } } } : {}) });
      fake.handle("posts-whole", (request) => ({ unchecked: true, body: { data: { tweet_results_by_rest_ids: (variablesOf(request).restIds as string[]).map((id) => ({ rest_id: id, result: noted(id) })) } } }));
      fake.handle("posts-one", (request) => {
        const { restId } = variablesOf(request);
        return LONG_TEXTS.has(restId) ? { unchecked: true, body: { data: { tweet_result_by_rest_id: { result: opened(noted(restId) as Record<string, unknown>) } } } } : undefined;
      });
      // Signed in means: the request carries the test account's session cookies. The script bundle is public.
      fake.requireSession((request) => Object.entries(sessionCookies()).every(([name, value]) => request.cookies[name] === value), { except: ["asset-entry", "asset-chunk", "chat-manifest", "chat-chunk", "page-home"] });
    },
  });
}

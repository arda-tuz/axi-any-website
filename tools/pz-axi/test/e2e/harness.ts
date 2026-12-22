import { existsSync, readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { openProjectWorld, type Fake, type FakeRequest, type ProjectWorld } from "axi-site-kit/testing";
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
 * Piazza: the session is the `piazza_session` cookie, and every JSON-RPC call also carries the
 * `csrf-token` header that the CLI reads from a signed-in page. A call without either is answered
 * like the real site does: HTTP 200 with `error: "Request not valid"`; a page without the cookie
 * redirects to `/`.
 */
export const ROOT = join(import.meta.dirname, "..", "..");
export const MAIN = "https://piazza.com";
export const FILES = "https://cdn-uploads.piazza.com";
/** The session of the test account. These values exist only inside the tests. */
export const SESSION = { sid: "test-session-7f3a", csrf: "0123456789abcdef0123456789abcdef0123456789abcdef" };

/** What Piazza answers a call that lacks a valid session or csrf token (HTTP 200). */
export const NOT_VALID_ANSWER = { result: null, error_codes: [], error: "Request not valid", aid: "fake0000000001" };

/** A Piazza error answer as the site sends it: HTTP 200, `result: null`, the sentence in `error`. */
export const rpcError = (error: string) => ({ status: 200, body: { result: null, error_codes: [], error, aid: "fake0000000002" }, unchecked: true });

/** The request carries the test account's session, as the site's pages want it. */
export const signedIn = (request: { cookies: Record<string, string | undefined> }): boolean => site.session.requiredCookies.every((name) => request.cookies[name] === SESSION.sid);

/** A fixture by its id, from the site's folder or a group's: a fake builds its pages from the captured structure. */
export function fixtureOf(id: string): { response: { body: unknown } } {
  const groups = join(ROOT, "src", "features");
  const file = [join(ROOT, "fixtures"), ...readdirSync(groups).map((group) => join(groups, group, "fixtures"))].map((dir) => join(dir, `${id}.json`)).find((path) => existsSync(path));
  if (!file) throw new Error(`no fixture ${id}`);
  return JSON.parse(readFileSync(file, "utf8")) as { response: { body: unknown } };
}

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
    bin: "pz-axi",
    origins: { main: MAIN, files: FILES, syllabus: "https://piazza-syllabus.s3.amazonaws.com" },
    session: sessionCookies,
    ...(options.log === false ? { log: false } : {}),
    setup: (fake) => {
      // A call is accepted with the session cookie and the csrf header; pages and bundles are handled below.
      const pages = ["page-class", "page-account", "asset-pack"];
      fake.requireSession((request) => signedIn(request) && request.headers["csrf-token"] === SESSION.csrf, {
        except: pages,
        response: { status: 200, body: NOT_VALID_ANSWER, unchecked: true },
      });
      // A signed-out visitor of a page is sent to the start page. The script bundle is public.
      fake.handle(["page-class", "page-account"], (request) => (signedIn(request) ? undefined : { status: 302, headers: { location: "/" }, body: "" }));
    },
  });
}

/**
 * A text as the site keeps it (seen live, 2026-12-22): outside a Markdown block, `<` before a letter
 * starts a tag whatever stands there; a tag the site does not know goes, and so does what is no
 * attribute in one it knows. `if a<b and c>d` is kept as `if a<b>d`, `List<String>` as `List`.
 */
export const siteKeeps = (text: unknown): string =>
  String(text)
    .split(/(<md>[\s\S]*?<\/md>)/)
    .map((part) =>
      part.startsWith("<md>")
        ? part
        : part.replace(/<(\/?)([a-zA-Z][^\s/>]*)([^>]*)>/g, (_tag, slash: string, name: string, rest: string) =>
            /^(?:a|b|br|code|div|em|h[1-6]|i|img|li|ol|p|pre|span|strong|table|tbody|td|th|thead|tr|u|ul)$/i.test(name) ? `<${slash}${name}${(rest.match(/\s[\w-]+="[^"]*"/g) ?? []).join("")}>` : "",
          ),
    )
    .join("");
/** A summary as the site keeps it: the first 100 characters of what is sent. */
export const siteTitle = (text: unknown): string => siteKeeps(String(text).slice(0, 100));

/** The folders the site files a post under when it gets these: a subfolder's parents come with it, each before its child. */
export const siteFiles = (folders: unknown): string[] => [
  ...new Set(((folders as string[] | undefined) ?? []).flatMap((name) => name.split("\u2215").map((_, index, parts) => parts.slice(0, index + 1).join("\u2215")))),
];

type Dict = Record<string, unknown>;
const paramsOf = (request: FakeRequest): Dict => ((request.body as Dict | undefined)?.params ?? {}) as Dict;

/**
 * The feed as the tool reads it to name a post by its number (src/names.ts): the captured answer with
 * these posts in it, by class id, each with its read state (`mark`). A class that is not the caller's
 * (`undefined`) is left to the next handler.
 */
export function feedOf(fake: Fake, postsOf: (nid: string) => Dict[] | undefined, drafts: (nid: string) => Dict = () => ({}), mark: (nid: string, post: Dict) => "unread" | "updated" | undefined = () => undefined): void {
  const answer = (fixtureOf("network.get_my_feed-drafts").response.body as Dict).result as Dict;
  const row = (answer.feed as Dict[])[0] as Dict;
  fake.handle("network.get_my_feed-drafts", (request) => {
    const p = paramsOf(request);
    const posts = postsOf(String(p.nid));
    if (!posts) return undefined;
    const feed = posts
      .filter((post) => post.status !== "deleted" && !post.duplicate_of && !post.archived)
      .map((post) => ({
        ...row,
        bucket_name: "Last week",
        feed_groups: (post.config as Dict | undefined)?.feed_groups ?? "",
        tags: post.tags ?? [],
        updated: post.created ?? row.updated,
        // When it last changed: a test that changes a post moves its `t`.
        ...(post.t ? { m: post.t } : {}),
        is_new: mark(String(p.nid), post) === "unread",
        main_version: 2,
        version: mark(String(p.nid), post) ? 1 : 2,
        id: post.id, nr: post.nr, nid: p.nid, type: post.type, folders: post.folders ?? [], subject: post.subject ?? ((post.history as Dict[] | undefined)?.[0] ?? {}).subject,
      }));
    const offset = Number(p.offset ?? 0);
    const limit = Number(p.limit ?? 170);
    return { body: { result: { ...answer, sort: String(p.sort ?? "date_desc"), feed: feed.slice(offset, offset + limit), more: offset + limit < feed.length, drafts: drafts(String(p.nid)) }, error: null, aid: "fakeaid0000009" } };
  });
}

/** The class page of these classes (id to course number), for a group whose commands read nothing else of it; `inactive` says which of them the site closed. */
export function classPages(fake: Fake, classes: Record<string, string>, inactive: (nid: string) => boolean = () => false): void {
  fake.handle("page-class", (request, fixture) => {
    const nid = request.path.replace("/class/", "");
    if (!classes[nid] || !signedIn(request)) return undefined;
    const user = { id: "ktest0000000001", name: "Sample Student", email: "student@example.com", config: {}, can_admin: {}, networks: Object.entries(classes).map(([id, course_number]) => ({ id, course_number, status: inactive(id) ? "inactive" : "active", folders: ["hw1"], licensing: {}, config: {} })) };
    return { body: String(fixture.response.body).replace("</head>", `<script>USER = ${JSON.stringify(user)};</script>\n</head>`) };
  });
}

import { readSpot } from "axi-site-kit";
import type { Fake, FakeRequest, FakeResponse } from "axi-site-kit/testing";
import { feedOf, FILES, fixtureOf, rpcError, SESSION, signedIn } from "./harness.ts";
import { ACTIVE, freshState, INACTIVE, STUDENT, type PostReadState } from "../../src/features/post-read/fake.ts";

/**
 * A whole class for the commands that take one as a whole (`files`, `sync`): the invented posts of
 * the post-read group with their files and read state (`content.get` marks read, as on the site),
 * and a course page with a Resources tab, a link and a syllabus. Every value is invented.
 */

type Dict = Record<string, unknown>;
export { ACTIVE, INACTIVE, STUDENT };

export interface ClassState extends PostReadState {
  /** Bytes of the Resources files by resource id. */
  resources: Record<string, string>;
  /** Every `content.mark_unread` the site took, by post id. */
  remarked: string[];
}

const dict = (value: unknown): Dict => (value && typeof value === "object" && !Array.isArray(value) ? (value as Dict) : {});
const spot = (fixture: string, variable: string): unknown => readSpot(String(dict(fixtureOf(fixture).response).body), { variable });
const html = (status: number, body: string): FakeResponse => ({ status, headers: { "content-type": "text/html; charset=utf-8" }, body });
const toSignIn: FakeResponse = { status: 302, headers: { location: "/" }, body: "" };
const ok = (result: unknown) => ({ body: { result, error: null, aid: "fakeaid0000001" } });
const params = (request: FakeRequest): Dict => dict(dict(request.body).params);

export default function install(fake: Fake): ClassState {
  const state: ClassState = {
    ...freshState(),
    resources: { kfakeclsr001: "bytes of lecture 1\n", kfakeclsr002: "bytes of homework 1\n" },
    remarked: [],
  };
  const cls = (nid: unknown) => state.classes[String(nid)];
  const byId = (cid: unknown) => Object.values(state.classes).flatMap((one) => one.posts.map((item) => ({ cls: one, item }))).find(({ item }) => item.id === cid);
  // One archived post: the feed leaves it out, the Posts I Archived filter has it.
  const shelf = structuredClone(cls(ACTIVE)?.posts.find((one) => one.nr === 14)) as Dict;
  Object.assign(shelf, { id: "kfakepost00017", nr: 17, archived: true });
  cls(ACTIVE)?.posts.push(shelf);
  const markOf = (nid: string, post: Dict) => (cls(nid)?.unread.has(String(post.id)) ? "unread" : cls(nid)?.updated.has(String(post.id)) ? "updated" : undefined);

  // ---- posts
  feedOf(fake, (nid) => cls(nid)?.posts, () => ({}), markOf);
  const row = dict((dict(dict(fixtureOf("network.filter_feed").response.body).result).feed as Dict[])[0]);
  fake.handle("network.filter_feed", (request) => {
    const { nid, hidden, unread } = params(request);
    if (hidden !== 1 || unread) return undefined;
    const feed = (cls(nid)?.posts ?? []).filter((post) => post.archived).map((post) => ({ ...row, id: post.id, nr: post.nr, nid, type: post.type, subject: dict((post.history as Dict[])[0]).subject, folders: post.folders, tags: post.tags, is_new: false, main_version: 1, version: 1, m: post.t }));
    return ok({ ...dict(dict(fixtureOf("network.filter_feed").response.body).result), feed, more: false });
  });
  fake.handle("content.get", (request) => {
    const { cid, nid } = params(request);
    const item = cls(nid)?.posts.find((one) => one.id === cid || String(one.nr) === String(cid));
    if (!item) return rpcError("The post you are looking for cannot be found");
    state.opened.push(String(item.id));
    cls(nid)?.unread.delete(String(item.id));
    cls(nid)?.updated.delete(String(item.id));
    const { archived: _, ...post } = item;
    return ok(post);
  });
  fake.handle("content.mark_unread", (request) => {
    const found = byId(params(request).cid);
    if (!found) return rpcError("The post you are looking for cannot be found");
    if (!found.cls.active) return rpcError("Class is no longer active");
    state.remarked.push(String(found.item.id));
    found.cls.unread.add(String(found.item.id));
    found.cls.updated.delete(String(found.item.id));
    return ok("OK");
  });
  fake.handle("post-logic-api-network.get_users-8e4b77", (request) => {
    const ids = params(request).ids as string[];
    const people: Record<string, [string, string]> = { [STUDENT]: ["Sample Student", "student"], ktest0000000002: ["Other Student", "student"], ktest0000000009: ["Sample Instructor", "professor"] };
    return ok(ids.map((id) => ({ role: people[id]?.[1] ?? "student", name: people[id]?.[0] ?? "Somebody", endorser: {}, admin: people[id]?.[1] === "professor", photo: null, id, photo_url: null, us: false, facebook_id: null })));
  });

  // ---- the files
  fake.allowAnonymous(["post-read.redirect-s3", "post-read.file-bytes", "page-account", "course-page", "resources.file", "resources.file-head", "resources.syllabus", "resources.syllabus-file"]);
  fake.select("post-read.redirect-s3", Number.MAX_SAFE_INTEGER);
  fake.select("resources.syllabus", Number.MAX_SAFE_INTEGER);
  fake.handle("post-read.redirect-s3", (request) => {
    const prefix = String(request.query.prefix);
    if (state.files[prefix] === undefined) return { ...html(404, "<!DOCTYPE html><html><body>Not Found</body></html>"), unchecked: true };
    return { status: 302, headers: { location: `${FILES}/${prefix}` }, body: "" };
  });
  fake.handle("post-read.file-bytes", (request) => {
    const bytes = state.files[decodeURIComponent(request.path.slice(1))];
    if (bytes === undefined) return { status: 403, body: "", unchecked: true };
    return { status: 200, headers: { "content-type": "application/octet-stream", etag: '"fake"', "accept-ranges": "bytes" }, body: bytes };
  });

  // ---- the course page
  const user = dict(spot("course-page", "USER"));
  const net = dict((user.networks as Dict[])[0]);
  const networks = Object.values(state.classes).map((one, i) => ({
    ...net, id: one.nid, course_number: `SAMPLE 10${i + 1}`, name: `Sample | class ${i + 1}`, my_name: `SAMPLE 10${i + 1}: Sample | class ${i + 1}`, term: "Fall 2026", term_key: "fall2026", short_number: `sample10${i + 1}`,
    school: "Sample University", school_ext: "example.edu", status: one.active ? "active" : "inactive", syllabus: one.active ? "Sample syllabus.docx" : "", config: { ...dict(net.config), resource_sections: [{ visibility: null, name: "lecture_notes", title: "Lecture Notes", has_date: false, ordering: [], page_size: 50 }, { visibility: null, name: "homework", title: "Homework", has_date: false, ordering: [], page_size: 50 }] },
  }));
  const me = { ...user, id: STUDENT, name: "Sample Student", networks, can_admin: {}, last_network: ACTIVE };
  const resource = (id: string, section: string, subject: string, config: Dict = {}, content = subject): Dict => ({ subject, created: "2026-10-01T10:00:00Z", id, config: { resource_type: "file", section, visibility: "all", date: "", ...config }, updated: "2026-10-01T10:00:00Z", content });
  const listed = [resource("kfakeclsr001", "lecture_notes", "Lecture 1.pdf"), resource("kfakeclsl001", "lecture_notes", "Course [site]", { resource_type: "link" }, "https://example.edu/course"), resource("kfakeclsr002", "homework", "Homework 1")];
  const page = (scripts: string[]): FakeResponse => html(200, ['<!DOCTYPE html><html><head><meta charset="utf-8">', `<meta name="csrf_token" content="${SESSION.csrf}" />`, "<title>Piazza</title></head><body>", ...scripts, "</body></html>"].join("\n"));
  const account = dict(spot("page-account", "USER"));
  fake.handle("page-account", (request) => (signedIn(request) ? page([`<script>const USER = ${JSON.stringify({ ...account, id: STUDENT, name: me.name, networks, can_admin: {}, last_network: ACTIVE })};</script>`]) : toSignIn));
  fake.handle("course-page", (request) => {
    if (!signedIn(request)) return toSignIn;
    const at = networks.find((one) => request.path.includes(`/${one.short_number}/`));
    return page([
      `<script>var RESOURCES = ${JSON.stringify(at?.id === ACTIVE ? listed : [])};</script>`,
      `<script>const USER = ${JSON.stringify({ ...me, last_network: at?.id })};</script>`,
      '<script>var USER_TYPE = "stud";</script>',
      "<script>var ANNOUNCEMENTS = [];</script>",
      `<script>var STATS = ${JSON.stringify(spot("course-page", "STATS"))};</script>`,
      `<script>var VISIBILITY = ${JSON.stringify(spot("course-page", "VISIBILITY"))};</script>`,
    ]);
  });
  const file = (request: FakeRequest, head: boolean): FakeResponse => {
    const bytes = state.resources[request.path.split("/").pop() ?? ""];
    if (!signedIn(request)) return toSignIn;
    if (bytes === undefined) return { ...html(404, head ? "" : "<!DOCTYPE html><html><body>Not Found</body></html>"), unchecked: true };
    return { status: 200, headers: { "content-type": "application/octet-stream", "content-disposition": 'attachment; filename="stored.docx"', etag: 'W/"r"' }, body: head ? "" : bytes };
  };
  fake.handle("resources.file", (request) => file(request, false));
  fake.handle("resources.file-head", (request) => file(request, true));
  fake.handle("resources.syllabus", () => ({ status: 302, headers: { location: `https://piazza-syllabus.s3.amazonaws.com/${ACTIVE}/Sample%20syllabus.docx?X-Amz-Algorithm=AWS4-HMAC-SHA256&X-Amz-Credential=fake&X-Amz-Date=20261221T000000Z&X-Amz-Expires=600&X-Amz-Security-Token=fake&X-Amz-SignedHeaders=host&X-Amz-Signature=fake` }, body: "" }));
  fake.handle("resources.syllabus-file", () => ({ status: 200, headers: { "content-type": "application/octet-stream", etag: '"s"', "accept-ranges": "bytes" }, body: "bytes of the syllabus\n" }));
  return state;
}

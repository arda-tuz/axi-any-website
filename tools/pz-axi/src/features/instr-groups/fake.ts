import { readSpot } from "axi-site-kit";
import type { Fake, FakeRequest, FakeResponse } from "axi-site-kit/testing";
import { fixtureOf, rpcError, SESSION, signedIn } from "../../../test/e2e/harness.ts";

/**
 * The instr-groups group's part of the fake Piazza: an invented instructor whose Manage Class page
 * (`window.USER`) carries each class's groups (`config.class_sections`), `network.get_all_users` with
 * each member's groups, the saves of the list (`set_class_sections`, `set_users_to_sections`), the
 * members of one group (`manage_users_to_sections`), the teammate-search requests and the class feed
 * with the teammate post.
 *
 * Every value is invented; the account is the site fixtures' test account (ktest0000000001). A test
 * reads and changes the state with `world.stateOf<GroupsState>("instr-groups")`. Only the classes
 * invented here are answered by these handlers; another group's class falls back to the fixture.
 *
 * Seen live (2026-12-21): a group made by set_class_sections had the class's only instructor (the
 * account, which made it) in it at once; the fake puts every instructor in a new group (a choice).
 *
 * Not seen on the site, chosen here: a deleted group's id leaves its members; an address outside the
 * class added by the students' box fails (`failed_to_add`), by the instructors' box it is enrolled as
 * a TA; a student added by the instructors' box becomes a TA; under LMS roster sync an address outside
 * the class always fails; make_public and make_private answer "OK".
 */

type Dict = Record<string, unknown>;

export const ME = "ktest0000000001";
export const PROF = "kfakegrp0001"; // DEN 510, professor: two groups, students and a TA in them, a long feed
export const STUDENT = "kfakegrp0002"; // BIO 330, the account is a student
export const EMPTY = "kfakegrp0003"; // DEN 520, professor: no group, allow_enroll never set; two notes titled "Search for Teammates!"
export const SYNC = "kfakegrp0004"; // DEN 530, professor: LMS roster sync on, one group

export const GROUP_A = `aaaaaaaaaaa_${PROF}`;
export const GROUP_B = `bbbbbbbbbbb_${PROF}`;
export const GROUP_SYNC = `sssssssssss_${SYNC}`;
export const TEAMMATE_POST = "kfakepost0005";
export const MY_REQUEST = "kfakereq0001";
export const OTHER_REQUEST = "kfakereq0002";
export const CLOSED_REQUEST = "kfakereq0003";
export const MY_EMAIL = "instructor@example.edu";

export interface GroupsState {
  user: Dict;
  /** The members of each class, as network.get_all_users answers them. */
  members: Record<string, Dict[]>;
  /** The teammate-search requests of each class. */
  requests: Record<string, Dict[]>;
  /** The feed of each class, newest first. */
  feeds: Record<string, Dict[]>;
  reset: () => void;
}

const dict = (value: unknown): Dict => (value && typeof value === "object" && !Array.isArray(value) ? (value as Dict) : {});

function member(id: string, role: string, name: string, email: string, sections: string[], extra: Dict = {}): Dict {
  return {
    role,
    name,
    endorser: {},
    admin: role !== "student",
    photo: null,
    id,
    photo_url: null,
    email,
    us: false,
    admin_permission: role === "professor" ? 15 : role === "ta" ? 5 : 0,
    facebook_id: null,
    ...(sections.length ? { class_sections: sections } : {}),
    ...extra,
  };
}

function freshMembers(): Record<string, Dict[]> {
  const me = (sections: string[]) => member(ME, "professor", "Sample Instructor", `${MY_EMAIL}, sample.instructor@example.org`, sections);
  return {
    [PROF]: [
      me([GROUP_A]),
      member("kfakeusr0011", "ta", "Deniz Yardimci", "ta@example.edu", [GROUP_A, GROUP_B]),
      member("kfakeusr0012", "student", "Zeynep Ogrenci", "zeynep@example.edu", [GROUP_A]),
      member("kfakeusr0013", "student", "Ali Veli", "ali@example.edu", [GROUP_B]),
      member("kfakeusr0014", "student", "Can Yalniz", "can@example.edu", []),
      member("kfakeusr0015", "student", "Gone Away", "gone@example.edu", [GROUP_A], { us: true }),
    ],
    [EMPTY]: [me([]), member("kfakeusr0016", "student", "Ece Tek", "ece@example.edu", [])],
    [SYNC]: [me([GROUP_SYNC]), member("kfakeusr0017", "student", "Sync Student", "sync@example.edu", [])],
  };
}

function request(id: string, user: string, name: string, status: number, created: string): Dict {
  return { _id: id, created_at: created, network_id: PROF, user_id: user, status, seekers: "1", sought: "", name, email: `${id}@example.edu`, about_me: "deneme hoca request text", teammates: "", responses: {} };
}

const freshRequests = (): Record<string, Dict[]> => ({
  [PROF]: [
    request(CLOSED_REQUEST, "kfakeusr0013", "Ali Veli", 0, "2027-01-03T10:00:00Z"),
    request(MY_REQUEST, ME, "Sample Instructor", 1, "2027-01-01T10:00:00Z"),
    request(OTHER_REQUEST, "kfakeusr0012", "Zeynep Ogrenci", 1, "2027-01-02T10:00:00Z"),
  ],
  [EMPTY]: [request("kfakereq0004", "kfakeusr0016", "Ece Tek", 0, "2027-01-02T10:00:00Z")],
});

function freshFeeds(): Record<string, Dict[]> {
  const result = dict(dict(dict(fixtureOf("instr-groups.network.get_my_feed").response).body).result);
  const template = dict((result.feed as Dict[])[0]);
  const item = (nid: string, nr: number, subject: string, type: string, feedGroups: string, id = `kfakepost${String(nr).padStart(4, "0")}${nid === PROF ? "" : nid.slice(-1)}`): Dict => {
    const one: Dict = { ...structuredClone(template), id, nr, subject, type, nid, status: feedGroups ? "private" : "active", is_new: false, folders: [], tags: [], fol: "", content_snipet: "" };
    if (feedGroups) one.feed_groups = feedGroups;
    else delete one.feed_groups;
    return one;
  };
  // The class's first posts are Piazza's (the teammate post is @5); 175 more make the feed two pages long.
  const prof = [item(PROF, 5, "Search for Teammates!", "note", `instr_${PROF}`, TEAMMATE_POST), item(PROF, 6, "Search for Teammates!", "question", "")];
  for (let nr = 7; nr < 182; nr += 1) prof.push(item(PROF, nr, `deneme hoca post ${nr}`, "question", ""));
  return {
    [PROF]: prof.reverse(),
    [EMPTY]: [item(EMPTY, 9, "Search for Teammates!", "note", ""), item(EMPTY, 5, "Search for Teammates!", "note", `instr_${EMPTY}`)],
    [SYNC]: [item(SYNC, 3, "deneme hoca", "note", "")],
  };
}

function network(template: Dict, id: string, course: string, name: string, sections: Dict, lti: Dict | null = null): Dict {
  // Every class has class_sections (the page reads its section_list unconditionally); allow_enroll only once it was set.
  const config: Dict = { ...structuredClone(dict(template.config)), class_sections: sections };
  return { ...structuredClone(template), id, course_number: course, name, term: "Spring 2027", my_name: `${course}: ${name}`, status: "active", lti, config };
}

export function freshUser(): Dict {
  const template = dict(readSpot(String(dict(fixtureOf("class-manage").response).body), { variable: "USER" }));
  const net = dict((template.networks as Dict[])[0]);
  return {
    ...template,
    id: ME,
    name: "Sample Instructor",
    email: MY_EMAIL,
    networks: [
      network(net, PROF, "DEN 510", "deneme 510", { section_list: [{ id: GROUP_A, name: "deneme-grup-a" }, { id: GROUP_B, name: "Section 2" }], allow_enroll: 0 }),
      network(net, STUDENT, "BIO 330", "Sample Biology", { section_list: [{ id: `ccccccccccc_${STUDENT}`, name: "Lab 1" }], allow_enroll: 1 }),
      network(net, EMPTY, "DEN 520", "deneme 520", { section_list: [] }),
      network(net, SYNC, "DEN 530", "deneme 530", { section_list: [{ id: GROUP_SYNC, name: "Synced" }], allow_enroll: 1 }, { roster_sync: { enabled: true } }),
    ],
    can_admin: { [PROF]: 15, [EMPTY]: 15, [SYNC]: 15 },
  };
}

const ok = (result: unknown): FakeResponse => ({ body: { result, error: null, aid: "fakeaid0000051" } });
const ours = (nid: unknown): boolean => /^kfakegrp\d+$/.test(String(nid));
const params = (request: FakeRequest): Dict => dict(dict(request.body).params);
const addressesOf = (one: Dict): string[] => String(one.email ?? "").split(/,\s*/).map((a) => a.toLowerCase());

function document(user: Dict): string {
  return [
    '<!DOCTYPE html><html><head><meta charset="utf-8">',
    `<meta name="csrf_token" content="${SESSION.csrf}" />`,
    '<title>Piazza</title></head><body><div id="react_root"></div>',
    `<script>const USER = ${JSON.stringify(user)};</script>`,
    "</body></html>",
  ].join("\n");
}

export default function install(fake: Fake): GroupsState {
  const state: GroupsState = {
    user: freshUser(),
    members: freshMembers(),
    requests: freshRequests(),
    feeds: freshFeeds(),
    reset: () => Object.assign(state, { user: freshUser(), members: freshMembers(), requests: freshRequests(), feeds: freshFeeds() }),
  };
  let made = 0;
  const networkOf = (nid: unknown): Dict | undefined => (state.user.networks as Dict[]).find((one) => one.id === nid);
  const teaches = (nid: unknown): boolean => Number(dict(state.user.can_admin)[String(nid)] ?? 0) > 0;
  const roster = (nid: string): Dict[] => (state.members[nid] ??= []);
  const sectionsOf = (one: Dict): string[] => (Array.isArray(one.class_sections) ? (one.class_sections as string[]) : []);
  const setSections = (one: Dict, ids: string[]): void => {
    if (ids.length) one.class_sections = ids;
    else delete one.class_sections;
  };
  const listOf = (nid: string): Dict[] => (dict(dict(networkOf(nid)?.config).class_sections).section_list as Dict[] | undefined) ?? [];
  const refuse = (nid: unknown): FakeResponse | undefined => {
    if (!networkOf(nid)) return rpcError("Unknown network");
    if (!teaches(nid)) return rpcError("You are not an instructor of this class");
    return undefined;
  };
  /** A new list: entries must carry an id and a name; a group gone from it leaves its members (chosen here); `seat` puts the instructors in each new group (seen live). */
  const saveList = (nid: string, sections: Dict, seat: boolean): FakeResponse | undefined => {
    const list = Array.isArray(sections.section_list) ? (sections.section_list as Dict[]) : undefined;
    if (!list || list.some((one) => typeof one.id !== "string" || typeof one.name !== "string")) return rpcError("Invalid class sections");
    const config = dict(networkOf(nid)?.config);
    const before = new Set(listOf(nid).map((one) => String(one.id)));
    config.class_sections = structuredClone(sections);
    const ids = new Set(list.map((one) => String(one.id)));
    const fresh = [...ids].filter((id) => !before.has(id));
    for (const one of roster(nid)) {
      const kept = sectionsOf(one).filter((id) => ids.has(id));
      setSections(one, seat && one.role !== "student" ? [...kept, ...fresh.filter((id) => !kept.includes(id))] : kept);
    }
    return undefined;
  };

  fake.allowAnonymous(["class-manage"]);
  fake.handle("class-manage", (request): FakeResponse | undefined => {
    if (!ours(request.path.split("/").at(-1))) return undefined;
    if (!signedIn(request)) return { status: 302, headers: { location: "/" }, body: "" };
    return { status: 200, headers: { "content-type": "text/html; charset=utf-8" }, body: document(state.user) };
  });

  fake.handle("network.get_all_users", (request) => {
    const p = params(request);
    if (!ours(p.nid)) return undefined;
    return refuse(p.nid) ?? ok(structuredClone(roster(String(p.nid))));
  });

  fake.handle("instr-groups.network.set_class_sections", (request) => {
    const p = params(request);
    if (!ours(p.nid)) return undefined;
    const nid = String(p.nid);
    return refuse(nid) ?? saveList(nid, dict(p.class_sections), true) ?? ok(structuredClone(roster(nid)));
  });

  fake.handle("instr-groups.network.manage_users_to_sections", (request) => {
    const p = params(request);
    if (!ours(p.nid)) return undefined;
    const nid = String(p.nid);
    const refused = refuse(nid);
    if (refused) return refused;
    const section = String(p.section);
    if (!listOf(nid).some((one) => one.id === section)) return rpcError("Invalid section");
    const lti = dict(dict(networkOf(nid)?.lti).roster_sync).enabled === true;
    const added: string[] = [];
    const failed: string[] = [];
    for (const address of String(p.add_emails ?? "").split(",").map((a) => a.trim()).filter(Boolean)) {
      let one = roster(nid).find((m) => addressesOf(m).includes(address.toLowerCase()));
      if (!one) {
        if (lti || p.is_prof !== 1) {
          failed.push(address);
          continue;
        }
        one = member(`kfakenew${String(++made).padStart(4, "0")}`, "ta", "", address, []);
        roster(nid).push(one);
      } else if (p.is_prof === 1 && one.role === "student") {
        Object.assign(one, { role: "ta", admin: true, admin_permission: 5 });
      }
      if (!sectionsOf(one).includes(section)) setSections(one, [...sectionsOf(one), section]);
      added.push(address);
    }
    if (Array.isArray(p.remove_ids)) {
      for (const one of roster(nid)) if ((p.remove_ids as unknown[]).includes(one.id)) setSections(one, sectionsOf(one).filter((id) => id !== section));
    }
    return ok({ failed_to_add: failed, added, users: structuredClone(roster(nid)) });
  });

  fake.handle("instr-groups.network.set_users_to_sections", (request) => {
    const p = params(request);
    if (!ours(p.nid)) return undefined;
    const nid = String(p.nid);
    const refused = refuse(nid) ?? saveList(nid, dict(p.class_sections), false);
    if (refused) return refused;
    for (const diff of Array.isArray(p.diffs) ? (p.diffs as Dict[]) : []) {
      const one = roster(nid).find((m) => m.id === diff.id);
      if (!one) continue;
      const del = new Set((diff.del as string[]) ?? []);
      setSections(one, [...sectionsOf(one).filter((id) => !del.has(id)), ...((diff.add as string[]) ?? []).filter((id) => !sectionsOf(one).includes(id))]);
    }
    return ok(structuredClone(roster(nid)));
  });

  const requestsAnswer = (nid: string): FakeResponse => ok({ groups: structuredClone(state.requests[nid] ?? []), num_groups: (state.requests[nid] ?? []).length });
  fake.handle("instr-groups.network.get_groups", (request) => {
    const p = params(request);
    if (!ours(p.network_id)) return undefined;
    return requestsAnswer(String(p.network_id));
  });
  fake.handle("instr-groups.network.close_all_groups", (request) => {
    const p = params(request);
    if (!ours(p.network_id)) return undefined;
    const nid = String(p.network_id);
    const refused = refuse(nid);
    if (refused) return refused;
    for (const one of state.requests[nid] ?? []) one.status = 0;
    return requestsAnswer(nid);
  });

  fake.handle("instr-groups.network.get_my_feed", (request) => {
    const p = params(request);
    if (!ours(p.nid)) return undefined;
    const nid = String(p.nid);
    if (!networkOf(nid)) return rpcError("Unknown network");
    const all = state.feeds[nid] ?? [];
    const offset = Number(p.offset ?? 0);
    const limit = Number(p.limit ?? 170);
    const result = structuredClone(dict(dict(dict(fixtureOf("instr-groups.network.get_my_feed").response).body).result));
    result.feed = structuredClone(all.slice(offset, offset + limit));
    result.more = offset + limit < all.length;
    return ok(result);
  });

  for (const [method, value] of [["content.make_public", () => ""], ["content.make_private", (nid: string) => `instr_${nid}`]] as const) {
    fake.handle(`instr-groups.${method}`, (request) => {
      const p = params(request);
      const nid = Object.keys(state.feeds).find((one) => (state.feeds[one] ?? []).some((post) => post.id === p.cid));
      if (!nid) return undefined;
      if (!teaches(nid)) return rpcError("You are not an instructor of this class");
      const post = (state.feeds[nid] ?? []).find((one) => one.id === p.cid) as Dict;
      const groups = value(nid);
      if (groups) Object.assign(post, { feed_groups: groups, status: "private" });
      else {
        delete post.feed_groups;
        post.status = "active";
      }
      return ok("OK");
    });
  }

  return state;
}

import { readSpot } from "axi-site-kit";
import type { Fake, FakeRequest, FakeResponse } from "axi-site-kit/testing";
import { fixtureOf, rpcError, SESSION, signedIn } from "../../../test/e2e/harness.ts";

/**
 * The instr-roster group's part of the fake Piazza: an invented instructor whose Manage Class page
 * (`window.USER`) carries its classes, `network.get_all_users` answering each class's members,
 * `network.update` changing the estimate or the roster as the site does (the answer is the roster
 * after it; the Add/Drop check answers the two lists the page reads), `network.resend_activate`, and
 * the roster CSV built from the members.
 *
 * Every value is invented; the account is the site fixtures' test account (ktest0000000001). A test
 * reads and changes the state with `world.stateOf<RosterState>("instr-roster")`. Only the classes
 * invented here are answered by these handlers; another group's class falls back to the fixture.
 *
 * Not seen on the site, chosen here: an address already in the class sent with add_inst or add_ta
 * takes that role (the page has no other way to change one); add_students leaves a member as it is
 * (`no_downgrade`). The CSV's role words for a student and a TA are invented ("Student", "TA").
 */

type Dict = Record<string, unknown>;

export const ME = "ktest0000000001";
export const PROF = "kfakerst0001"; // DEN 410, professor: two students (one has not activated), a TA, the account
export const STUDENT = "kfakerst0002"; // BIO 230, the account is a student
export const ALONE = "kfakerst0003"; // DEN 420, professor: the account is the only member, as in the write class
export const SYNC = "kfakerst0004"; // DEN 430, professor: the roster is synced from the LMS

export const MY_EMAIL = "instructor@example.edu";
export const MY_OTHER_EMAIL = "sample.instructor@example.org";

export interface RosterState {
  user: Dict;
  /** The members of each class, as network.get_all_users answers them. */
  members: Record<string, Dict[]>;
  /** Classes whose activation emails were re-sent, in order. */
  resent: string[];
  reset: () => void;
}

const dict = (value: unknown): Dict => (value && typeof value === "object" && !Array.isArray(value) ? (value as Dict) : {});

/** One member as the site answers it; a student enrolled by address and not activated has no name and no admin_permission. */
export function member(id: string, role: string, name: string, email: string, extra: Dict = {}): Dict {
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
    ...(role === "student" && !name ? {} : { admin_permission: role === "professor" ? 15 : role === "ta" ? 5 : 0 }),
    facebook_id: null,
    ...extra,
  };
}

function freshMembers(): Record<string, Dict[]> {
  const me = member(ME, "professor", "Sample Instructor", `${MY_EMAIL}, ${MY_OTHER_EMAIL}`);
  return {
    [PROF]: [
      me,
      member("kfakeusr0001", "ta", "Deniz Assistant Yardimci", "ta@example.edu"),
      member("kfakeusr0002", "student", "Zeynep Ogrenci", "zeynep@example.edu"),
      member("kfakeusr0003", "student", "", "pending@example.edu"),
      member("kfakeusr0004", "student", "ali Veli", "ali@example.edu"),
      member("kfakeusr0005", "student", "Gone Away", "gone@example.edu", { us: true }),
    ],
    [ALONE]: [structuredClone(me)],
    [SYNC]: [structuredClone(me), member("kfakeusr0006", "student", "Sync Student", "sync@example.edu")],
  };
}

function network(template: Dict, id: string, course: string, name: string, enrollment: number, lti: Dict | null = null): Dict {
  return {
    ...structuredClone(template),
    id,
    course_number: course,
    name,
    term: "Spring 2027",
    my_name: `${course}: ${name}`,
    status: "active",
    enrollment,
    lti,
    config: { ...structuredClone(dict(template.config)), seen_message: [], locks: [] },
  };
}

export function freshUser(): Dict {
  const template = dict(readSpot(String(dict(fixtureOf("class-manage").response).body), { variable: "USER" }));
  const net = dict((template.networks as Dict[])[0]);
  return {
    ...template,
    id: ME,
    name: "Sample Instructor",
    email: MY_EMAIL,
    emails: [MY_EMAIL, MY_OTHER_EMAIL],
    networks: [
      network(net, PROF, "DEN 410", "deneme 410", 40),
      network(net, STUDENT, "BIO 230", "Sample Biology", 120),
      network(net, ALONE, "DEN 420", "deneme 420", 1),
      network(net, SYNC, "DEN 430", "deneme 430", 30, { roster_sync: { enabled: true } }),
    ],
    can_admin: { [PROF]: 15, [ALONE]: 15, [SYNC]: 15 },
    config: { ...dict(template.config), roles: { [PROF]: "professor", [STUDENT]: "student", [ALONE]: "professor", [SYNC]: "professor" } },
  };
}

const ok = (result: unknown): FakeResponse => ({ body: { result, error: null, aid: "fakeaid0000041" } });
const ours = (nid: unknown): boolean => /^kfakerst\d+$/.test(String(nid));
const params = (request: FakeRequest): Dict => dict(dict(request.body).params);

function document(user: Dict): string {
  return [
    '<!DOCTYPE html><html><head><meta charset="utf-8">',
    `<meta name="csrf_token" content="${SESSION.csrf}" />`,
    '<title>Piazza</title></head><body><div id="react_root"></div>',
    `<script>const USER = ${JSON.stringify(user)};</script>`,
    "</body></html>",
  ].join("\n");
}

const addressesOf = (one: Dict): string[] => String(one.email ?? "").split(/,\s*/).map((a) => a.toLowerCase());
const lastFirst = (name: string): string => {
  const words = name.split(/\s/).filter(Boolean);
  if (!words.length) return name;
  const last = `${words.pop()},`;
  return [last, ...words].join(" ");
};

export default function install(fake: Fake): RosterState {
  const state: RosterState = {
    user: freshUser(),
    members: freshMembers(),
    resent: [],
    reset: () => Object.assign(state, { user: freshUser(), members: freshMembers(), resent: [] }),
  };
  let made = 0;
  const networkOf = (nid: unknown): Dict | undefined => (state.user.networks as Dict[]).find((one) => one.id === nid);
  const teaches = (nid: unknown): boolean => Number(dict(state.user.can_admin)[String(nid)] ?? 0) > 0;
  const roster = (nid: string): Dict[] => (state.members[nid] ??= []);
  const find = (nid: string, address: string): Dict | undefined => roster(nid).find((one) => addressesOf(one).includes(address.toLowerCase()));

  fake.allowAnonymous(["class-manage", "instr-roster.download_roster"]);
  fake.handle("class-manage", (request): FakeResponse | undefined => {
    if (!ours(request.path.split("/").at(-1))) return undefined;
    if (!signedIn(request)) return { status: 302, headers: { location: "/" }, body: "" };
    return { status: 200, headers: { "content-type": "text/html; charset=utf-8" }, body: document(state.user) };
  });

  fake.handle("network.get_all_users", (request) => {
    const p = params(request);
    if (!ours(p.nid)) return undefined;
    if (!networkOf(p.nid)) return rpcError("Unknown network");
    if (!teaches(p.nid)) return rpcError("You are not an instructor of this class");
    return ok(structuredClone(roster(String(p.nid))));
  });

  fake.handle("instr-roster.network.update", (request) => {
    const p = params(request);
    if (!ours(p.id)) return undefined;
    const nid = String(p.id);
    const net = networkOf(nid);
    if (!net) return rpcError("Unknown network");
    if (!teaches(nid)) return rpcError("You are not an instructor of this class");
    const listed = (text: unknown): string[] => String(text ?? "").split(",").map((a) => a.trim()).filter(Boolean);
    if (p.add_drop === true) {
      // The check: who in the pasted roster is not in the class, and which students it leaves out ("uid,email").
      const pasted = listed(p.add_students).map((a) => a.toLowerCase());
      const add = pasted.filter((a) => !find(nid, a));
      const drop = roster(nid).filter((one) => one.role === "student" && one.us !== true && !addressesOf(one).some((a) => pasted.includes(a))).map((one) => `${one.id},${String(one.email)}`);
      return { body: { result: [add, drop], error: null, aid: "fakeaid0000042" }, unchecked: true };
    }
    if (p.enrollment !== undefined) net.enrollment = p.enrollment;
    if (Array.isArray(p.remove_users)) state.members[nid] = roster(nid).filter((one) => !(p.remove_users as unknown[]).includes(one.id));
    for (const address of listed(p.add_students)) {
      if (!find(nid, address)) roster(nid).push(member(`kfakenew${String(++made).padStart(4, "0")}`, "student", "", address));
    }
    for (const [key, role] of [["add_inst", "professor"], ["add_ta", "ta"]] as const) {
      for (const address of listed(p[key])) {
        const there = find(nid, address);
        if (there) Object.assign(there, { role, admin: true, admin_permission: role === "professor" ? 15 : 5 });
        else roster(nid).push(member(`kfakenew${String(++made).padStart(4, "0")}`, role, "", address));
      }
    }
    return ok(structuredClone(roster(nid)));
  });

  fake.handle("instr-roster.network.resend_activate", (request) => {
    const p = params(request);
    if (!ours(p.id)) return undefined;
    if (!teaches(p.id)) return rpcError("You are not an instructor of this class");
    state.resent.push(String(p.id));
    return ok("OK");
  });

  // The CSV: every member but those marked `us`, "Last, First" when sorted by last name, as the page's link asks.
  fake.handle("instr-roster.download_roster", (request): FakeResponse | undefined => {
    const nid = request.path.split("/").at(-1) ?? "";
    if (!ours(nid)) return undefined;
    if (!signedIn(request)) return { status: 302, headers: { location: "/" }, body: "" };
    if (!teaches(nid)) return { status: 200, headers: { "content-type": "text/html; charset=utf-8" }, body: "<!DOCTYPE html><html><body>Piazza</body></html>" };
    const byLast = request.query.order === "lastname";
    const rows = roster(nid)
      .filter((one) => one.us !== true)
      .map((one) => ({ name: byLast ? lastFirst(String(one.name)) : String(one.name), email: addressesOf(one)[0] ?? "", role: one.role === "student" ? "Student" : one.role === "ta" ? "TA" : "Instructor" }))
      .sort((a, b) => (a.name.toLowerCase() > b.name.toLowerCase() ? 1 : -1));
    const quote = (text: string): string => (/[",]/.test(text) ? `"${text.replace(/"/g, '""')}"` : text);
    const body = ["name,email,role,groups", ...rows.map((one) => `${quote(one.name)},${one.email},${one.role},`)].join("\n");
    const course = String(networkOf(nid)?.course_number ?? "").toLowerCase().replace(/\s+/g, "");
    return { status: 200, headers: { "content-type": "text/html; charset=utf-8", "content-disposition": `attachment; filename="piazza-${course}_roster.csv"` }, body };
  });

  return state;
}

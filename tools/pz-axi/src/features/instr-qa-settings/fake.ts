import { readSpot } from "axi-site-kit";
import type { Fake, FakeRequest, FakeResponse } from "axi-site-kit/testing";
import { fixtureOf, rpcError, SESSION, signedIn } from "../../../test/e2e/harness.ts";

/**
 * The instr-qa-settings group's part of the fake Piazza: an invented instructor whose Manage Class
 * page (`window.USER`) carries the Q&A settings of its classes, and `network.update` merging a
 * partial save into the class as the site does (`updateNetwork`, a copy of the instr-class group's).
 *
 * Every value is invented; the account is the site fixtures' test account (ktest0000000001). The
 * USER starts from the page fixture's synthesized USER, so it has every key the real page carries;
 * every Q&A key is then set by hand, as the live write class holds them on 2026-12-21. A test reads
 * and changes the state with `world.stateOf<QaState>("instr-qa-settings")`. Only the classes
 * invented here are answered by these handlers; another group's class falls back to the fixture.
 */

type Dict = Record<string, unknown>;

export const ME = "ktest0000000001";
export const NAME = "Sample Instructor";
export const EMAIL = "instructor@example.edu";

export const PROF = "kfakeqas0001"; // DEN 310, the account is its professor: Q&A settings as in the live write class
export const STUDENT = "kfakeqas0002"; // BIO 220, the account is a student
export const TA = "kfakeqas0003"; // CS 110, the account is a TA
export const PLAIN = "kfakeqas0004"; // DEN 320, professor: no anonymous posts, no private posts, code runner and tagging off, AI Summaries off for the school

export interface QaState {
  user: Dict;
  /** network.update's answer: the class roster. */
  roster: Dict[];
  reset: () => void;
}

const dict = (value: unknown): Dict => (value && typeof value === "object" && !Array.isArray(value) ? (value as Dict) : {});

/** The keys `network.update` takes at the top level and the site keeps in the class's `config` (from instr-class). */
export const CONFIG_KEYS = ["disable_top", "disable_syntax", "disable_mentions", "enable_mentions_students", "enable_context_paste", "default_posts_to_private", "disable_folders"];

/**
 * `network.update` as the site applies it to the class entry of `USER.networks` (a copy of the
 * instr-class group's): a top-level key replaces its value; `config` is merged key by key (an
 * object inside it, `timer`, is replaced whole); the keys of CONFIG_KEYS land in `config`;
 * `licensing` merges. A whole-section save with `start_date: "Invalid date"` is refused with the
 * site's sentence. Returns the error sentence, or undefined when saved.
 */
export function updateNetwork(network: Dict, params: Dict): string | undefined {
  if (params.start_date === "Invalid date") return "Start date is not in format MM/DD/YYYY";
  for (const [key, value] of Object.entries(params)) {
    if (key === "id") continue;
    if (key === "config") network.config = { ...dict(network.config), ...dict(value) };
    else if (CONFIG_KEYS.includes(key)) network.config = { ...dict(network.config), [key]: value };
    else if (key === "licensing") network.licensing = { ...dict(network.licensing), ...dict(value) };
    else network[key] = value;
  }
  return undefined;
}

/** The Q&A keys of the live write class on 2026-12-21 (summarize_language is not saved there). */
const QA_CONFIG: Dict = {
  default_posts_to_private: false,
  private_posts_only: false,
  disable_syntax: false,
  code_runner_disabled: false,
  default_coding_language: "35",
  disable_student_polls: false,
  enable_context_paste: false,
  disable_mentions: false,
  enable_mentions_students: false,
  disable_student_edit_post: false,
  show_dupes: true,
  disable_followup_resolve: false,
  must_read: true,
  timer: {},
  summarize_followups: true,
  summarize_folders: true,
  disable_folders: false,
  disable_top: false,
};
const Q_AND_A_KEYS = [...Object.keys(QA_CONFIG), "summarize_language"];

function network(template: Dict, id: string, course: string, name: string, extra: Dict = {}, config: Dict = QA_CONFIG): Dict {
  const base = { ...dict(template.config) };
  for (const key of Q_AND_A_KEYS) delete base[key];
  return {
    ...structuredClone(template),
    id,
    course_number: course,
    name,
    term: "Spring 2027",
    my_name: `${course}: ${name}`,
    status: "active",
    school: "Sample University",
    school_short: "SU",
    school_ext: "example.edu",
    anonymity: "full",
    private_posts: "yes",
    folders: ["hw1", "hw2", "project", "exam", "logistics", "other"],
    school_ai_config: null,
    config: { ...structuredClone(base), seen_message: [], locks: [], ...structuredClone(config) },
    ...extra,
  };
}

export function freshUser(): Dict {
  const template = dict(readSpot(String(dict(fixtureOf("class-manage").response).body), { variable: "USER" }));
  const net = dict((template.networks as Dict[])[0]);
  return {
    ...template,
    id: ME,
    name: NAME,
    email: EMAIL,
    emails: [EMAIL],
    networks: [
      network(net, PROF, "DEN 310", "deneme 310"),
      network(net, STUDENT, "BIO 220", "Sample Biology"),
      network(net, TA, "CS 110", "Sample Computing"),
      // A class as one is created without anonymous or private posts: most Q&A keys were never saved.
      network(net, PLAIN, "DEN 320", "deneme 320", { anonymity: "no", private_posts: "no", school_ai_config: { disable_summaries: true } }, { show_dupes: false, code_runner_disabled: true, disable_mentions: true, timer: {} }),
    ],
    can_admin: { [PROF]: 15, [TA]: 5, [PLAIN]: 15 },
    config: { ...dict(template.config), roles: { [PROF]: "professor", [STUDENT]: "student", [TA]: "ta", [PLAIN]: "professor" } },
  };
}

const ok = (result: unknown): FakeResponse => ({ body: { result, error: null, aid: "fakeaid0000021" } });
const ours = (nid: unknown): boolean => /^kfakeqas\d+$/.test(String(nid));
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

export default function install(fake: Fake): QaState {
  const roster = (): Dict[] => {
    const body = dict(dict(fixtureOf("instr-qa-settings.network.update").response).body);
    const one = dict(Array.isArray(body.result) ? body.result[0] : undefined);
    return [{ ...one, id: ME, name: NAME, email: EMAIL, role: "professor", admin: true, us: false, class_sections: [] }];
  };
  const state: QaState = {
    user: freshUser(),
    roster: roster(),
    reset: () => Object.assign(state, { user: freshUser(), roster: roster() }),
  };
  const networkOf = (nid: unknown): Dict | undefined => (state.user.networks as Dict[]).find((one) => one.id === nid);
  const teaches = (nid: unknown): boolean => Number(dict(state.user.can_admin)[String(nid)] ?? 0) > 0;

  fake.allowAnonymous(["class-manage"]);
  fake.handle("class-manage", (request): FakeResponse | undefined => {
    if (!ours(request.path.split("/").at(-1))) return undefined;
    if (!signedIn(request)) return { status: 302, headers: { location: "/" }, body: "" };
    return { status: 200, headers: { "content-type": "text/html; charset=utf-8" }, body: document(state.user) };
  });

  fake.handle("instr-qa-settings.network.update", (request) => {
    const p = params(request);
    if (!ours(p.id)) return undefined;
    const net = networkOf(p.id);
    if (!net) return rpcError("Unknown network");
    if (!teaches(p.id)) return rpcError("You are not an instructor of this class");
    const refused = updateNetwork(net, p);
    if (refused) return rpcError(refused);
    return ok(structuredClone(state.roster));
  });

  return state;
}

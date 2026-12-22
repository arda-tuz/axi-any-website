import { readSpot } from "axi-site-kit";
import type { Fake, FakeRequest, FakeResponse } from "axi-site-kit/testing";
import { fixtureOf, rpcError, SESSION, signedIn } from "../../../test/e2e/harness.ts";

/**
 * The instr-folders group's part of the fake Piazza: an invented instructor whose Manage Class page
 * (`window.USER`) carries the folders of its classes, `network.update` replacing the folder list or
 * setting the Folders switch as the site does (`updateNetwork`, a copy of the instr-class group's),
 * and `network.rename_folder` renaming a folder with its subfolders and answering the list.
 *
 * Every value is invented; the account is the site fixtures' test account (ktest0000000001). A test
 * reads and changes the state with `world.stateOf<FolderState>("instr-folders")`. Only the classes
 * invented here are answered by these handlers; another group's class falls back to the fixture.
 */

type Dict = Record<string, unknown>;

export const ME = "ktest0000000001";
export const SEP = "\u2215";

export const PROF = "kfakefld0001"; // DEN 410, professor: the folders of a new class, as the write class has them
export const STUDENT = "kfakefld0002"; // BIO 230, the account is a student
export const OFF = "kfakefld0003"; // DEN 420, professor: Folders is off
export const NESTED = "kfakefld0004"; // DEN 430, professor: subfolders two levels deep, and a subfolder listed before its parent
export const EMPTY = "kfakefld0005"; // DEN 440, professor: no folders at all

export const FOLDERS = ["hw1", "hw2", "hw3", "project", "exam", "logistics", "other"];
export const NESTED_FOLDERS = ["lab", `lab${SEP}week1`, `lab${SEP}week1${SEP}part-a`, `lab${SEP}week2`, `notes${SEP}slides`, "exam", "notes", "other"];

export interface FolderState {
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
 * instr-class group's): a top-level key replaces its value (`folders`: the whole list); `config` is
 * merged key by key; the keys of CONFIG_KEYS land in `config`; `licensing` merges. A whole-section
 * save with `start_date: "Invalid date"` is refused with the site's sentence.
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

function network(template: Dict, id: string, course: string, name: string, folders: string[], disabled = false): Dict {
  return {
    ...structuredClone(template),
    id,
    course_number: course,
    name,
    term: "Spring 2027",
    my_name: `${course}: ${name}`,
    status: "active",
    folders: [...folders],
    config: { ...structuredClone(dict(template.config)), seen_message: [], locks: [], disable_folders: disabled },
  };
}

export function freshUser(): Dict {
  const template = dict(readSpot(String(dict(fixtureOf("class-manage").response).body), { variable: "USER" }));
  const net = dict((template.networks as Dict[])[0]);
  return {
    ...template,
    id: ME,
    name: "Sample Instructor",
    email: "instructor@example.edu",
    emails: ["instructor@example.edu"],
    networks: [
      network(net, PROF, "DEN 410", "deneme 410", FOLDERS),
      network(net, STUDENT, "BIO 230", "Sample Biology", FOLDERS),
      network(net, OFF, "DEN 420", "deneme 420", FOLDERS, true),
      network(net, NESTED, "DEN 430", "deneme 430", NESTED_FOLDERS),
      network(net, EMPTY, "DEN 440", "deneme 440", []),
    ],
    can_admin: { [PROF]: 15, [OFF]: 15, [NESTED]: 15, [EMPTY]: 15 },
    config: { ...dict(template.config), roles: { [PROF]: "professor", [STUDENT]: "student", [OFF]: "professor", [NESTED]: "professor", [EMPTY]: "professor" } },
  };
}

const ok = (result: unknown): FakeResponse => ({ body: { result, error: null, aid: "fakeaid0000031" } });
const ours = (nid: unknown): boolean => /^kfakefld\d+$/.test(String(nid));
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

export default function install(fake: Fake): FolderState {
  const roster = (): Dict[] => {
    const body = dict(dict(fixtureOf("instr-folders.network.update").response).body);
    const one = dict(Array.isArray(body.result) ? body.result[0] : undefined);
    return [{ ...one, id: ME, name: "Sample Instructor", email: "instructor@example.edu", role: "professor", admin: true, us: false, class_sections: [] }];
  };
  const state: FolderState = {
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

  fake.handle("instr-folders.network.update", (request) => {
    const p = params(request);
    if (!ours(p.id)) return undefined;
    const net = networkOf(p.id);
    if (!net) return rpcError("Unknown network");
    if (!teaches(p.id)) return rpcError("You are not an instructor of this class");
    const refused = updateNetwork(net, p);
    if (refused) return rpcError(refused);
    return ok(structuredClone(state.roster));
  });

  // The folder and its subfolders take the new name (live, 2026-12-21: a parent renamed with its subfolder); the answer is the list.
  fake.handle("instr-folders.network.rename_folder", (request) => {
    const p = params(request);
    if (!ours(p.id)) return undefined;
    const net = networkOf(p.id);
    if (!net) return rpcError("Unknown network");
    if (!teaches(p.id)) return rpcError("You are not an instructor of this class");
    const from = String(p.old_name);
    const to = String(p.new_name);
    const list = (net.folders as string[]) ?? [];
    if (!list.some((one) => one === from || one.startsWith(from + SEP))) return rpcError("Folder not found");
    net.folders = list.map((one) => (one === from ? to : one.startsWith(from + SEP) ? to + one.slice(from.length) : one));
    return ok([...(net.folders as string[])]);
  });

  return state;
}

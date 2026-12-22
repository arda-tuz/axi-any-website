import { dicts, fail, str, target, type Dict, type FlagSpec, type Parsed, type Target } from "axi-site-kit";
import { api } from "./api.ts";
import { classId, keepPeople, keptPeople, type Person } from "./known.ts";
import { site } from "./site.ts";

/**
 * What every feature group of pz-axi shares, so that no builder invents it twice: how a command
 * names its class and a post, how user ids become names, and how Piazza's HTML and times are
 * printed. Groups import from here; only the lead edits this file.
 */

export const BIN = "pz-axi";

// ---------------------------------------------------------------------------------------------
// The class (Piazza: a "network", id `nid`, as in https://piazza.com/class/<nid>)

/** The `--class` flag every class-scoped command declares. */
export const CLASS_FLAG: FlagSpec = {
  name: "class",
  type: "string",
  value: "<class>",
  desc: "The class: its id, its address, its course number or its name; default: the saved one (`pz-axi config set class <class>`)",
};

/** The class of this run: `--class`, else the saved default, else a usage error naming the command that saves one. */
export function classOf(parsed: Parsed): Target {
  const t = target(site, parsed, "class");
  const id = classId(t.value);
  return { ...t, value: id, label: t.label === t.value ? id : t.label };
}

export { classId } from "./known.ts";

// ---------------------------------------------------------------------------------------------
// Posts. `content.get` and every post write take `cid`, which may be the post's id
// or its number in the class (`59`, shown as `@59` on the page).

/** The `cid` value for what a user may write: `@59`, `59`, `#59`, a post id, or a post address (`.../post/59`, `...?cid=59`). */
export function postRef(text: string): string {
  const fromUrl = /(?:[?&]cid=|\/post\/)([a-z0-9]+)/i.exec(text)?.[1];
  const ref = (fromUrl ?? text).trim().replace(/^[@#]/, "");
  if (!/^(?:\d+|[a-z0-9]{10,20})$/.test(ref)) fail("VALIDATION_ERROR", `'${text}' is not a post number (@59) or post id`, [`Run \`${BIN} feed\` to see the posts of the class with their numbers`]);
  return ref;
}

/** How output names a post: `@59` when its number is known. */
export const postLabel = (nr: unknown, id?: unknown): string => (typeof nr === "number" && nr > 0 ? `@${nr}` : str(id, "?"));

/** The page's address of a post, for output that points a person to it. */
export const postUrl = (nid: string, nr: unknown, id?: unknown): string => `https://piazza.com/class/${nid}/post/${typeof nr === "number" && nr > 0 ? nr : str(id)}`;

// ---------------------------------------------------------------------------------------------
// People. Posts and answers carry user ids (`uid`); names come from `network.get_users`, once per
// command for all ids together. Anonymous contributions carry no uid, or `anon` other than "no".

export type { Person } from "./known.ts";

/** Names and roles of these users in the class: those a request of the last day named come from there (an hour with --fresh), the others in one request. */
export async function people(nid: string, ids: Iterable<unknown>): Promise<Map<string, Person>> {
  const wanted = [...new Set([...ids].filter((id): id is string => typeof id === "string" && id !== ""))];
  const out = keptPeople(nid, wanted);
  const open = wanted.filter((id) => !out.has(id));
  if (!open.length) return out;
  const asked = new Map<string, Person>();
  for (const user of dicts(await api.call("users-get", { body: { ids: open, nid } }))) asked.set(str(user.id), { name: str(user.name, "(no name)"), role: str(user.role) });
  keepPeople(nid, asked);
  return new Map([...out, ...asked]);
}

/**
 * Who wrote something: the name, and the role in brackets for instructors. UNVERIFIED wording for
 * anonymous contributions (no anonymous post was captured in the test class): a builder that meets
 * one compares with the page and adjusts its own output, and reports the difference to the lead.
 */
export function author(item: Dict, names: Map<string, Person>): string {
  const anon = str(item.anon, "no");
  const uid = str(item.uid);
  const person = uid ? names.get(uid) : undefined;
  const role = person && /instructor|professor|ta/i.test(person.role) ? ` (${person.role})` : "";
  if (anon !== "no") return person ? `${person.name}${role}, anonymous to classmates` : "Anonymous";
  return person ? `${person.name}${role}` : uid ? `user ${uid}` : "(unknown)";
}

// The text of the site as output prints it (src/render.ts): every group takes it from here.
export { absolute, htmlText } from "./render.ts";

// ---------------------------------------------------------------------------------------------
// Time. The API gives ISO times in UTC ("2026-12-13T15:02:43Z"); output prints them as such, in
// minutes, so an agent can compare them with `as_of`.

/** `2026-12-13 15:02 UTC` from an ISO time or epoch milliseconds; "" for nothing. */
export function when(value: unknown): string {
  if (value === undefined || value === null || value === "") return "";
  const date = typeof value === "number" ? new Date(value) : new Date(String(value));
  if (Number.isNaN(date.getTime())) return String(value);
  return `${date.toISOString().slice(0, 16).replace("T", " ")} UTC`;
}

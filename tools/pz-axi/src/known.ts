import { cachePath, dict, dicts, fail, num, readJson, readSession, str, strings, writeJsonAtomic, type Dict } from "axi-site-kit";
import { site } from "./site.ts";

/**
 * What the account's pages said about its classes, kept in the state folder, so that a command does
 * not read a page of some 360 KB for a course number, a role or the saved feed order.
 *
 * Every signed-in page carries `window.USER` with every class of the account; whichever command reads
 * one hands it to `learn`. The facts hold for a day (an hour with `--fresh`), and only for the account
 * that is signed in. What decides whether something is SENT is never taken from here: a write asks the
 * page. The saved feed order is the exception among the facts: `--fresh` always asks for it.
 */

export interface ClassGroup {
  id: string;
  name: string;
}

export interface CourseAddress {
  school: string;
  term: string;
  course: string;
}

export interface ClassFacts {
  id: string;
  number: string;
  name: string;
  term: string;
  status: string;
  /** `can_admin`: 0 student, 5 TA, 10 professor, 15 head professor. */
  role: number;
  /** Every group of the class, and those the account is in. */
  groups: ClassGroup[];
  mine: ClassGroup[];
  /** Where its course page is. */
  address: CourseAddress;
  /** When a page said this last (ISO). */
  at: string;
}

interface Store {
  /** The account the facts are of. */
  me: string;
  /** The saved feed order (all classes), and when a page said so. */
  sort?: { value: string; at: string };
  classes: Record<string, ClassFacts>;
  /** Names and roles by class and user id. */
  people: Record<string, Record<string, { name: string; role: string; at: string }>>;
}

const HOUR = 36e5;
/** `--fresh` (or `PZ_AXI_FRESH=1`): the kit keeps this to itself. */
export const wantsFresh = (): boolean => process.argv.includes("--fresh") || process.env[`${site.envPrefix}_FRESH`] === "1";
const holds = (at: string, hours = wantsFresh() ? 1 : 24): boolean => Date.parse(at) + hours * HOUR > Date.now();

const file = (): string => cachePath(site, "account.json");
let memory: Store | undefined;

function store(): Store {
  if (memory) return memory;
  const kept = dict(readJson<Dict>(file()));
  const me = str(readSession(site)?.user?.id);
  memory = kept.me === me && me !== "" ? { me, classes: {}, people: {}, ...(kept as Partial<Store>) } : { me, classes: {}, people: {} };
  return memory;
}

function save(): void {
  // Facts of nobody are not kept: the session is being made in this run.
  if (!store().me) return;
  try {
    writeJsonAtomic(file(), store(), 0o600);
  } catch {
    // Keeping them is an optimisation: the next command asks the site.
  }
}

export const groupsOf = (network: Dict): ClassGroup[] =>
  dicts(dict(dict(network.config).class_sections).section_list)
    .map((one) => ({ id: str(one.id), name: str(one.name) }))
    .filter((one) => one.id);

/** The groups of this class the account is in: `config.feed_groups` holds every audience it belongs to (groups, instructors, itself), with repeats. */
export function ownGroups(user: Dict, network: Dict): ClassGroup[] {
  const audiences = new Set(strings(dict(user.config).feed_groups));
  return groupsOf(network).filter((one) => audiences.has(one.id));
}

/** Keep what a page's `window.USER` says. Every page lists every class of the account (seen on all four kinds), so a class it lacks is no longer the account's. */
export function learn(user: Dict): void {
  const now = store();
  if (!now.me || str(user.id) !== now.me) return;
  const at = new Date().toISOString();
  const classes: Record<string, ClassFacts> = {};
  for (const network of dicts(user.networks)) {
    const id = str(network.id);
    if (!id) continue;
    classes[id] = {
      id,
      number: str(network.course_number).trim(),
      name: str(network.name).trim(),
      term: str(network.term),
      status: str(network.status),
      role: num(dict(user.can_admin)[id]),
      groups: groupsOf(network),
      mine: ownGroups(user, network),
      address: { school: str(network.school_ext), term: str(network.term_key), course: str(network.short_number) },
      at,
    };
  }
  now.classes = classes;
  if (dict(user.config).feed !== undefined) now.sort = { value: str(dict(dict(user.config).feed).sort) || "date_desc", at };
  save();
}

/** What is known of a class; undefined when no page said it lately. */
export function factsOf(nid: string): ClassFacts | undefined {
  const known = store().classes[nid];
  return known && holds(known.at) ? known : undefined;
}

/** The feed order the account saved, as a page of the last day said it; with `--fresh` only as this run read it. */
export function keptSort(): string | undefined {
  const sort = store().sort;
  return sort && (wantsFresh() ? Date.parse(sort.at) > Date.now() - process.uptime() * 1000 : holds(sort.at)) ? sort.value : undefined;
}

/** The class was inactive when a page that lists the account's classes was last read: the site refuses every content write there. */
export const knownInactive = (nid: string): boolean => store().classes[nid]?.status === "inactive";

// ---------------------------------------------------------------------------------------------
// People

export interface Person {
  name: string;
  role: string;
}

export function keptPeople(nid: string, ids: readonly string[]): Map<string, Person> {
  const known = store().people[nid] ?? {};
  return new Map(ids.flatMap((id) => (known[id] && holds(known[id].at) ? [[id, { name: known[id].name, role: known[id].role }] as const] : [])));
}

export function keepPeople(nid: string, people: ReadonlyMap<string, Person>): void {
  const at = new Date().toISOString();
  const now = store();
  now.people[nid] = { ...now.people[nid], ...Object.fromEntries([...people].map(([id, person]) => [id, { ...person, at }])) };
  save();
}

// ---------------------------------------------------------------------------------------------
// A class by what people call it

const ID = /^[a-z0-9]{8,20}$/;
/** The site's own ids are longer than any course number: such a text is an id without a look at the list. */
const SURELY_ID = /^(?=.*\d)[a-z0-9]{12,20}$/;
const plain = (text: string): string => text.normalize("NFC").toLocaleLowerCase().replace(/[\s\-_.]+/g, "");
const words = (text: string): string[] => text.normalize("NFC").toLocaleLowerCase().split(/[\s,:;()\-_.]+/).filter(Boolean);

/** `mxx... (DEMO 100: Name, Fall 2026, inactive)`: a class as an error or a list names it. */
export const classWords = (one: ClassFacts): string => `${one.id} (${one.number}: ${one.name}${one.term ? `, ${one.term}` : ""}${one.status === "active" || !one.status ? "" : `, ${one.status}`})`;

const known = (): ClassFacts[] => Object.values(store().classes).filter((one) => holds(one.at));

/** The classes a text names: by the whole course number or name, else by words that all stand in number, name and term. */
export function classesNamed(text: string): ClassFacts[] {
  const wanted = plain(text);
  if (!wanted) return [];
  const all = known();
  const whole = all.filter((one) => plain(one.number) === wanted || plain(one.name) === wanted || plain(`${one.number}${one.name}`) === wanted);
  if (whole.length) return whole;
  const parts = words(text);
  return all.filter((one) => {
    const has = words(`${one.number} ${one.name} ${one.term}`);
    const joined = plain(`${one.number}${one.name}${one.term}`);
    return parts.every((part) => has.includes(part)) || (wanted.length > 3 && joined.includes(wanted));
  });
}

let lookedUp = false;
let failure: unknown;

/**
 * Before a command runs: when one of these texts names no class that is known, the account's classes are
 * read (one request), so that `classId` can answer at once. Its failure is reported by the command that needs the class.
 */
export async function lookUpClasses(texts: readonly string[], read: () => Promise<Dict>): Promise<void> {
  const open = texts.filter((text) => text && !/piazza\.com\//i.test(text) && !SURELY_ID.test(text) && !store().classes[text] && !classesNamed(text).length);
  if (!open.length || lookedUp) return;
  lookedUp = true;
  try {
    learn(await read());
  } catch (error) {
    failure = error;
  }
}

/** A class id from what a user may write: the id, a class address (`https://piazza.com/class/<id>?cid=12`), a course number or a class name. */
export function classId(text: string): string {
  const fromUrl = /piazza\.com\/class\/([a-z0-9]+)/i.exec(text)?.[1];
  const id = (fromUrl ?? text).trim();
  if (fromUrl || SURELY_ID.test(id) || store().classes[id]) {
    if (ID.test(id)) return id;
  }
  const found = classesNamed(id);
  if (found.length === 1) return (found[0] as ClassFacts).id;
  if (found.length > 1) fail("VALIDATION_ERROR", `'${text}' names ${found.length} classes of this account: ${found.map(classWords).join("; ")}`, ["Pass the id of the one you mean, or add its term to the name"]);
  if (ID.test(id)) return id;
  if (failure) throw failure;
  return fail("VALIDATION_ERROR", `'${text}' is no class of this account: no course number, name or id is like it`, [`Run \`${site.bin} account classes --inactive\` to see the account's classes`, `A class is named by its id (as in https://piazza.com/class/<id>), its address, its course number or its name`]);
}

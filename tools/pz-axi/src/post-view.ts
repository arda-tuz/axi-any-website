import { dict, dicts, num, readSession, str, strings, type Dict } from "axi-site-kit";
import { htmlText, type Person } from "./piazza.ts";
import { audienceIds, numberedFollowups } from "./post.ts";
import { site } from "./site.ts";

/**
 * How a post is told, wherever it is told (the open post, its timeline, the mirror on disk, the
 * drawing): the names the page gives its people, its text, and the files linked in it.
 */

/** Who wrote what is named with these: the class, the post (an anonymous name depends on its id) and the names of its people. */
export interface Teller {
  nid: string;
  postId: string;
  names: ReadonlyMap<string, Person>;
}

// ---------------------------------------------------------------------------------------------
// Text. A file of the post is named, not addressed: the `files` part lists it and `post-read download` saves it.

export const richText = (content: unknown): string => htmlText(content, { fileName: (address, label) => fileName(address, label) });

// ---------------------------------------------------------------------------------------------
// How the page names people (the qa bundle's contributor component).

const ANON_NAMES = ["Atom", "Helix", "Mouse", "Beaker", "Calc", "Comp", "Gear", "Scale", "Poet"];
const ANON_PRIMES = [23, 29, 31, 37];

/** The page's anonymous name for `uid_a` ("a_0") in the post with this id: "Comp", "Atom 2". */
export function anonName(uidA: string, postId: string): string {
  const id = postId || "0";
  const r = Number.parseInt(uidA.substring(2), 10) + 1 || 0;
  const i = id.charCodeAt(id.length - 1);
  const p = ((ANON_PRIMES[i % ANON_PRIMES.length] as number) * r + i) % ANON_NAMES.length;
  const round = Math.trunc((r - 1) / ANON_NAMES.length);
  return `${ANON_NAMES[p] as string}${round ? ` ${round + 1}` : ""}`;
}

/** The signed-in account, whose role in the class comes with the names. */
export const myId = (): string => str(readSession(site)?.user?.id);

export const isInstructor = (person: Person | undefined): boolean => person !== undefined && /instructor|professor|^ta$/i.test(person.role);

/** Who wrote an entry, in the page's words. */
export function byline(entry: Dict, ctx: Teller): string {
  const uid = str(entry.uid);
  if (uid === `instr_${ctx.nid}`) return "All Instructors";
  if (uid === "anon_original") return "original poster";
  const person = uid ? ctx.names.get(uid) : undefined;
  const anon = str(entry.anon, "no");
  if (anon !== "no") {
    const alias = anonName(str(entry.uid_a, "a_0"), ctx.postId);
    return person ? `${person.name} (Anon. ${alias} to classmates)` : `Anonymous ${alias}`;
  }
  if (person) return person.name;
  return uid ? `user ${uid}` : "Anonymous";
}

/** "A", "A and B", or "A and 2 others (B, C)": the page's "Updated ... by" line over the versions. */
export function contributors(history: Dict[], ctx: Teller): string {
  const seen: Dict[] = [];
  for (const entry of history) if (!seen.some((other) => str(other.uid) === str(entry.uid) && str(other.uid_a) === str(entry.uid_a))) seen.push(entry);
  const names = seen.map((entry) => byline(entry, ctx));
  if (names.length <= 1) return names[0] ?? "Anonymous";
  if (names.length === 2) return `${names[0]} and ${names[1]}`;
  return `${names[0]} and ${names.length - 1} others (${names.slice(1).join(", ")})`;
}

/** "Endorsed by Instructor (name)" when an instructor is among these user ids. */
export function instructorEndorsement(uids: unknown, ctx: Teller): string | undefined {
  const uid = strings(uids).find((id) => isInstructor(ctx.names.get(id)));
  return uid ? (ctx.names.get(uid)?.name ?? uid) : undefined;
}

/** Every user id the post shows (authors, endorsers, the people a private post went to), for one `network.get_users` request. */
export function userIds(post: Dict): string[] {
  const ids: unknown[] = [];
  const walk = (item: Dict): void => {
    ids.push(item.uid, ...strings(item.tag_good_arr), ...strings(item.tag_endorse_arr));
    for (const entry of dicts(item.history)) ids.push(entry.uid);
    for (const child of dicts(item.children)) walk(child);
  };
  walk(post);
  ids.push(...audienceIds(post).filter((id) => !id.includes("_")), ...dicts(post.change_log).map((entry) => entry.uid));
  return [...new Set(ids.filter((id): id is string => typeof id === "string" && id !== "" && !id.startsWith("instr_") && id !== "anon_original"))];
}

// ---------------------------------------------------------------------------------------------
// Files linked from the post: `/redirect/s3?bucket=...&prefix=...` in an href or an image src.

export interface FileLink {
  name: string;
  in: string;
  url: string;
}

const S3_LINK = /(?:href|src)="((?:https:\/\/piazza\.com)?\/redirect\/s3\?[^"]+)"[^>]*>([^<]*)|(?:\(|\s|^)((?:https:\/\/piazza\.com)?\/redirect\/s3\?[^\s)"'<]+)/gi;

export function fileName(url: string, label: string): string {
  const prefix = new URL(url, "https://piazza.com").searchParams.get("prefix") ?? "";
  const last = decodeURIComponent(prefix.split("/").pop() ?? "");
  return last || label.trim() || "file";
}

export function filesIn(html: string, where: string): FileLink[] {
  const out: FileLink[] = [];
  for (const match of html.matchAll(S3_LINK)) {
    const path = (match[1] ?? match[3] ?? "").replace(/&amp;/g, "&");
    if (!path) continue;
    const url = new URL(path, "https://piazza.com").href;
    if (!out.some((file) => file.url === url)) out.push({ name: fileName(url, match[2] ?? ""), in: where, url });
  }
  return out;
}

/** The followups with their full references: `@59_f1`, `@59_if1`. */
export const followupsOf = (post: Dict): Array<{ ref: string; item: Dict }> => numberedFollowups(post).map(({ ref, item }) => ({ ref: `@${num(post.nr)}_${ref}`, item }));

/** A post that was a question and is a note now keeps its answers; the page draws answers on a question only. */
export const LEFT_OVER = "kept by the site from when this was a question; the page does not draw it now";
/** The answer slots to show: both on a question, elsewhere only one that holds an answer. */
export const showsSlot = (post: Dict, slot: "s_answer" | "i_answer"): boolean => post.type === "question" || dicts(post.children).some((child) => child.type === slot);

/** Every file linked anywhere in the post: the post itself, its answers, its followups and replies. */
export function postFiles(post: Dict): FileLink[] {
  const label = `@${num(post.nr)}`;
  const files: FileLink[] = [...filesIn(str(dict(dicts(post.history)[0]).content), label)];
  for (const child of dicts(post.children)) {
    if (child.type === "s_answer" || child.type === "i_answer") files.push(...filesIn(str(dict(dicts(child.history)[0]).content), `${label} ${child.type === "s_answer" ? "students' answer" : "instructors' answer"}`));
  }
  for (const { ref, item } of followupsOf(post)) {
    files.push(...filesIn(str(item.subject), ref));
    dicts(item.children).filter((child) => child.type === "feedback").forEach((reply, i) => files.push(...filesIn(str(reply.subject), `${ref} reply ${i + 1}`)));
  }
  return files.filter((file, i) => files.findIndex((other) => other.url === file.url) === i);
}

// ---------------------------------------------------------------------------------------------
// What happened on a post, in time order

export interface Happening {
  when: string;
  who: string;
  what: string;
  /** The part it is about: `@12`, `@12_f1`, `instructors' answer`. */
  at: string;
  /** The text it left, as stored. */
  text: string;
  /** The text before it, for an edit whose older version the site keeps. */
  before?: string;
}

const time = (value: unknown): number => Date.parse(String(value)) || 0;

/**
 * Every change and reply the site tells of a post, oldest first. The site's own log (`change_log`)
 * names each new text, answer, followup, reply and merge; the texts come from the versions and the
 * followups. Of an edited followup or reply, or one whose Resolved switch moved, the site keeps only
 * the time of the last change (`updated`), so that is told as such.
 */
export function happenings(post: Dict, ctx: Teller): Happening[] {
  const at = `@${num(post.nr)}`;
  const type = str(post.type, "post");
  const out: Happening[] = [];
  const versionsOf = (item: Dict, name: string, created: string, edited: string, summary: boolean): void => {
    const oldestFirst = dicts(item.history).reverse();
    const textOf = (entry: Dict): string => (summary ? `${str(entry.subject)}\n${str(entry.content)}` : str(entry.content));
    oldestFirst.forEach((entry, i) => {
      const before = oldestFirst[i - 1];
      out.push({ when: str(entry.created), who: byline(entry, ctx), what: i === 0 ? created : edited, at: name, text: textOf(entry), ...(before ? { before: textOf(before) } : {}) });
    });
  };
  versionsOf(post, at, `posted the ${type}`, `edited the ${type}`, true);
  for (const child of dicts(post.children)) {
    if (child.type === "i_answer") versionsOf(child, "instructors' answer", "wrote the instructors' answer", "edited the instructors' answer", false);
    if (child.type === "s_answer") versionsOf(child, "students' answer", "wrote the students' answer", "edited the students' answer", false);
  }
  const changedLater = (item: Dict, ref: string, what: string): void => {
    if (time(item.updated) > time(item.created)) out.push({ when: str(item.updated), who: "(not told)", what, at: ref, text: str(item.subject) });
  };
  for (const { ref, item } of followupsOf(post)) {
    out.push({ when: str(item.created), who: byline(item, ctx), what: "started a followup", at: ref, text: str(item.subject) });
    changedLater(item, ref, "last change of the followup (an edit, or its Resolved switch)");
    let n = 0;
    for (const child of dicts(item.children)) {
      if (child.type === "dupe") out.push({ when: str(child.created), who: byline(child, ctx), what: `merged another post into this ${type} as a duplicate`, at: ref, text: "" });
      if (child.type !== "feedback") continue;
      const name = `${ref} reply ${++n}`;
      out.push({ when: str(child.created), who: byline(child, ctx), what: "replied", at: name, text: str(child.subject) });
      changedLater(child, name, "last edit of the reply");
    }
  }
  // What the log tells beyond the texts: a part that is gone, or a kind of change this tool has no words for.
  const told = (entry: Dict): boolean => {
    const id = str(entry.cid);
    if (id) return dicts(post.children).some((child) => child.id === id || dicts(child.children).some((one) => one.id === id));
    if (entry.type === "dupe") return true;
    return out.some((one) => time(one.when) === time(entry.when) && one.who === byline(entry, ctx));
  };
  for (const entry of dicts(post.change_log)) {
    if (told(entry)) continue;
    const kind = str(entry.type);
    const words = kind === "followup" ? "started a followup that is deleted now" : kind === "feedback" ? "wrote a reply that is deleted now" : `${kind.replace(/_/g, " ")} (the site keeps no text of it)`;
    out.push({ when: str(entry.when), who: byline(entry, ctx), what: words, at, text: "" });
  }
  return out.map((one, i) => ({ one, i })).sort((a, b) => time(a.one.when) - time(b.one.when) || a.i - b.i).map(({ one }) => one);
}

/** The time of the last thing that happened on a post. */
export function lastActivity(post: Dict): string {
  const times: unknown[] = dicts(post.change_log).map((entry) => entry.when);
  const walk = (item: Dict): void => {
    times.push(item.created, ...(item === post ? [] : [item.updated]), ...dicts(item.history).map((entry) => entry.created));
    for (const child of dicts(item.children)) walk(child);
  };
  walk(post);
  const last = Math.max(...times.map(time));
  return last > 0 ? new Date(last).toISOString() : "";
}

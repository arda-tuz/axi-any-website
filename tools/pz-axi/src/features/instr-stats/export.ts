import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join, resolve } from "node:path";
import {
  asOf,
  defineWrite,
  dict,
  fail,
  flagBool,
  flagList,
  flagString,
  formatBytes,
  safeFilename,
  splitExt,
  str,
  strings,
  usage,
  view,
  type Command,
  type Dict,
  type Output,
  type Parsed,
} from "axi-site-kit";
import { foldersIn, folderWords } from "../../folders.ts";
import { inClass, type ClassPage } from "../../class-page.ts";
import { BIN, CLASS_FLAG, classOf, when } from "../../piazza.ts";
import { site } from "../../site.ts";
import { api } from "./api.ts";
import { classPage, needStats } from "./classes.ts";

/**
 * instr-stats-export: Statistics, Export (instructors only; behind the same paid licence as the tab). Each
 * exporter of the page builds `params` from its form and posts `{api, name, nid, params}` as JSON text to
 * /class_statistics_zip, then saves the answer under its Content-Disposition name; Export Poll
 * Participation is a link; Export Class Content is an RPC after which Piazza emails a link. The request of
 * each, as the qa bundle builds it, is in docs/api-notes.md.
 *
 * The kit hands a command the answer of a request as text, so a binary answer (a zip) cannot be kept byte
 * for byte: a text answer (CSV, JSON) is saved, a binary one is refused with the page's way to get it.
 */

interface Exporter {
  /** The block's title on the page. */
  title: string;
  api?: string;
  name?: string;
  /** "Edit which kinds of contributions are included" is offered (the page's showFilter). */
  counts: boolean;
}

const EXPORTERS: Record<string, Exporter> = {
  activity: { title: "Export Activity Breakdown Report", api: "network.export_stats", name: "general", counts: true },
  views: { title: "Export Post Views", api: "network.export_views", name: "view", counts: false },
  folders: { title: "Export Participation by Folder(s)", api: "network.export_stats", name: "folder", counts: true },
  threads: { title: "Export Participation by Thread(s)", api: "network.export_stats", name: "thread", counts: true },
  live: { title: "Export Live Q&A Participation", api: "network.export_stats", name: "live", counts: false },
  "poll-timestamps": { title: "Export Poll Timestamps", api: "network.export_views", name: "poll", counts: false },
  "poll-participation": { title: "Export Poll Participation", counts: false },
};

/** The boxes of "Which types of actions do you want to include in your export", by the word this tool takes. */
const KINDS: Record<string, { key: string; label: string }> = {
  posts: { key: "posts", label: "Posts (questions, notes, polls)" },
  "post-edits": { key: "post_edits", label: "Edits to posts (questions, notes, polls)" },
  answers: { key: "answers", label: "Answers" },
  "answer-edits": { key: "answer_edits", label: "Edits to answers" },
  followups: { key: "followups", label: "Followups" },
  "followup-replies": { key: "followup_replies", label: "Replies to followups" },
  "instructor-endorsed-posts": { key: "inst_good", label: "Instructor endorsements received on: Question / Note" },
  "instructor-endorsed-answers": { key: "inst_good_answer", label: "Instructor endorsements received on: Answer" },
  "instructor-endorsed-followups": { key: "inst_good_followup", label: "Instructor endorsements received on: Followup" },
  "student-endorsed-posts": { key: "stud_good", label: "Student endorsements received on: Question / Note" },
  "student-endorsed-answers": { key: "stud_good_answer", label: "Student endorsements received on: Answer" },
  "student-endorsed-followups": { key: "stud_good_followup", label: "Student endorsements received on: Followup" },
  "my-endorsed-posts": { key: "me_good", label: "Your endorsements given on: Question / Note" },
  "my-endorsed-answers": { key: "me_good_answer", label: "Your endorsements given on: Answer" },
  "my-endorsed-followups": { key: "me_good_followup", label: "Your endorsements given on: Followup" },
  views: { key: "views", label: "Post views" },
  // The page's "Poll votes" box toggles a key named `include` (not `votes`, which stays false): sent as the page sends it.
  "poll-votes": { key: "include", label: "Poll votes" },
  upvotes: { key: "upvotes", label: "Live Q&A upvotes" },
};

/** The page's saved export options before anyone edits them (`exportOptions`); days_online has no box. */
const DEFAULT_INCLUDE: Record<string, boolean> = {
  posts: true,
  post_edits: false,
  answers: true,
  answer_edits: true,
  followups: true,
  followup_replies: true,
  inst_good: false,
  inst_good_answer: false,
  inst_good_followup: false,
  stud_good: false,
  stud_good_answer: false,
  stud_good_followup: false,
  me_good: false,
  me_good_answer: false,
  me_good_followup: false,
  views: false,
  votes: false,
  upvotes: false,
  days_online: true,
};

/** The selection `--count` asks for, as the page sends it after "Save" in its box. */
function includeOf(parsed: Parsed, exporter: Exporter): Record<string, boolean> {
  const asked = flagList(parsed, "count");
  if (!asked.length) return { ...DEFAULT_INCLUDE };
  if (!exporter.counts) usage(`--count is for activity, folders and threads: the page offers "Edit which kinds of contributions are included" only there`);
  const unknown = asked.filter((word) => !KINDS[word]);
  if (unknown.length) usage(`--count does not know ${unknown.join(", ")}: it takes ${Object.keys(KINDS).join(", ")}`);
  const include: Record<string, boolean> = Object.fromEntries(Object.keys(DEFAULT_INCLUDE).map((key) => [key, key === "days_online"]));
  for (const word of asked) include[(KINDS[word] as { key: string }).key] = true;
  return include;
}

const pad = (n: number): string => String(n).padStart(2, "0");

/** A day and an hour of this computer's clock, as the page's date picker and hourly time menu give them. */
function moment(text: string | undefined, flag: string): { date: string; time?: number; ms: number } | undefined {
  if (text === undefined) return undefined;
  const m = /^(\d{4})-(\d{2})-(\d{2})(?:[T ](\d{2}):(\d{2}))?$/.exec(text.trim());
  if (!m) usage(`--${flag} takes a day, YYYY-MM-DD, or a day and an hour, YYYY-MM-DDTHH:00 (this computer's time, as the page's date range)`);
  const [, y, mo, d, h, mi] = m;
  const midnight = new Date(Number(y), Number(mo) - 1, Number(d));
  if (midnight.getMonth() !== Number(mo) - 1 || midnight.getDate() !== Number(d)) usage(`--${flag} ${text} is not a day of the calendar`);
  if (mi !== undefined && mi !== "00") usage(`--${flag} takes whole hours (the page's time menu offers 12:00 am to 11:00 pm, hour by hour), not ${h}:${mi}`);
  const minutes = h === undefined ? 0 : Number(h) * 60;
  if (minutes >= 24 * 60) usage(`--${flag} takes an hour from 00 to 23, not ${h}`);
  return { date: `${pad(midnight.getMonth() + 1)}/${pad(midnight.getDate())}/${midnight.getFullYear()}`, ...(minutes ? { time: minutes } : {}), ms: midnight.getTime() + minutes * 60_000 };
}

/** The Live Q&A sessions of the class, as the page lists them for the Live Q&A export ("YYYY-MM-DD HH:MM:SS" of the start, UTC). */
function sessionsOf(page: ClassPage): Map<string, string> {
  const sessions = dict(dict(page.prefetch.live).sessions);
  return new Map(
    Object.values(sessions)
      .map(dict)
      .map((one) => [str(one.id), new Date(str(one.start)).toISOString().replace("T", " ").split(".")[0] ?? ""] as [string, string]),
  );
}

/** The class's folders in the page's order: the feed's instructor folders, else the class's folder list. */
function foldersOf(page: ClassPage): string[] {
  const fromFeed = strings(dict(page.prefetch.tags).instructor);
  return fromFeed.length ? fromFeed : strings(page.network.folders);
}

const TEXTUAL = /^(text\/|application\/(json|csv|xml|javascript)|[^;]*\+(json|xml))/i;

/** A free name in the folder, as a browser names a second download: "report (1).csv". The same file again is `exists`. */
function freeName(dir: string, name: string, text: string): { path: string; exists: boolean } {
  const [base, ext] = splitExt(name);
  for (let n = 0; ; n++) {
    const path = join(dir, n === 0 ? name : `${base} (${n})${ext}`);
    if (!existsSync(path)) return { path, exists: false };
    if (readFileSync(path, "utf8") === text) return { path, exists: true };
  }
}

/** Save a text answer under its Content-Disposition name; refuse a binary one (the kit hands over text only). */
function save(nid: string, exporter: Exporter, outDir: string, response: { status: number; contentType: string; headers: Record<string, string>; text: string }, fallback: string): Output {
  const disposition = /filename\*?=(?:UTF-8'')?"?([^";]+)"?/i.exec(response.headers["content-disposition"] ?? "");
  const name = safeFilename(decodeURIComponent(disposition?.[1] ?? fallback), fallback);
  if (!TEXTUAL.test(response.contentType)) {
    fail(site.errorCode, `the ${exporter.title} of class ${nid} came back as a binary file (${response.contentType || "no content type"}, "${name}"); this tool keeps only text answers of this request, so nothing was saved`, [`Export it on the page: Statistics, Export, ${exporter.title}`], {
      retry: "no: the same request gives the same file",
    });
  }
  try {
    mkdirSync(outDir, { recursive: true });
  } catch (error) {
    fail("IO_ERROR", `cannot make the folder ${outDir}: ${(error as Error).message}`, ["Check the path and try again"]);
  }
  const spot = freeName(outDir, name, response.text);
  if (!spot.exists) {
    try {
      writeFileSync(spot.path, response.text, { flag: "wx", mode: 0o644 });
    } catch (error) {
      fail("IO_ERROR", `cannot write ${spot.path}: ${(error as Error).message}`, ["Check the folder and try again"]);
    }
  }
  const lines = response.text.split(/\r?\n/).filter((line) => line.trim());
  return {
    result: spot.exists ? "already exported: the same file is in the folder (no-op)" : "saved",
    file: spot.path,
    size: formatBytes(Buffer.byteLength(response.text)),
    ...(lines.length ? { first_line: lines[0], lines: lines.length } : { lines: 0 }),
  };
}

export const WHATS = Object.keys(EXPORTERS);

export const exportCmd: Command = {
  spec: {
    path: "instr-stats export",
    summary:
      "Statistics, Export (instructors): one export of the tab as a file: activity (Activity Breakdown Report), views (Post Views), folders (Participation by Folder(s)), threads (Participation by Thread(s)), live (Live Q&A Participation), poll-timestamps, poll-participation; `export-class` is Export Class Content",
    positionals: [{ name: "what", desc: `Which export: ${WHATS.join(", ")}`, required: true }],
    flags: [
      CLASS_FLAG,
      { name: "from", type: "string", value: "<day>", desc: "Start of the date range: YYYY-MM-DD, or YYYY-MM-DDTHH:00 for an hour (this computer's time zone, which is sent with it, as the page does); default: no start" },
      { name: "to", type: "string", value: "<day>", desc: "End of the date range, the same way; default: no end" },
      { name: "count", type: "list", value: "<kinds>", desc: `activity, folders, threads: exactly these kinds of contributions (the page's box); default: the page's (posts, answers, answer-edits, followups, followup-replies). Kinds: ${Object.keys(KINDS).join(", ")}` },
      { name: "tally", type: "string", value: "<how>", choices: ["separate", "tally"], desc: "Export contribution and action counts as separate columns (the default) or tally all actions" },
      { name: "folders", type: "list", value: "<names>", desc: "folders: the folders to export (Select Folder(s))" },
      { name: "all-folders", type: "boolean", desc: "folders: Select all folders" },
      { name: "posts", type: "list", value: "<numbers>", desc: "threads: posts by number (@42 or 42)" },
      { name: "subjects", type: "repeat", value: "<text>", desc: "threads: posts by subject, a part of it is enough (repeat the flag for more)" },
      { name: "sessions", type: "list", value: "<ids>", desc: "live: the Live Q&A sessions to export (their ids, as the error lists them when none is named)" },
      { name: "out", type: "string", value: "<folder>", desc: "Folder to save the file in (default: the current folder); a file is never overwritten" },
      { name: "dry-run", type: "boolean", desc: "Read the class and print the exact request of the export; send nothing else" },
    ],
    examples: [`${BIN} instr-stats export activity --from 2026-12-01 --to 2026-12-15 --out ./stats`, `${BIN} instr-stats export threads --posts @12,@15 --dry-run`, `${BIN} instr-stats export live --sessions l0`],
    notes: [
      "Two requests: the class page (the licence, the folders, the sessions), then the export; nothing on the site changes",
      "The page posts the export as JSON text to /class_statistics_zip and saves the file the site answers. This tool saves a text answer (CSV, JSON); a binary one (a zip) it refuses, since it keeps the answers of this request as text only: export that one on the page",
      "Statistics are a paid feature: a class whose licence lacks them is refused after the class page, as the page draws only its notice",
    ],
  },
  run: async (parsed) => {
    const what = parsed.positionals[0] ?? "";
    const exporter = EXPORTERS[what];
    if (!exporter) usage(`instr-stats export takes one of ${WHATS.join(", ")}, not "${what}"`);
    const nid = classOf(parsed).value;
    const dry = flagBool(parsed, "dry-run");
    const outDir = resolve(flagString(parsed, "out") ?? ".");
    const only = (flags: string[], who: string): void => {
      for (const flag of flags) {
        const value = parsed.flags[flag];
        if (value !== undefined && value !== false && !(Array.isArray(value) && value.length === 0)) usage(`--${flag} is for ${who}, not for ${what}`);
      }
    };
    if (what !== "folders") only(["folders", "all-folders"], "folders");
    if (what !== "threads") only(["posts", "subjects"], "threads");
    if (what !== "live") only(["sessions"], "live");
    if (what === "poll-participation") only(["from", "to", "count", "tally"], "the exports with a form (the poll participation export is a plain link)");
    const from = moment(flagString(parsed, "from"), "from");
    const to = moment(flagString(parsed, "to"), "to");
    if (from && to && from.ms > to.ms) usage(`--from (${flagString(parsed, "from")}) is after --to (${flagString(parsed, "to")})`);
    const include = includeOf(parsed, exporter);

    const page = await classPage(parsed, false, "class-extra stats");
    needStats(page, parsed);
    const here = inClass(parsed);

    if (what === "poll-participation") {
      // The page's link: today's day as "Dec-22" (its moment().format("MMM-DD")).
      const now = new Date();
      const dayText = `${now.toLocaleString("en-US", { month: "short" })}-${pad(now.getDate())}`;
      const input = { path: { nid }, query: { day: dayText } };
      if (dry) return { dry_run: "nothing was sent", target: `class ${nid}: Statistics, Export, ${exporter.title} (day ${dayText})`, would_send: await api.client().plan("instr-stats-poll-participation", input) };
      const { response } = await api.client().exchange("instr-stats-poll-participation", input);
      return { view: view(`${exporter.title} of class ${nid}`, `day ${dayText}`), as_of: asOf(), ...save(nid, exporter, outDir, response, `poll-participation-${nid}.csv`), help: [`Run \`${BIN} instr-stats stats${here}\` for the Statistics tab`] };
    }

    const params: Dict = { nid, export_type: "once", tally_type: flagString(parsed, "tally") === "tally" ? "sum" : "unique", timezone: Intl.DateTimeFormat().resolvedOptions().timeZone, include };
    if (from) Object.assign(params, { export_from_date: from.date, ...(from.time ? { export_from_time: from.time } : {}), export_from: from.ms });
    if (to) Object.assign(params, { export_to_date: to.date, ...(to.time ? { export_to_time: to.time } : {}), export_to: to.ms });
    let scope = "";
    if (what === "folders") {
      const all = foldersOf(page);
      const asked = flagList(parsed, "folders");
      if (flagBool(parsed, "all-folders")) {
        if (asked.length) usage("--all-folders and --folders together: give one");
        Object.assign(params, { all_folders: true, folders: all });
        scope = "all folders";
      } else {
        if (!asked.length) usage("name the folders with --folders <names>, or give --all-folders", [`The folders of class ${nid}: ${folderWords(all) || "none"}`]);
        const named = foldersIn(all, asked, nid);
        params.folders = named;
        scope = `folders ${folderWords(named)}`;
      }
    }
    if (what === "threads") {
      // The page keeps the digits of what is typed ("@42" is 42) and each subject as typed, without repeats.
      const nrs = [...new Set(flagList(parsed, "posts").map((one) => one.trim().replace(/@/g, "").replace(/[^\d]/g, "")).filter(Boolean))];
      const subjects = [...new Set(flagList(parsed, "subjects").map((one) => one.trim()).filter(Boolean))];
      if (!nrs.length && !subjects.length) usage("name the posts with --posts <numbers> or --subjects <text>, as the page's Add post and Add subject do");
      Object.assign(params, { post_nrs: nrs, subjects });
      scope = [nrs.length ? `posts ${nrs.map((n) => `@${n}`).join(", ")}` : "", subjects.length ? `subjects ${subjects.map((s) => `"${s}"`).join(", ")}` : ""].filter(Boolean).join("; ");
    }
    if (what === "live") {
      const known = sessionsOf(page);
      if (!known.size) fail("NOT_FOUND", `class ${nid} has had no Live Q&A session: the page offers the Live Q&A export only for a class with sessions`, [`Run \`${BIN} instr-live${here}\` for Live Q&A`]);
      const list = [...known].map(([id, start]) => `${id} (started ${start} UTC)`).join(", ");
      const asked = [...new Set(flagList(parsed, "sessions"))];
      if (!asked.length) usage("name the sessions with --sessions <ids>", [`The sessions of class ${nid}: ${list}`]);
      const unknown = asked.filter((id) => !known.has(id));
      if (unknown.length) usage(`class ${nid} has no Live Q&A session ${unknown.join(", ")}`, [`Its sessions: ${list}`]);
      Object.assign(params, { live_map: Object.fromEntries(asked.map((id) => [id, known.get(id) ?? ""])), live: asked });
      scope = `sessions ${asked.join(", ")}`;
    }
    const body = { api: exporter.api, name: exporter.name, nid, params };
    const head = view(`${exporter.title} of class ${nid}`, [scope, from || to ? `from ${from ? when(from.ms) : "the start"} to ${to ? when(to.ms) : "now"}` : "the whole term"].filter(Boolean).join("; "));
    if (dry) return { dry_run: "nothing was sent", target: `class ${nid}: Statistics, Export, ${exporter.title}${scope ? ` (${scope})` : ""}`, would_send: await api.client().plan("instr-stats-export", { body }) };
    const { response } = await api.client().exchange("instr-stats-export", { body });
    return { view: head, as_of: asOf(), ...save(nid, exporter, outDir, response, `${exporter.name}-${nid}.csv`), help: [`Run \`${BIN} instr-stats stats${here}\` for the Statistics tab`] };
  },
};

export const exportClass = defineWrite(api, {
  spec: {
    path: "instr-stats export-class",
    summary: "Statistics, Export, Export Class Content (instructors): the whole class content in CSV and JSON files; Piazza emails the account a link to the export",
    flags: [CLASS_FLAG],
    examples: [`${BIN} instr-stats export-class --dry-run`, `${BIN} instr-stats export-class --class <id>`],
    notes: [
      "Two requests: the class page (the licence, the account's address), then network.export_class {nid}; the page shows \"Export started. A link to the export file will be sent to your email: <address>\"",
      "It sends an email to the account. Statistics are a paid feature: a class whose licence lacks them is refused after the class page",
    ],
  },
  noDiff: "it orders an export that comes by email, and nothing in the class changes",
  plan: async (parsed) => {
    const page = await classPage(parsed, false, "class-extra stats");
    needStats(page, parsed);
    const email = str(page.user.email);
    return {
      target: `class ${page.nid}: Statistics, Export, Export Class Content`,
      effect: `start the export of all class content (CSV and JSON files); Piazza emails a link to the file to ${email || "the account's address"}`,
      operation: "instr-stats-export-class",
      input: { body: { nid: page.nid } },
      done: `started the export of class ${page.nid}: "Export started. A link to the export file will be sent to your email: ${email}"`,
      sets: { export: "started", link_to: email },
      help: [`Run \`${BIN} instr-stats stats${inClass(parsed)}\` for the Statistics tab`],
    };
  },
});

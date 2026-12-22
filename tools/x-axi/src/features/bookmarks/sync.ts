import { appendFileSync, existsSync, mkdirSync, readFileSync, renameSync, writeFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { asOf, downloadAll, flagBool, flagString, isAxiError, mapLimit, plural, readJson, saveDefault, savedDefault, str, view, writeJsonAtomic, type Command, type Dict, type Output } from "axi-site-kit";
import { flat, when } from "../../format.ts";
import { variables } from "../../graphql.ts";
import { pause } from "../../pace.ts";
import { filesOf, quoteOf, wholeRow } from "../../post.ts";
import { site } from "../../site.ts";
import { postsIn, savedAt, type Place } from "../../timeline.ts";
import { walk } from "../../walk.ts";
import { whole as wholeRows } from "../../whole.ts";
import { api } from "./api.ts";
import { lookUp, pickFolder, readFolders, type Folder } from "./folders.ts";

/**
 * A copy of the bookmarks in a local folder, brought up to date with as few requests as possible. X gives every list newest
 * first, so a run reads from the top until it meets rows that it knows in the order it knows them; the rest is as it was.
 */
const BIN = "x-axi";
const NAME = "bookmarks-copy";
const ROWS = "bookmarks.jsonl";
const PAGES = "bookmarks.md";
const REMOVED = "removed.jsonl";
const STATE = ".sync.json";
const SHOWN = 40;

/** One list as far as it was read. `gap`: below the first `at` rows some are missing, because X stopped the read there. */
interface Kept {
  ids: string[];
  gap?: { at: number; after: string } | undefined;
  /** A second gap opened before the first was closed: only a whole read puts it right. */
  torn?: boolean | undefined;
}
interface State {
  whole_at: string;
  all?: Kept | undefined;
  folders: Record<string, Kept & { name: string }>;
}
interface Bookmark {
  id: string;
  url: string;
  by: string;
  /** When the post was written, and when it was bookmarked; "-" for a post that stands in a folder only. */
  at: string;
  saved: string;
  /** null: in none of the folders read so far, and some are not read to their end yet. */
  folders: string[] | null;
  text: string;
  attached: string;
  /** Files on this computer, with `--media`. */
  files?: string[];
}
/** Why a read ended early. `limit`: X allows no more of these for now, so the next list need not ask. */
interface Why {
  text: string;
  limit: boolean;
}
type Read = (after: string | undefined) => Promise<{ rows: Place[]; next?: string | undefined }>;

/** Rows known in the order they are known: one alone can be an old bookmark that was made anew. */
const TOGETHER = 3;
function meets(rows: Place[], old: string[]): boolean {
  const last = rows.slice(-TOGETHER).map((row) => old.indexOf(row.id));
  return last.every((at, i) => at >= 0 && (i === 0 || at > (last[i - 1] as number))) && last.length === Math.min(TOGETHER, old.length);
}

/** Reads on from a place until the rows of `old` begin, the list ends, or X stops. */
async function readUntil(read: Read, old: string[], after?: string): Promise<{ rows: Place[]; met: boolean; next?: string | undefined; why?: Why }> {
  const rows: Place[] = [];
  for (let next = after; ; ) {
    try {
      const page = await read(next);
      rows.push(...page.rows);
      next = page.next;
    } catch (error) {
      if (!isAxiError(error) || error.code === "AUTH_REQUIRED") throw error;
      // The place where an earlier run stopped is gone: `bring` reads the list again.
      if (error.code === site.errorCode && after !== undefined && !rows.length) throw error;
      // Whatever it is, what was read stays: one list that fails does not cost the others.
      return { rows, met: false, next, why: { text: [error.message, ...error.suggestions].join(". "), limit: error.code === "RATE_LIMITED" } };
    }
    if (old.length && meets(rows, old)) return { rows, met: true };
    if (next === undefined) return { rows, met: false };
    await pause();
  }
}
const joined = (rows: Place[], old: string[]): string[] => [...new Set([...rows.map((row) => row.id), ...old])];

/** A list brought up to date: the new state, the rows that X sent, and why it is not done, if it is not. */
async function bring(read: Read, given: Kept | undefined, whole: boolean): Promise<{ kept: Kept; rows: Place[]; why?: Why | undefined }> {
  const old = given && !given.torn ? given : { ids: given?.ids ?? [] };
  const top = await readUntil(read, whole || given?.torn ? [] : old.ids.slice(0, old.gap?.at));
  if (top.why) {
    // Nothing new was read: everything is as it was.
    if (!top.rows.length) return { kept: given ?? { ids: [] }, rows: [], why: top.why };
    return { kept: { ids: joined(top.rows, old.ids), gap: { at: new Set(top.rows.map((row) => row.id)).size, after: top.next as string }, ...(old.gap ? { torn: true } : {}) }, rows: top.rows, why: top.why };
  }
  if (!top.met) return { kept: { ids: joined(top.rows, []) }, rows: top.rows };
  const ids = joined(top.rows, old.ids.slice(old.ids.indexOf(top.rows.at(-1)?.id ?? "") + 1));
  if (!old.gap) return { kept: { ids }, rows: top.rows };
  const at = old.gap.at + ids.length - old.ids.length;
  const below = await readUntil(read, ids.slice(at), old.gap.after).catch((error: unknown) => {
    // A place in a list of X does not live for ever.
    if (!isAxiError(error) || error.code === "AUTH_REQUIRED") throw error;
    return undefined;
  });
  if (!below) return bring(read, given, true);
  const [above, rest] = [ids.slice(0, at), ids.slice(at)];
  const rows = [...top.rows, ...below.rows];
  if (below.why) {
    const reached = joined(below.rows, []).filter((id) => !above.includes(id));
    return { kept: { ids: [...new Set([...above, ...reached, ...rest])], gap: { at: at + reached.length, after: below.next as string } }, rows, why: below.why };
  }
  return { kept: { ids: [...new Set([...above, ...below.rows.map((row) => row.id), ...(below.met ? rest.slice(rest.indexOf(below.rows.at(-1)?.id ?? "") + 1) : [])])] }, rows };
}

const pageOf = (list: string, ask: (cursor: string | null) => Promise<unknown>): Read => (after) => walk({ list, limit: undefined, after, items: postsIn, ask });
const readAll = (first: number): Read => pageOf("bookmarks all", (cursor) => api.call("bookmarks-list", { body: variables("BookmarkTimeline", { count: cursor === null ? first : 100, cursor }) }));
const readFolder = (id: string): Read => pageOf(`bookmarks ${id}`, (cursor) => api.call("bookmarks-folder", { body: variables("bookmarkCollectionQuery", { bookmarkCollectionId: id, count: 20, cursor }) }));

const linesOf = (path: string): Bookmark[] => (existsSync(path) ? readFileSync(path, "utf8").split("\n").filter(Boolean).map((line) => JSON.parse(line) as Bookmark) : []);
const write = (path: string, text: string): void => {
  writeFileSync(`${path}.tmp`, text);
  renameSync(`${path}.tmp`, path);
};
const asJson = (rows: Bookmark[]): string => rows.map((row) => `${JSON.stringify(row)}\n`).join("");
const asPage = (rows: Bookmark[], open: string[]): string =>
  `# ${plural(rows.length, "bookmark")} on X, the last one saved first\n\nCopied ${asOf()}. The same rows for a program: ${ROWS}\n${open.length ? `\nNot read to the end yet: the folders ${open.join(", ")}. A bookmark marked "folder not known yet" can be in one of them.\n` : ""}${rows
    .map((row) => `\n## ${row.by}, ${row.at}\n\n${row.text}\n${row.attached === "-" ? "" : `\nAttached: ${row.attached}\n`}${row.files?.length ? `\n${row.files.map((file) => (/\.(jpg|png|gif|webp)$/.test(file) ? `![](${file})` : `[${file}](${file})`)).join("\n")}\n` : ""}\nSaved ${row.saved}${row.folders === null ? ", folder not known yet" : row.folders.length ? `, in ${row.folders.join(", ")}` : ""}. ${row.url}\n`)
    .join("")}`;

/** The files of a post and of what it quotes; where X left a video's file out of the list, the post itself has it. */
async function mediaOf(post: Dict): Promise<Array<{ id: string; source: string; path: string }>> {
  const out: Array<{ id: string; source: string; path: string }> = [];
  for (let at: Dict | undefined = post; at; at = quoteOf(at)?.post) {
    let files = filesOf(at);
    if (files.some((file) => file.url === "-")) {
      const itself = (await lookUp(str(at.rest_id))).post;
      if (itself) files = filesOf(itself);
    }
    out.push(...files.filter((file) => file.url !== "-").map((file) => ({ id: `${file.post}-${file.n}`, source: file.url, path: `media/${file.post}-${file.n}.${file.ext}` })));
  }
  return out;
}

export const sync: Command = {
  spec: {
    path: "bookmarks sync",
    screen: { none: "it brings a copy on this computer up to date; the bookmarks themselves are `bookmarks list`" },
    summary: "Bring a local copy of the bookmarks and their folders up to date: only what is new is read",
    flags: [
      { name: "out", type: "string", value: "<folder>", desc: "Where the copy is (default: the folder of the last sync, at first ./x-bookmarks)" },
      { name: "folder", type: "string", value: "<name>", desc: "Only this bookmark folder" },
      { name: "media", type: "boolean", desc: "Also save the pictures and videos of the bookmarks read in this run, in best quality" },
      { name: "whole", type: "boolean", desc: "Read everything again: also finds what was removed far down (about 2 s per 100 bookmarks, and 20 per request in folders)" },
    ],
    notes: [
      `The copy: ${ROWS} (a line of JSON per bookmark: id, url, by, at, saved, folders, text, attached), ${PAGES} (the same to read), ${REMOVED} (what is no longer bookmarked). Nothing in the texts is cut. \`folders: null\` means not known yet: some folder is not read to its end`,
      "X allows 50 folder reads in 15 minutes, 20 posts each. When that is used up, the copy says what is missing, and the next run goes on there",
    ],
    examples: [`${BIN} bookmarks sync`, `${BIN} bookmarks sync --out ./x-bookmarks --media`, `${BIN} bookmarks sync --folder "To Read"`],
  },
  run: async (parsed) => {
    const out = resolve(flagString(parsed, "out") ?? savedDefault(site, NAME)?.value ?? "x-bookmarks");
    const whole = flagBool(parsed, "whole");
    const named = flagString(parsed, "folder");
    const state: State = readJson<State>(join(out, STATE)) ?? { whole_at: "", folders: {} };
    const known = new Map(linesOf(join(out, ROWS)).map((row) => [row.id, row]));
    const listed = readFolders();
    const one = named === undefined ? undefined : pickFolder(await listed, named);
    /** Why X stopped, and the lists it stopped. */
    const unfinished = new Map<string, string[]>();
    const stopped = (why: Why | undefined, name: string): void => {
      if (!why) return;
      unfinished.set(why.text, [...(unfinished.get(why.text) ?? []), name]);
      if (!why.limit) process.exitCode = 1;
    };
    /** Folders that were not read to their end before: what turns up in them was there all along. */
    const filling = new Set<string>();
    const seen = new Map<string, Place>();
    const saved = new Map<string, string>();

    const main = async (): Promise<void> => {
      if (one) return;
      const { kept, rows, why } = await bring(readAll(state.all && !whole ? 20 : 100), state.all, whole);
      stopped(why, `all bookmarks (${kept.ids.length} known)`);
      if (why && !state.all && !rows.length) return;
      state.all = kept;
      for (const row of rows) {
        seen.set(row.id, row);
        saved.set(row.id, when(savedAt(row.entry)));
      }
    };
    const inFolders = async (): Promise<Folder[]> => {
      const all = await listed;
      let refusal: Why | undefined;
      await mapLimit(one ? [one] : all, 4, async (folder) => {
        const before = state.folders[folder.id];
        if (!before || before.gap || before.torn) filling.add(folder.name);
        // All folders share one limit: the first refusal speaks for the rest.
        if (refusal) return stopped(refusal, `folder ${folder.name} (${before?.ids.length ?? 0} known)`);
        const { kept, rows, why } = await bring(readFolder(folder.id), before, whole);
        if (why?.limit) refusal = why;
        stopped(why, `folder ${folder.name} (${kept.ids.length} known)`);
        // Never read yet is not the same as empty.
        if (why && !before && !rows.length) return;
        state.folders[folder.id] = { ...kept, name: folder.name };
        for (const row of rows) if (!seen.has(row.id)) seen.set(row.id, row);
      });
      return all;
    };
    const [, folders] = await Promise.all([main(), inFolders()]);
    for (const id of Object.keys(state.folders)) if (!folders.some((folder) => folder.id === id)) delete state.folders[id];

    const holding = new Map<string, string[]>();
    for (const folder of folders) for (const id of state.folders[folder.id]?.ids ?? []) holding.set(id, [...(holding.get(id) ?? []), folder.name]);
    const open = folders.filter(({ id }) => !state.folders[id] || state.folders[id].gap || state.folders[id].torn).map((folder) => folder.name);
    const ids = [...new Set([...(state.all?.ids ?? []), ...holding.keys(), ...(state.all ? [] : known.keys())])];
    const fresh = new Map((await wholeRows([...seen.values()])).map((row) => [row.id, row.post]));
    const media = flagBool(parsed, "media") ? (await mapLimit([...fresh.values()].filter((post) => post !== undefined), 4, async (post) => ({ id: str(post.rest_id), files: await mediaOf(post) }))) : [];
    const downloads = media.flatMap(({ files }) => files);
    mkdirSync(out, { recursive: true });
    const { rows: files } = downloads.length ? await downloadAll(api.client(), [...new Map(downloads.map((file) => [file.id, file])).values()], out) : { rows: [] };
    const there = new Set(files.filter((file) => file.status !== "failed").map((file) => file.id));
    const filed = new Map(media.map(({ id, files: own }) => [id, own.filter((file) => there.has(file.id)).map((file) => file.path)]));

    const rows = ids.map((id): Bookmark => {
      const before = known.get(id);
      const post = fresh.get(id);
      const row = post && (wholeRow(post) as { by: string; at: string; text: string; attached: string });
      const own = filed.get(id)?.length ? filed.get(id) : before?.files;
      return {
        id,
        url: `https://x.com/i/status/${id}`,
        by: row?.by ?? before?.by ?? "-",
        at: row?.at ?? before?.at ?? "-",
        saved: saved.get(id) ?? before?.saved ?? "-",
        folders: holding.get(id) ?? (open.length ? null : []),
        text: row?.text ?? before?.text ?? "(X does not show this post: deleted, protected or withheld)",
        attached: row?.attached ?? before?.attached ?? "-",
        ...(own ? { files: own } : {}),
      };
    });
    const added = rows.filter((row) => !known.has(row.id));
    const left = new Set(ids);
    const gone = [...known.values()].filter((row) => !left.has(row.id));
    const differ = (row: Bookmark): string[] => {
      const old = known.get(row.id);
      const [now, before] = [row.folders ?? [], (old ? old.folders : row.folders) ?? []];
      return [...now.filter((name) => !before.includes(name)), ...before.filter((name) => !now.includes(name))];
    };
    const refiled = rows.filter((row) => differ(row).some((name) => !filling.has(name)));
    const placed = rows.filter((row) => differ(row).length).length - refiled.length;
    if (!one && !unfinished.size && (whole || !state.whole_at)) state.whole_at = new Date().toISOString();
    // What was removed is written first and the state last: a run that is cut off in between is only done again.
    if (gone.length) appendFileSync(join(out, REMOVED), asJson(gone));
    write(join(out, ROWS), asJson(rows));
    write(join(out, PAGES), asPage(rows, open));
    writeJsonAtomic(join(out, STATE), state, 0o644);
    saveDefault(site, NAME, out);

    const failed = files.filter((file) => file.status === "failed");
    if (failed.length) process.exitCode = 1;
    const short = (row: Bookmark): Output => ({ id: row.id, by: row.by, folders: row.folders === null ? "not known yet" : row.folders.join(", ") || "-", text: flat(row.text, 140) });
    return {
      view: view(one ? `local copy of the bookmark folder ${one.name}` : "local copy of all bookmarks and their folders"),
      as_of: asOf(),
      result: `${added.length} new, ${gone.length} removed, ${refiled.length} in other folders than before${placed ? `, ${placed} whose folder is known only now` : ""}; ${plural(rows.length, "bookmark")} in the copy`,
      folder: out,
      ...(unfinished.size ? { not_finished: [...unfinished].map(([why, names]) => `${names.join(", ")}: ${why}. Until these are read, a bookmark that is in no other folder has \`folders: null\` in the copy, which means not known yet`) } : {}),
      ...(files.length ? { media: `${files.length - failed.length} of ${plural(files.length, "file")} in ${join(out, "media")}` } : {}),
      ...(failed.length ? { failed: failed.map((file) => `${file.id}: ${file.detail ?? "-"}`) } : {}),
      new: added.length ? added.slice(0, SHOWN).map(short) : "0 new bookmarks",
      ...(added.length > SHOWN ? { new_left_out: `${added.length - SHOWN} more: they are in ${ROWS} in this order` } : {}),
      ...(refiled.length ? { moved: refiled.slice(0, SHOWN).map(short) } : {}),
      ...(gone.length ? { removed: gone.slice(0, SHOWN).map(short) } : {}),
      help: [
        ...(unfinished.size ? [`Run \`${BIN} bookmarks sync${one ? ` --folder ${JSON.stringify(one.name)}` : ""}\` again later: it goes on where X stopped`] : []),
        `Search the copy with \`grep -i <word> ${join(out, ROWS)}\`, or read ${join(out, PAGES)}`,
        ...(state.whole_at ? [`Removals far down the list are found with --whole, last done ${state.whole_at.slice(0, 10)}`] : []),
      ],
    };
  },
};

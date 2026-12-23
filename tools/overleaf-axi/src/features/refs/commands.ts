import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { dict, dicts, fail, flagList, flagString, isAxiError, list as items, mapLimit, moves, oneLine, plural, str, usage, view, type Command, type Dict, type Group, type Output, type State } from "axi-site-kit";
import { BIB_COLUMNS, bibRow, bibState, changedEntry, entriesOf, printBibtex, readBibtex, rewriteEntry, SAME, withoutPreamble, type BibEntry } from "../../bib.ts";
import { api as shared } from "../../api.ts";
import { defineChange } from "../../change.ts";
import { BIN, pageOf, word } from "../../format.ts";
import { plain } from "../../plain.ts";
import { idIn, loadProject, ofProject, openRoom, PROJECT, textOf } from "../../refs.ts";
import { beyond, difference, near, type Doc, type Room } from "../../room.ts";
import { defineRows } from "../../rows.ts";
import { loadLibrary, pickEntries } from "../library/entries.ts";
import { api, both } from "./api.ts";

async function load(project: string, search?: string): Promise<Dict[]> {
  const rows: Dict[] = [];
  let cursor = "";
  do {
    const page = dict(await api.call("refs-list", { path: { project }, query: { ...(search ? { search } : {}), ...(cursor ? { cursor } : {}) } }));
    rows.push(...dicts(page.items));
    cursor = str(page.nextCursor);
  } while (cursor);
  return rows;
}
const projectId = async (given = ""): Promise<string> => idIn(given) ?? (await loadProject(given)).id;

const list = defineRows(
  { path: "refs list", summary: "The entries of a project's bibliography, from all its .bib files", name: "entries", noun: "entry", nouns: "entries", key: "key", columns: [...BIB_COLUMNS.columns, "file"], more: BIB_COLUMNS.more, positionals: [PROJECT], flags: [{ name: "search", type: "string", value: "<words>", desc: "Only those with these words in key, title, author, ..." }], examples: [`${BIN} refs list "My paper" --search attention`], notes: ["After a change of a .bib file Overleaf needs a moment until it is in this list"] },
  async (parsed, full) => {
    const search = flagString(parsed, "search");
    const { id, answer } = await ofProject(parsed.positionals[0] ?? "", (key) => load(key, search));
    return { view: view(`the bibliography of project ${id}${search ? `, with '${search}'` : ""}`, "by file"), rows: answer.map((one) => ({ ...bibRow(one, full), file: str(one.pathname) })), page: pageOf(id), tabs: `your own library: \`${BIN} library list\`, files: \`${BIN} files tree ${id}\``, open: `${BIN} refs view ${id} <key>`, command: `${BIN} refs list ${id}${search ? ` --search ${word(search)}` : ""}`, ...(search ? { emptyScope: `with '${search}'` } : {}), help: [`Add one: \`${BIN} refs add ${id} --bibtex '@article{...}'\``, "Cite it in the text as \\cite{<key>}"] };
  },
);
const KEY = { name: "key", desc: "The citation key, as in \\cite{key}", required: true };
const KEYS = { ...KEY, variadic: true };
const FILE = { name: "file", type: "string" as const, value: "<path>", desc: "The .bib file, when several have this key" };
function pick(all: Dict[], key = "", file?: string): Dict {
  const found = all.filter((one) => one.key === key && (!file || one.pathname === file.replace(/^\.?\//, "")));
  if (found.length > 1) usage(`${found.length} entries have the key '${key}'`, [`Say which with --file: ${found.map((one) => str(one.pathname)).join(", ")}`]);
  return found[0] ?? fail("NOT_FOUND", `the bibliography has no entry '${key}'`, near(key, all.map((one) => str(one.key)), "The keys"));
}
interface Found { doc: Doc; one: BibEntry }
/** The entries with these keys in the .bib files themselves, as they are now: Overleaf's index follows a change some seconds later. */
async function inFiles(room: Room, wanted: string[], given?: string): Promise<Found[]> {
  const file = given?.replace(/^\.?\//, "");
  const paths = room.entities.filter((each) => each.kind === "doc" && /\.bib$/i.test(each.path) && (!file || each.path === file)).map((each) => each.path);
  const all: Found[] = [];
  for (const path of paths) {
    const doc = await room.doc(path);
    all.push(...entriesOf(doc.text).map((one) => ({ doc, one })));
  }
  return [...new Set(wanted)].map((key) => {
    const found = all.filter(({ one }) => one.key === key);
    if (found.length > 1) usage(`${found.length} entries have the key '${key}'`, [`Say which with --file: ${found.map(({ doc }) => doc.path).join(", ")}`]);
    return found[0] ?? fail("NOT_FOUND", `the .bib files that can be edited have no entry '${key}'`, near(key, all.map(({ one }) => one.key), "The keys"));
  });
}
const read: Command = {
  spec: { path: "refs view", screen: "item", summary: "Entries of a project's bibliography, letter by letter as they stand in the .bib file", positionals: [PROJECT, KEYS], flags: [FILE], examples: [`${BIN} refs view "My paper" greenwade93`] },
  run: async (parsed) => {
    const [given = "", ...keys] = parsed.positionals;
    const file = flagString(parsed, "file");
    const { id, answer } = await ofProject(given, (key) => load(key));
    const listed = answer.filter((one) => keys.includes(str(one.key)) && (!file || one.pathname === file.replace(/^\.?\//, "")));
    const texts = new Map(await Promise.all([...new Set(listed.map((one) => str(one.pathname)))].map(async (path) => [path, await textOf(id, path).then(({ text }) => entriesOf(text), () => undefined)] as const)));
    let found: Array<{ path: string; text: string }>;
    try {
      found = keys.map((key) => {
        const one = pick(answer, key, file);
        const path = str(one.pathname);
        const entries = texts.get(path);
        // A .bib file that is linked from elsewhere is no text of the editor: the index is all there is of it.
        return { path, text: entries ? (entries.find((each) => each.key === key) ?? fail("NOT_FOUND", "")).raw : printBibtex(one) };
      });
    } catch (error) {
      if (!isAxiError(error) || error.code !== "NOT_FOUND") throw error;
      found = (await inFiles(await openRoom(id), keys, file)).map(({ doc, one }) => ({ path: doc.path, text: one.raw }));
    }
    return plain(parsed, { view: `${plural(found.length, "entry", "entries")} of project ${id}`, page: pageOf(id), file: [...new Set(found.map((one) => one.path))].join(", "), actions: dicts((moves([{ action: "change", command: `${BIN} refs edit ${id} ${word(keys[0] as string)} --set year=2027` }]) as Output).actions).map((one) => str(one.command)).join("; ") }, found.map((one) => one.text).join("\n\n"));
  },
};

/** The keys that the .bib files of a project hold at this moment, each with its file: Overleaf's index is some seconds behind. */
async function keysOf(id: string): Promise<Map<string, string>> {
  const paths = dicts(dict(await shared.call("entities", { path: { project: id } })).entities).filter((one) => one.type === "doc" && /\.bib$/i.test(str(one.path))).map((one) => str(one.path).slice(1));
  const texts = await mapLimit(paths, 6, (path) => textOf(id, path));
  return new Map(texts.flatMap(({ text, path }) => entriesOf(text).map((one) => [one.key, path] as const)));
}

const add = defineChange(api, {
  noDiff: "new entries have no state before them: `overleaf-axi refs list <project>` shows them",
  spec: { path: "refs add", summary: "Add entries to a project's bibliography: BibTeX, a .bib file, or from your library", positionals: [PROJECT], flags: [{ name: "bibtex", type: "string", value: "<text>", desc: "One or more BibTeX entries" }, { name: "from", type: "string", value: "<file.bib>", desc: "A .bib file on this computer" }, { name: "library", type: "list", value: "<keys>", desc: "Entries of your own library, by their keys" }], needs: ["bibtex"], notes: ["Overleaf puts them into the project's .bib file, or makes one", "An entry whose key the project's .bib files have already is left as it is, and named; one from your library gets a letter behind its key"], examples: [`${BIN} refs add "My paper" --bibtex '@book{knuth84, title = {The TeXbook}, author = {Donald E. Knuth}, year = {1984}}'`, `${BIN} refs add "My paper" --library knuth84,lamport94`] },
  plan: async (parsed) => {
    const [text, file, library] = [flagString(parsed, "bibtex"), flagString(parsed, "from"), flagList(parsed, "library")];
    if ([text, file, library.length || undefined].filter((one) => one !== undefined).length !== 1) usage("which entries?", ["Give one of --bibtex, --from, --library"]);
    const [id, shelf] = await Promise.all([projectId(parsed.positionals[0]), library.length ? loadLibrary() : []]);
    const made: Dict[] = [];
    const check = { check: `${BIN} refs list ${id}` };
    const place = `the bibliography of project ${id}`;
    if (library.length) {
      const chosen = pickEntries(shelf, library);
      return { target: place, effect: `add ${plural(chosen.length, "entry", "entries")} of your library`, operation: "refs-new", input: { path: { project: id }, body: { entries: chosen.map((one) => changedEntry(one, SAME)) } }, done: `added ${plural(chosen.length, "entry", "entries")}`, whole: true, after: (answer) => ({ keys: items(dict(answer).keys).map((one) => str(one)).join(", "), file: str(dict(answer).filePath).replace(/^\//, "") }), ...check };
    }
    const source = text ?? readFileSync(resolve(file as string), "utf8");
    const [asked, there] = [readBibtex(source), await keysOf(id)];
    // Overleaf answers a key that its file has already as if it had added the entry, and adds nothing.
    const entries = asked.filter((one, i) => !there.has(one.key) && asked.findIndex((other) => other.key === one.key) === i);
    const left = asked.filter((one) => !entries.includes(one)).map((one) => `${one.key} (${there.get(one.key) ?? "twice in what you gave"})`);
    const said = left.length ? `, left ${plural(left.length, "key")} that ${left.length === 1 ? "is" : "are"} there already: ${left.join(", ")}` : "";
    const input = (one: BibEntry) => ({ path: { project: id }, body: { bibtex: one.raw } });
    return { target: place, effect: `add ${entries.map((one) => one.key || oneLine(one.raw, 40)).join(", ") || "nothing"}${said}`, steps: (entries.length ? entries : asked.slice(0, 1)).map((one, i) => ({ says: `add ${one.key}`, operation: "refs-add" as const, input: input(one), ...(i ? { from: (answers: unknown[]) => (made.push(dict(answers.at(-1))), input(one)) } : {}) })), done: `added ${plural(entries.length, "entry", "entries")}${said}`, first: {}, noop: () => (entries.length ? undefined : `nothing added${said}`), whole: true, after: (answer) => ({ keys: [...made, dict(answer)].map((one) => str(one.citationKey)).join(", "), file: str(dict(answer).filePath).replace(/^\//, "") }), ...check, ...(withoutPreamble(source).length ? { help: withoutPreamble(source) } : {}) };
  },
});
const edit = defineChange(both, {
  spec: { path: "refs edit", summary: "Change an entry: set or take out fields, another key or type", positionals: [PROJECT, KEY], flags: [{ name: "set", type: "repeat", value: "<field=text>", desc: "Set a field; once for each" }, { name: "unset", type: "list", value: "<fields>", desc: "Take fields out" }, { name: "key", type: "string", value: "<key>", desc: "A new citation key; \\cite in the text stays as it is" }, { name: "type", type: "string", value: "<type>", desc: "article, book, inproceedings, ..." }, FILE], needs: ["set"], examples: [`${BIN} refs edit "My paper" greenwade93 --set year=1994 --unset month`] },
  plan: async (parsed) => {
    const [given = "", key = ""] = parsed.positionals;
    const room = await openRoom(given);
    const id = str(room.project._id);
    const [found] = await inFiles(room, [key], flagString(parsed, "file"));
    const { doc, one } = found as Found;
    const after = rewriteEntry(doc.text, one, { set: flagList(parsed, "set"), unset: flagList(parsed, "unset"), key: flagString(parsed, "key"), type: flagString(parsed, "type") });
    const parts = difference(doc.text, after);
    if (beyond(after) && !beyond(doc.text)) usage(`Overleaf's editor breaks the character ${beyond(after)}`, ["Write it without this character"]);
    const now = flagString(parsed, "key") ?? key;
    const state = (text: string): State => bibState(entriesOf(text).find((each) => each.key === now || each.key === key) as Dict | undefined);
    const [first, then] = [state(doc.text), state(after)];
    return { target: `entry ${key} in ${doc.path} of ${room.name}`, effect: `change ${Object.keys({ ...first, ...then }).filter((name) => first[name] !== then[name]).join(", ") || "nothing"}`, operation: "room-change", input: parts[0] ? room.change(doc, parts[0]) : { path: { sid: "-" } }, done: "changed the entry", first, sets: then, read: async () => (await room.finish(doc, parts), state((await room.doc(doc.path)).text)), noop: () => (parts.length ? undefined : "it is so already"), check: `${BIN} refs view ${id} ${word(now)}`, ...(now === key ? {} : { help: [`Lines that still cite the old key: \`${BIN} files find ${id} ${word(key)}\``] }) };
  },
});
const remove = defineChange(both, {
  spec: { path: "refs delete", summary: "Delete entries from a project's bibliography", positionals: [PROJECT, KEYS], flags: [FILE], examples: [`${BIN} refs delete "My paper" greenwade93`] },
  plan: async (parsed) => {
    const [given = "", ...keys] = parsed.positionals;
    const room = await openRoom(given);
    const id = str(room.project._id);
    const found = await inFiles(room, keys, flagString(parsed, "file"));
    const docs = [...new Set(found.map(({ doc }) => doc))];
    const state = (gone: boolean): State => Object.fromEntries(found.map(({ one }) => [one.key, gone ? "gone" : "there"]));
    // From the last entry to the first, so that those before it keep their places; the empty line behind an entry goes with it.
    const cuts = (doc: Doc): Dict[] => found.filter((each) => each.doc === doc).map(({ one }) => one).sort((a, b) => b.from - a.from).map((one) => ({ p: one.from, d: doc.text.slice(one.from, one.to) + (/^[ \t]*\r?\n(?:[ \t]*\r?\n)?/.exec(doc.text.slice(one.to))?.[0] ?? "") }));
    return { target: `${found.map(({ one }) => one.key).join(", ")} in the bibliography of ${room.name}`, effect: `delete ${plural(found.length, "entry", "entries")}`, steps: docs.map((doc) => ({ says: `delete from ${doc.path}`, operation: "room-change" as const, input: room.change(doc, cuts(doc)) })), done: `deleted ${plural(found.length, "entry", "entries")}`, first: state(false), sets: state(true), read: async () => {
      for (const _ of docs) await room.applied();
      return state(true);
    }, check: `${BIN} refs list ${id}`, help: [`Undo: \`${BIN} history list ${id}\` has the .bib file as it was`] };
  },
});
const dois: Command = {
  spec: { path: "refs has", screen: { none: "a short answer" }, kind: "read", summary: "Which of some DOIs the bibliography of a project has already", positionals: [PROJECT, { name: "doi", desc: "DOIs", required: true, variadic: true }], examples: [`${BIN} refs has "My paper" 10.1145/3442188.3445922`] },
  run: async (parsed) => {
    const [given = "", ...asked] = parsed.positionals;
    const wanted = asked.map((one) => one.replace(/^https?:\/\/(dx\.)?doi\.org\//, ""));
    const { id, answer } = await ofProject(given, async (key) => items(dict(await api.call("refs-dois", { path: { project: key }, body: { dois: wanted } })).dois).map((one) => str(one).toLowerCase()));
    return { project: id, dois: wanted.map((doi) => ({ doi, there: answer.includes(doi.toLowerCase()) ? "yes" : "no" })) };
  },
};

const refs: Group = { name: "refs", summary: "The bibliography of a project: search, read, add, change, delete entries of its .bib files", subcommands: { list, view: read, add, edit, delete: remove, has: dois }, fallback: "list" };
export default refs;

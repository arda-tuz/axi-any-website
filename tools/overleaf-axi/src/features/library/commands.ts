import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { dict, dicts, download, flagBool, flagList, flagString, formatBytes, plural, str, usage, view, type Command, type Dict, type Group, type State } from "axi-site-kit";
import { BIB_COLUMNS, bibRow, bibState, changedEntry, printBibtex, readBibtex, SAME, withoutPreamble } from "../../bib.ts";
import { defineChange } from "../../change.ts";
import { BIN, HOME, when, word } from "../../format.ts";
import { plain } from "../../plain.ts";
import { defineRows } from "../../rows.ts";
import { api } from "./api.ts";
import { loadLibrary, pickEntries } from "./entries.ts";

const PAGE = `${HOME}/library`;
const list = defineRows(
  { path: "library list", summary: "Your own library of references, or its trash", name: "entries", noun: "entry", nouns: "entries", key: "key", columns: BIB_COLUMNS.columns, more: [...BIB_COLUMNS.more, "changed", "id"], flags: [{ name: "search", type: "string", value: "<words>", desc: "Only those with these words" }, { name: "trash", type: "boolean", desc: "What was deleted and can come back" }], examples: [`${BIN} library list --search attention`] },
  async (parsed, full) => {
    const [search, trash] = [flagString(parsed, "search"), flagBool(parsed, "trash")];
    const rows = await loadLibrary(search, trash);
    return { view: view(`${trash ? "the trash of your library" : "your library"}${search ? `, with '${search}'` : ""}`, "as Overleaf lists it"), rows: rows.map((one) => ({ ...bibRow(one, full), changed: when(one.updatedAt), id: str(one.id) })), page: PAGE, tabs: trash ? `library: \`${BIN} library list\`, trash (this one)` : `library (this one), trash: \`${BIN} library list --trash\``, open: trash ? `${BIN} library restore <key>` : `${BIN} library view <key>`, command: `${BIN} library list${trash ? " --trash" : ""}${search ? ` --search ${word(search)}` : ""}`, ...(search ? { emptyScope: `with '${search}'` } : {}), help: trash ? [`Delete for good: \`${BIN} library delete <key> --forever\``] : [`Add some: \`${BIN} library add --bibtex '@article{...}'\``, `Put them into a project: \`${BIN} refs add <project> --library <key>\``] };
  },
);
const KEYS = { name: "key", desc: "Citation keys, or ids", required: true, variadic: true };
const read: Command = {
  spec: { path: "library view", screen: { none: "BibTeX text" }, summary: "Entries of your library with all fields, as BibTeX", positionals: [KEYS], examples: [`${BIN} library view knuth84`] },
  run: async (parsed) => {
    const found = pickEntries(await loadLibrary(), parsed.positionals);
    return plain(parsed, { view: `${plural(found.length, "entry", "entries")} of your library`, page: PAGE, help: `Change one: ${BIN} library edit ${word(str(found[0]?.key))} --set year=2027` }, found.map(printBibtex).join("\n\n"));
  },
};
const add = defineChange(api, {
  noDiff: "new entries have no state before them: `overleaf-axi library list` shows them",
  spec: { path: "library add", summary: "Add entries to your library", flags: [{ name: "bibtex", type: "string", value: "<text>", desc: "One or more BibTeX entries" }, { name: "from", type: "string", value: "<file.bib>", desc: "A .bib file on this computer" }], needs: ["bibtex"], examples: [`${BIN} library add --bibtex '@book{knuth84, title = {The TeXbook}, author = {Donald E. Knuth}}'`, `${BIN} library add --from refs.bib`] },
  plan: async (parsed) => {
    const [text, file] = [flagString(parsed, "bibtex"), flagString(parsed, "from")];
    if ((text === undefined) === (file === undefined)) usage("which entries?", ["Give one of --bibtex, --from"]);
    const source = text ?? readFileSync(resolve(file as string), "utf8");
    const entries = readBibtex(source);
    return { target: "your library", effect: `add ${entries.map((one) => one.key).join(", ")}`, operation: "lib-add", input: { body: { entries: entries.map((one) => changedEntry(one as unknown as Dict, SAME)) } }, done: `added ${plural(entries.length, "entry", "entries")}`, whole: true, after: (answer) => ({ keys: dicts(dict(answer).items).map((one) => str(one.key)).join(", ") }), check: `${BIN} library list`, ...(withoutPreamble(source).length ? { help: withoutPreamble(source) } : {}) };
  },
});
const edit = defineChange(api, {
  spec: { path: "library edit", summary: "Change an entry of your library", positionals: [{ ...KEYS, variadic: false, desc: "The citation key, or the id" }], flags: [{ name: "set", type: "repeat", value: "<field=text>", desc: "Set a field; once for each" }, { name: "unset", type: "list", value: "<fields>", desc: "Take fields out" }, { name: "key", type: "string", value: "<key>", desc: "A new citation key" }, { name: "type", type: "string", value: "<type>", desc: "article, book, inproceedings, ..." }], needs: ["set"], examples: [`${BIN} library edit knuth84 --set year=1984`] },
  plan: async (parsed) => {
    const one = pickEntries(await loadLibrary(), [parsed.positionals[0] as string])[0] as Dict;
    const wanted = changedEntry(one, { set: flagList(parsed, "set"), unset: flagList(parsed, "unset"), key: flagString(parsed, "key"), type: flagString(parsed, "type") });
    const [first, then] = [bibState(one), bibState(wanted)];
    return { target: `entry ${str(one.key)} of your library`, effect: `change ${Object.keys({ ...first, ...then }).filter((name) => first[name] !== then[name]).join(", ") || "nothing"}`, operation: "lib-edit", input: { path: { entry: str(one.id) }, body: wanted }, done: "changed the entry", first, sets: then, read: async () => bibState((await loadLibrary()).find((each) => each.id === one.id)), after: (answer) => bibState(dict(answer)), noop: () => (JSON.stringify(first) === JSON.stringify(then) ? "it is so already" : undefined), check: `${BIN} library view ${word(wanted.key)}` };
  },
});
const where = (chosen: Dict[]) => async (): Promise<State> => {
  const [here, trash] = await Promise.all([loadLibrary(), loadLibrary(undefined, true)]);
  return Object.fromEntries(chosen.map((one) => [str(one.key), here.some((each) => each.id === one.id) ? "in the library" : trash.some((each) => each.id === one.id) ? "in the trash" : "gone"]));
};
const all = (chosen: Dict[], state: string): State => Object.fromEntries(chosen.map((one) => [str(one.key), state]));
const remove = defineChange(api, {
  spec: { path: "library delete", summary: "Put entries into the trash of your library, or delete them for good", positionals: [KEYS], flags: [{ name: "forever", type: "boolean", desc: "For good, out of the trash too" }], examples: [`${BIN} library delete knuth84`] },
  plan: async (parsed) => {
    const forever = flagBool(parsed, "forever");
    const [here, trash] = await Promise.all([loadLibrary(), forever ? loadLibrary(undefined, true) : []]);
    const chosen = pickEntries([...here, ...trash], parsed.positionals);
    const ids = { ids: chosen.map((one) => str(one.id)) };
    const gone = trash.length ? chosen.filter((one) => here.includes(one)) : chosen;
    // For good only what is in the trash goes: an entry of the library takes both steps.
    const steps = [...(gone.length || !forever ? [{ says: "put them into the trash", operation: "lib-delete" as const, input: { body: { ids: (forever ? gone : chosen).map((one) => str(one.id)), permanent: false } } }] : []), ...(forever ? [{ says: "delete them for good", operation: "lib-delete" as const, input: { body: { ...ids, permanent: true } } }] : [])];
    return { target: `${chosen.map((one) => str(one.key)).join(", ")} of your library`, effect: forever ? "delete for good" : "put into the trash", steps, done: forever ? "deleted them for good" : "put them into the trash", first: Object.fromEntries(chosen.map((one) => [str(one.key), here.includes(one) ? "in the library" : "in the trash"])), sets: all(chosen, forever ? "gone" : "in the trash"), read: where(chosen), check: `${BIN} library list${forever ? "" : " --trash"}`, ...(forever ? {} : { help: [`Undo: \`${BIN} library restore ${chosen.map((one) => word(str(one.key))).join(" ")}\``] }) };
  },
});
const restore = defineChange(api, {
  spec: { path: "library restore", summary: "Take entries out of the trash of your library", positionals: [KEYS], examples: [`${BIN} library restore knuth84`] },
  plan: async (parsed) => {
    const chosen = pickEntries(await loadLibrary(undefined, true), parsed.positionals);
    return { target: `${chosen.map((one) => str(one.key)).join(", ")} in the trash of your library`, effect: "put back into the library", operation: "lib-restore", input: { body: { ids: chosen.map((one) => str(one.id)) } }, done: "put them back", first: all(chosen, "in the trash"), sets: all(chosen, "in the library"), read: where(chosen), check: `${BIN} library list` };
  },
});
const file: Command = {
  spec: { path: "library download", screen: { none: "it saves a file" }, summary: "Save your library, or some of its entries, as a .bib file", positionals: [{ ...KEYS, required: false, desc: "Citation keys, or ids (default: all)" }], flags: [{ name: "out", type: "string", value: "<file>", desc: "Where to save it (default: library.bib)" }], examples: [`${BIN} library download --out refs.bib`] },
  run: async (parsed) => {
    const shelf = await loadLibrary();
    const chosen = parsed.positionals.length ? pickEntries(shelf, parsed.positionals) : shelf;
    if (!chosen.length) usage("your library is empty");
    const { downloadUrl } = dict(await api.call("lib-file", { body: { ids: chosen.map((one) => str(one.id)) } }));
    const saved = await download(api.client(), str(downloadUrl), resolve(flagString(parsed, "out") ?? "library.bib"), { overwrite: true });
    return { result: `saved ${plural(chosen.length, "entry", "entries")} of your library`, file: saved.path, size: formatBytes(saved.bytes) };
  },
};
const library: Group = { name: "library", summary: "Your own library of references, apart from any project: search, add, change, delete, download", subcommands: { list, view: read, add, edit, delete: remove, restore, download: file }, fallback: "list" };
export default library;

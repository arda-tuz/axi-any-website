import { isUtf8 } from "node:buffer";
import { existsSync, mkdirSync, readdirSync, writeFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { asOf, flagBool, flagString, formatBytes, mapLimit, oneLine, plural, safeFilename, usage, view, type Command, type FlagSpec, type Group, type Output } from "axi-site-kit";
import { api as shared } from "../../api.ts";
import { beyond, difference, Room } from "../../room.ts";
import { marked, unified } from "../../diff.ts";
import { BIN, linkedFrom, pageOf, word } from "../../format.ts";
import { plain } from "../../plain.ts";
import { keptTree, loadProject, rootOf } from "../../refs.ts";
import { defineRows } from "../../rows.ts";
import { filesOf, isText } from "../../zip.ts";
import { api as files } from "../files/api.ts";
import { uploadInput } from "../files/commands.ts";
import { compare, dropHere, findFolder, ignored, merged, remember, saveHere, saveNote, theFolder, together, type Entry, type Folder } from "./folder.ts";

const FOLDER = { name: "folder", desc: "The folder of the project on this computer (default: here, or the one above that has one)" };
const DRY: FlagSpec = { name: "dry-run", type: "boolean", desc: "Only say what would be done" };
const DELETE: FlagSpec = { name: "delete", type: "boolean", desc: "Also delete on the one side what was deleted on the other" };
const MINE: FlagSpec = { name: "mine", type: "boolean", desc: "Where both sides changed the same lines: take the text of this computer" };
const THEIRS: FlagSpec = { name: "theirs", type: "boolean", desc: "Where both sides changed the same lines: take the text of Overleaf" };

/** `there` is what Overleaf gets, `was` what it had when the files were read, `here` what the folder gets, `same` what both sides share afterwards. */
interface Step { path: string; does: string; here?: Buffer | null; there?: Buffer | null; was?: Buffer | undefined; same?: Buffer | undefined }
interface Wish { pull: boolean; push: boolean; remove: boolean; mine: boolean; theirs: boolean }

interface Left { path: string; why: string; clash?: true }
/** What has to be done with each file; `null` stands for deleting. What cannot be decided is left as it is and said. */
function decide(folder: Folder, entries: Entry[], wish: Wish): { steps: Step[]; left: Left[] } {
  const steps: Step[] = [];
  const left: Left[] = [];
  const at = inFolder(folder);
  for (const entry of entries) {
    const { path, state, here, there } = entry;
    const toHere = (): void => void steps.push({ path, does: state.startsWith("new") ? "new, saved here" : "saved here", here: there as Buffer, same: there });
    const toThere = (): void => void steps.push({ path, does: state.startsWith("new") ? "new, sent" : "sent", there: here as Buffer, was: there, same: here });
    const deleteThere = (): void => void steps.push({ path, does: "deleted in Overleaf", there: null });
    const deleteHere = (): void => void steps.push({ path, does: "deleted here", here: null });
    if (state === "same") {
      if (folder.note.files[path] === undefined || !here) steps.push({ path, does: "", same: here });
    } else if (state === "changed there" || state === "new there") {
      if (wish.pull) toHere();
      else left.push({ path, why: `${state}: \`${BIN} sync pull${at}\` fetches it` });
    } else if (state === "changed here" || state === "new here") {
      if (wish.push) toThere();
      else left.push({ path, why: `${state}: \`${BIN} sync push${at}\` sends it` });
    } else if (state === "deleted here") {
      if (wish.push && wish.remove) deleteThere();
      else if (wish.pull && !wish.push) toHere();
      else left.push({ path, why: "deleted here: --delete deletes it in Overleaf too" });
    } else if (state === "deleted there") {
      if (wish.pull && wish.remove) deleteHere();
      else left.push({ path, why: `deleted in Overleaf: \`${BIN} sync pull${at} --delete\` deletes it here too` });
    } else if (state === "deleted here, changed there" || state === "changed here, deleted there") {
      if (wish.mine && wish.push) here ? toThere() : deleteThere();
      else if (wish.theirs && wish.pull) there ? toHere() : deleteHere();
      else left.push({ path, why: `${state}: --mine or --theirs decides`, clash: true });
    } else {
      const side = wish.mine && wish.push ? "ours" : wish.theirs && wish.pull ? "theirs" : undefined;
      const both = merged(folder, entry, side);
      if (both?.text) steps.push({ path, does: `both changes put together${both.lines ? `, ${side === "ours" ? "yours" : "Overleaf's"} where both changed the same lines (here: ${both.lines})` : ""}${wish.push ? "" : ", here only"}`, here: both.text, ...(wish.push ? { there: both.text, was: there, same: both.text } : { same: there }) });
      else if (side === "ours") toThere();
      else if (side === "theirs") toHere();
      else left.push({ path, why: both ? `changed on both sides in the same lines (here: ${both.lines}): \`${BIN} sync diff${at}\` shows it, --mine or --theirs decides these lines` : `changed on both sides, and no text is known that both had: \`${BIN} sync diff${at}\` shows it, --mine or --theirs takes the whole file of one side`, clash: true });
    }
  }
  return { steps, left };
}

/**
 * Changes a text in Overleaf where it differs, live, as somebody typing: what others wrote since the files were read stays.
 * The text that stands there afterwards; undefined when it is no text of the editor.
 */
async function change(room: Room, { path, there, was }: Step): Promise<Buffer | undefined> {
  if (!room.entities.some((one) => one.path === path && one.kind === "doc")) return undefined;
  const doc = await room.doc(path);
  const now = Buffer.from(doc.text);
  const all = now.equals(was as Buffer) ? { text: there as Buffer, lines: "" } : together(there as Buffer, was as Buffer, now);
  if (!all.text) throw new Error(`somebody changed the same lines in Overleaf while this ran (here: ${all.lines})`);
  const parts = difference(doc.text, all.text.toString());
  if (parts[0]) {
    await shared.call("room-change", room.change(doc, parts[0]));
    await room.finish(doc, parts);
  }
  return all.text;
}

async function carryOut(folder: Folder, steps: Step[]): Promise<{ failed: Array<{ path: string; why: string }>; unlinked: string[] }> {
  const id = folder.note.project;
  const failed: Array<{ path: string; why: string }> = [];
  const unlinked: string[] = [];
  const typed = (step: Step): boolean => Boolean(step.there && step.was) && [step.there, step.was].every((data) => isText({ path: step.path, data: data as Buffer }) && isUtf8(data as Buffer) && !beyond((data as Buffer).toString()));
  const texts = steps.filter(typed);
  const drops = steps.filter((step) => step.there === null);
  const others = steps.filter((step) => !typed(step));
  // One text after the other on each channel; several channels beside each other.
  const [root, ...rooms] = await Promise.all([steps.some((step) => step.there) ? rootOf(id) : "", ...Array.from({ length: Math.max(drops.length ? 1 : 0, Math.min(4, texts.length)) }, () => Room.open(id))]);
  const tree = rooms[0]?.entities ?? keptTree(id);
  const each = async (step: Step, room?: Room): Promise<void> => {
    let { here, same } = step;
    try {
      const now = room && (await change(room, step));
      if (now && !now.equals(step.there as Buffer)) here = same = now;
      if (step.there && !now) {
        await shared.call("upload", uploadInput(id, root, step.path, step.there));
        const from = tree.find((one) => one.path === step.path)?.linked;
        if (from) unlinked.push(`${step.path} came from ${linkedFrom(from)}`);
      }
      if (step.there === null) {
        const entity = tree.find((one) => one.path === step.path);
        if (entity) await files.call("entity-delete", { path: { project: id, kind: entity.kind, entity: entity.id } });
      }
    } catch (error) {
      failed.push({ path: step.path, why: oneLine((error as Error).message) });
      return;
    }
    if (here) saveHere(folder, step.path, here);
    if (here === null) dropHere(folder, step.path);
    remember(folder, step.path, same);
  };
  const queue = [...texts];
  await Promise.all(rooms.map(async (room) => {
    for (let step = queue.shift(); step; step = queue.shift()) await each(step, room);
  }));
  // The first upload alone: it makes folders that the others would make at the same time.
  const [first, ...rest] = [...others.filter((step) => step.there), ...drops, ...others.filter((step) => step.there === undefined)];
  if (first) await each(first);
  await mapLimit(rest, 5, (step) => each(step));
  saveNote(folder);
  return { failed, unlinked };
}

/** The folder as an argument of the next command; nothing when the caller is in it. */
const inFolder = (folder: Folder): string => (findFolder(".")?.dir === folder.dir ? "" : ` ${word(folder.dir)}`);

async function settle(folder: Folder, wish: Wish, dryRun: boolean, title: string): Promise<Output> {
  const there = await filesOf(folder.note.project);
  const { steps, left } = decide(folder, compare(folder, there), wish);
  const visible = steps.filter((step) => step.does);
  const odd = visible.filter((step) => step.there && isText({ path: step.path, data: step.there }) && beyond(step.there.toString("utf8")));
  const skip = ignored(folder.dir);
  const skipped = wish.pull ? there.filter((one) => skip.test(one.path) && !existsSync(join(folder.dir, one.path))).map((one) => one.path) : [];
  const { failed, unlinked } = dryRun ? { failed: [], unlinked: [] } : await carryOut(folder, steps);
  const done = visible.filter((step) => !failed.some((one) => one.path === step.path));
  const open = failed.length || left.some((one) => one.clash);
  return {
    result: `${dryRun ? "nothing was changed; it would be: " : ""}${title}: ${done.length ? plural(done.length, "file") : left.length || failed.length ? "nothing" : "nothing to do, both sides are the same"}${left.length ? `, ${left.length} left as they are` : ""}${failed.length ? `, ${failed.length} failed` : ""}`,
    project: `${folder.note.name} (${folder.note.project})`,
    folder: folder.dir,
    ...(dryRun ? {} : { outcome: done.length ? (open ? "partial" : "applied") : failed.length ? "unknown" : "no-op" }),
    ...(done.length ? { files: done.map((step) => ({ path: step.path, what: step.does, size: formatBytes((step.there ?? step.here ?? Buffer.alloc(0)).length) })) } : {}),
    ...(left.length ? { left: left.map(({ path, why }) => ({ path, why })) } : {}),
    ...(failed.length ? { failed } : {}),
    ...(skipped.length ? { not_fetched: `${skipped.slice(0, 12).join(", ")}${skipped.length > 12 ? ` and ${skipped.length - 12} more` : ""}: LaTeX leaves such files behind, or \`.overleafignore\` names them; a line \`!<name>\` in it fetches one` } : {}),
    ...(odd.length ? { warning: `${odd.map((step) => step.path).join(", ")}: an emoji or another sign beyond Unicode's first 65,536 is in the text, so Overleaf keeps the file as one that cannot be edited there` } : {}),
    ...(unlinked.length ? { no_longer_linked: `${unlinked.join("; ")}: the file sent now stands in its place, and \`files refresh\` no longer fetches it` } : {}),
    as_of: asOf(),
    help: failed.length ? ["Run the same command again: what is done is not done twice"] : [`Compile and get the PDF: \`${BIN} compile pdf ${folder.note.project}\``],
  };
}
const wishOf = (parsed: Parameters<Command["run"]>[0], sides: { pull: boolean; push: boolean }): Wish => {
  const [mine, theirs] = [flagBool(parsed, "mine"), flagBool(parsed, "theirs")];
  if (mine && theirs) usage("--mine and --theirs together say nothing");
  return { ...sides, remove: flagBool(parsed, "delete"), mine, theirs };
};

const pull: Command = {
  spec: { path: "sync pull", kind: "read", screen: { none: "it saves files" }, summary: "Get a project into a folder of this computer, or what is new in Overleaf into the folder that has it", positionals: [{ name: "project", desc: "A project, for a new folder; in a folder that has one it can be left out" }, { name: "folder", desc: "Where to (default: a new folder with the project's name; in a folder that has one: that one)" }], flags: [DRY, DELETE, THEIRS], notes: ["What was changed here stays: changes of both sides are put together, and where they touch the same lines the file is left and named", "Files that LaTeX leaves behind are not looked at; `.overleafignore` in the folder names more, in the form of `.gitignore`"], examples: [`${BIN} sync pull "My paper"`, `${BIN} sync pull "My paper" ./paper`, `${BIN} sync pull`] },
  run: async (parsed) => {
    const [given, to] = parsed.positionals;
    const wish = { ...wishOf(parsed, { pull: true, push: false }) };
    const there = given === undefined ? findFolder(".") : to === undefined ? undefined : findFolder(to)?.dir === resolve(to) ? findFolder(to) : undefined;
    if (given === undefined) return settle(there ?? theFolder(undefined), wish, flagBool(parsed, "dry-run"), "pulled");
    const own = existsSync(given) ? findFolder(given) : undefined;
    if (own && to === undefined && own.dir === resolve(given)) return settle(own, wish, flagBool(parsed, "dry-run"), "pulled");
    const project = await loadProject(given);
    const dir = resolve(to ?? safeFilename(project.name, "project"));
    const known = findFolder(dir);
    if (known?.dir === dir && known.note.project !== project.id) usage(`${dir} belongs to another project: ${known.note.name} (${known.note.project})`, ["Name another folder"]);
    const folder: Folder = known?.dir === dir ? known : { dir, note: { project: project.id, name: project.name, at: "", files: {} } };
    if (!flagBool(parsed, "dry-run")) mkdirSync(dir, { recursive: true });
    if (!known && existsSync(dir) && readdirSync(dir).length) folder.note.files = {};
    return settle(folder, wish, flagBool(parsed, "dry-run"), "pulled");
  },
};
const push: Command = {
  spec: { path: "sync push", kind: "write", summary: "Send what was changed in the folder to Overleaf", positionals: [FOLDER], flags: [DRY, DELETE, MINE], notes: ["Text files are changed in place, so comments on what stays are kept. Where Overleaf has changed too, both changes are put together", "Changes state: run it when the user asked for this change"], examples: [`${BIN} sync push --dry-run`, `${BIN} sync push ./paper --delete`] },
  run: async (parsed) => settle(theFolder(parsed.positionals[0]), wishOf(parsed, { pull: false, push: true }), flagBool(parsed, "dry-run"), "pushed"),
};
const both: Command = {
  spec: { path: "sync both", kind: "write", summary: "Pull and push in one: afterwards the folder and Overleaf are the same", positionals: [FOLDER], flags: [DRY, DELETE, MINE, THEIRS], notes: ["Changes state: run it when the user asked for this change"], examples: [`${BIN} sync both`, `${BIN} sync both ./paper --mine`] },
  run: async (parsed) => settle(theFolder(parsed.positionals[0]), wishOf(parsed, { pull: true, push: true }), flagBool(parsed, "dry-run"), "synchronised"),
};
const start: Command = {
  spec: { path: "sync link", kind: "read", screen: { none: "it writes a note into the folder" }, summary: "Say that a folder that is already there belongs to a project, without changing a file on either side", positionals: [{ name: "project", desc: "The project", required: true }, { name: "folder", desc: "The folder (default: here)" }], examples: [`${BIN} sync link "My paper" .`] },
  run: async (parsed) => {
    const project = await loadProject(parsed.positionals[0]);
    const dir = resolve(parsed.positionals[1] ?? ".");
    if (!existsSync(dir)) usage(`there is no folder ${dir}`);
    const folder: Folder = { dir, note: { project: project.id, name: project.name, at: "", files: {} } };
    const entries = compare(folder, await filesOf(project.id));
    for (const one of entries) if (one.state === "same") remember(folder, one.path, one.here);
    saveNote(folder);
    return { result: `${dir} belongs to ${project.label} now`, same: entries.filter((one) => one.state === "same").length, different: entries.filter((one) => one.state !== "same").length, help: [`What differs: \`${BIN} sync status ${word(dir)}\``] };
  },
};

const status = defineRows(
  { path: "sync status", summary: "What was changed in the folder and what in Overleaf since both were the same", name: "files", noun: "file", key: "path", columns: ["state"], limit: 200, positionals: [FOLDER], examples: [`${BIN} sync status`, `${BIN} sync status ./paper`] },
  async (parsed) => {
    const folder = theFolder(parsed.positionals[0]);
    const entries = compare(folder, await filesOf(folder.note.project));
    const own = ignored(folder.dir).lines;
    return { view: view(`${folder.dir} against project ${folder.note.project} "${folder.note.name}"`, "by path"), rows: entries.filter((one) => one.state !== "same").map(({ path, state }) => ({ path, state })), page: pageOf(folder.note.project), open: `${BIN} sync diff ${word(folder.dir)} --file <path>`, command: `${BIN} sync status ${word(folder.dir)}`, emptyScope: `that differ; ${plural(entries.length, "file")} are the same on both sides`, extra: { last_the_same: folder.note.at.slice(0, 16).replace("T", " ") || "never", ...(own.length ? { ignored_by_you: own.join(", ") } : {}) }, help: [`Send yours: \`${BIN} sync push${inFolder(folder)}\`, fetch theirs: \`${BIN} sync pull${inFolder(folder)}\`, both: \`${BIN} sync both${inFolder(folder)}\``] };
  },
);
const diff: Command = {
  spec: { path: "sync diff", screen: { none: "the difference itself" }, summary: "The lines that differ between Overleaf and the folder", positionals: [FOLDER], flags: [{ name: "file", type: "string", value: "<path>", desc: "Only this file" }, { name: "words", type: "boolean", desc: "Mark words, not lines: [-old-]{+new+}" }, { name: "latexdiff", type: "string", value: "<file>", desc: "Save one LaTeX file with the changes marked (needs --file and the program latexdiff)" }], notes: ["`-` is Overleaf's text, `+` that of the folder", `Between two versions of the project: \`${BIN} history diff\``], examples: [`${BIN} sync diff`, `${BIN} sync diff ./paper --file main.tex --words`] },
  run: async (parsed) => {
    const folder = theFolder(parsed.positionals[0]);
    const file = flagString(parsed, "file");
    const save = flagString(parsed, "latexdiff");
    const entries = compare(folder, await filesOf(folder.note.project)).filter((one) => (file ? one.path === file : one.state !== "same"));
    if (file && !entries.length) usage(`neither side has a file ${file}`);
    if (save) {
      const [one] = entries;
      if (!file || !one?.here || !one.there) usage("--latexdiff needs --file with a text that both sides have");
      writeFileSync(resolve(save), marked(one?.there as Buffer, one?.here as Buffer));
      return { result: `saved ${file} with the changes marked`, file: resolve(save) };
    }
    const text = entries.filter((one) => one.state !== "same").map((one) => unified(one.path, one.there, one.here, ["Overleaf", "here"], flagBool(parsed, "words"))).join("");
    return plain(parsed, { project: folder.note.project, folder: folder.dir, differs: entries.filter((one) => one.state !== "same").map((one) => `${one.path} (${one.state})`).join(", ") || "nothing" }, text);
  },
};

const sync: Group = { name: "sync", summary: "A project as a folder on this computer: pull, push, both, status, differences; changes of both sides are put together", subcommands: { status, pull, push, both, link: start, diff }, fallback: "status" };
export default sync;

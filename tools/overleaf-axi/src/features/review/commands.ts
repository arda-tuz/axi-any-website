import { randomBytes } from "node:crypto";
import { dict, dicts, fail, flagBool, flagInt, flagString, head, isDict, moves, num, oneLine, plural, str, usage, view, type Command, type Dict, type Group, type Output, type State, type WritePlan } from "axi-site-kit";
import { defineChange } from "../../change.ts";
import { BIN, pageOf, short, when, who, word } from "../../format.ts";
import { keepTree, ofProject, openRoom, PATH, PROJECT } from "../../refs.ts";
import { near, Room } from "../../room.ts";
import { defineRows } from "../../rows.ts";
import { filesOf } from "../../zip.ts";
import { api, both } from "./api.ts";

interface Thread { id: string; doc: string; path: string; line: number; quote: string; messages: Dict[]; resolved: boolean; by: string }
interface Tracked { id: string; doc: string; path: string; line: number; at: number; kind: "insert" | "delete"; text: string; by: string; time: string }

const lineAt = (text: string, at: number): number => text.slice(0, at).split("\n").length;
/** Everything the review panel shows: the marks in the text, the messages, and the lines they stand in. */
async function panel(id: string): Promise<{ room: Room; threads: Thread[]; changes: Tracked[]; texts: Map<string, string> }> {
  const path = { project: id };
  const [room, threads, ranges, files] = await Promise.all([Room.open(id), api.call("threads", { path }).then(dict), api.call("ranges", { path }).then(dicts), filesOf(id)]);
  keepTree(id, room);
  const texts = new Map(files.map((one) => [one.path, one.data.toString("utf8")]));
  const people = new Map([room.project.owner, ...dicts(room.project.members)].filter(isDict).map((one) => [str(one._id), who(one)]));
  const marks = ranges.flatMap((doc) => {
    const place = room.entities.find((one) => one.id === doc.id)?.path ?? "";
    return dicts(dict(doc.ranges).comments).map((one) => ({ doc: str(doc.id), path: place, op: dict(one.op) }));
  });
  return {
    room,
    texts,
    threads: Object.entries(threads).map(([thread, value]) => {
      const mark = marks.find((one) => one.op.t === thread);
      const messages = dicts(dict(value).messages);
      return { id: thread, doc: mark?.doc ?? "", path: mark?.path ?? "", line: mark ? lineAt(texts.get(mark.path) ?? "", num(mark.op.p)) : 0, quote: str(mark?.op.c), messages, resolved: dict(value).resolved === true, by: who(dict(messages[0]).user) };
    }).filter((one) => one.messages.length || one.doc).sort((a, b) => (a.path === b.path ? a.line - b.line : a.path < b.path ? -1 : 1)),
    changes: ranges.flatMap((doc) => {
      const place = room.entities.find((one) => one.id === doc.id)?.path ?? "";
      return dicts(dict(doc.ranges).changes).map((one): Tracked => {
        const op = dict(one.op);
        const by = str(dict(one.metadata).user_id);
        return { id: str(one.id), doc: str(doc.id), path: place, line: lineAt(texts.get(place) ?? "", num(op.p)), at: num(op.p), kind: op.i === undefined ? "delete" : "insert", text: str(op.i ?? op.d), by: people.get(by) ?? (by || "-"), time: when(dict(one.metadata).ts) };
      });
    }),
  };
}
const place = (one: { path: string; line: number }): string => (one.path ? `${one.path}:${one.line}` : "the text it was on is gone");
const THREAD = { name: "comment", desc: "The id of a comment, as `review list` prints it; its first characters are enough", required: true };
function pick(threads: Thread[], given = ""): Thread {
  const found = threads.filter((one) => one.id.startsWith(given.trim().toLowerCase()));
  if (found.length > 1 && given) usage(`${found.length} comments begin with '${given}'`, found.map((one) => `${one.id}: ${place(one)}`));
  return (given ? found[0] : undefined) ?? fail("NOT_FOUND", `there is no comment '${given}'`, threads.length ? threads.slice(0, 12).map((one) => `${one.id}: ${place(one)}, ${oneLine(str(dict(one.messages[0]).content), 60)}`) : ["The project has no comments"]);
}
/** A thread for a change, with what is needed to say whose words it is about. */
const load = async (given: string | undefined, comment: string | undefined): Promise<{ id: string; one: Thread; target: string; room: Room }> => {
  const { id, answer } = await ofProject(given ?? "", panel);
  const one = pick(answer.threads, comment);
  return { id, one, room: answer.room, target: `the comment "${oneLine(str(dict(one.messages[0]).content), 80)}" of ${one.by} on ${place(one)}` };
};

const list = defineRows(
  { path: "review list", summary: "The comments of a project: where, on which words, who said what", name: "comments", noun: "comment", columns: ["place", "on", "by", "said", "answers", "at"], more: ["state", "last"], positionals: [PROJECT], flags: [{ name: "resolved", type: "boolean", desc: "The resolved ones" }, { name: "every", type: "boolean", desc: "Open and resolved ones" }, { name: "file", type: "string", value: "<path>", desc: "Only those in this file" }], examples: [`${BIN} review list "My paper"`, `${BIN} review list "My paper" --resolved`] },
  async (parsed, full) => {
    const { id, answer } = await ofProject(parsed.positionals[0] ?? "", panel);
    const [resolved, every, file] = [flagBool(parsed, "resolved"), flagBool(parsed, "every"), flagString(parsed, "file")];
    const kind = every ? "all" : resolved ? "resolved" : "open";
    const chosen = answer.threads.filter((one) => (every || one.resolved === resolved) && (!file || one.path === file.replace(/^\.?\//, "")));
    const count = answer.threads.filter((one) => one.resolved !== resolved).length;
    return { view: view(`${kind} comments of ${answer.room.name}${file ? ` in ${file}` : ""}`, "by file and line"), rows: chosen.map((one) => ({ id: one.id, place: place(one), on: short(one.quote, full, 60), by: one.by, said: short(dict(one.messages[0]).content, full), answers: Math.max(0, one.messages.length - 1), at: when(dict(one.messages[0]).timestamp), state: one.resolved ? "resolved" : "open", last: one.messages.length > 1 ? short(`${who(dict(one.messages.at(-1)).user)}: ${str(dict(one.messages.at(-1)).content)}`, full) : "-" })), page: pageOf(id), tabs: `open: \`${BIN} review list ${id}\`, resolved: \`${BIN} review list ${id} --resolved\`, tracked changes: \`${BIN} review changes ${id}\`, chat: \`${BIN} chat list ${id}\``.replace(`${kind}: \`${BIN} review list ${id}${resolved ? " --resolved" : ""}\``, `${kind} (this one)`), open: `${BIN} review view ${id} <id>`, command: `${BIN} review list ${id}${every ? " --every" : resolved ? " --resolved" : ""}${file ? ` --file ${word(file)}` : ""}`, emptyScope: `${kind === "all" ? "" : `that are ${kind}`}${every ? "" : `; ${count} ${resolved ? "open" : "resolved"}`}`, help: [`Write one: \`${BIN} review add ${id} <path> --on '<words of the text>' --text '<comment>'\``] };
  },
);

const read: Command = {
  spec: { path: "review view", screen: "item", summary: "One comment with all answers and the lines around it", positionals: [PROJECT, THREAD], examples: [`${BIN} review view "My paper" 6b2ba0c6`] },
  run: async (parsed) => {
    const { id, answer } = await ofProject(parsed.positionals[0] ?? "", panel);
    const one = pick(answer.threads, parsed.positionals[1]);
    const lines = (answer.texts.get(one.path) ?? "").split("\n");
    const from = Math.max(1, one.line - 2);
    return {
      ...head(view(`a comment in ${answer.room.name}`), { page: pageOf(id), tabs: `all: \`${BIN} review list ${id}\`` }),
      comment: { id: one.id, place: place(one), on: one.quote || "-", state: one.resolved ? "resolved" : "open" },
      messages: one.messages.map((each) => ({ id: str(each.id), by: who(each.user), at: when(each.timestamp), said: str(each.content), ...(each.edited_at ? { edited: when(each.edited_at) } : {}) })),
      ...(one.path ? { lines_around: lines.slice(from - 1, one.line + 2).map((text, i) => ({ line: from + i, text })) } : {}),
      ...moves([
        { action: "answer", command: `${BIN} review reply ${id} ${one.id} --text '<text>'` },
        one.resolved ? { action: "open it again", command: `${BIN} review reopen ${id} ${one.id}` } : { action: "resolve it", command: `${BIN} review resolve ${id} ${one.id}` },
        { action: "change a message of yours", command: `${BIN} review edit ${id} ${one.id} <message> --text '<text>'` },
        { action: "delete it with its answers", command: `${BIN} review delete ${id} ${one.id}` },
        ...(one.path ? [{ action: "change the text", command: `${BIN} files edit ${id} ${word(one.path)} --old '<text>' --new '<text>'` }] : []),
      ]),
    } as Output;
  },
};

const TEXT = { name: "text", type: "string" as const, value: "<text>", desc: "What to say", required: true };
const add = defineChange(both, {
  spec: { path: "review add", summary: "Put a comment on words of the text", positionals: [PROJECT, PATH], flags: [{ name: "on", type: "string", value: "<words>", desc: "The words it is about, exactly as in the file" }, { name: "line", type: "int", desc: "The line they stand in, when they stand there more than once; alone: the whole line" }, TEXT], needs: ["on"], notes: ["Everybody who shares the project sees it and gets a notice"], examples: [`${BIN} review add "My paper" main.tex --on 'We show' --text 'Do we?'`] },
  plan: async (parsed) => {
    const [given = "", path = ""] = parsed.positionals;
    const [on, line, text] = [flagString(parsed, "on"), flagInt(parsed, "line"), flagString(parsed, "text") as string];
    if (!on && line === undefined) usage("on which words?", ["Give --on '<words>' or --line <n>"]);
    const room = await openRoom(given);
    const id = str(room.project._id);
    const doc = await room.doc(path);
    const lines = doc.text.split("\n");
    const quote = on ?? lines[(line as number) - 1] ?? "";
    if (!quote.trim()) usage(`line ${line} of ${doc.path} is empty`);
    const start = line === undefined ? 0 : lines.slice(0, line - 1).join("\n").length + (line > 1 ? 1 : 0);
    const places: number[] = [];
    for (let at = doc.text.indexOf(quote, start); at >= 0 && (line === undefined || lineAt(doc.text, at) === line); at = doc.text.indexOf(quote, at + 1)) places.push(at);
    if (!places.length) fail("NOT_FOUND", `'${oneLine(quote, 80)}' is not in ${line === undefined ? "" : `line ${line} of `}${doc.path}`, [`Search: \`${BIN} files find ${id} "<a few words>"\``]);
    if (places.length > 1 && line === undefined) usage(`'${oneLine(quote, 80)}' stands ${places.length} times in ${doc.path}: lines ${places.slice(0, 12).map((at) => lineAt(doc.text, at)).join(", ")}`, ["Say which one with --line <n>"]);
    const thread = randomBytes(12).toString("hex");
    const at = places[0] as number;
    const state = (yes: boolean): State => ({ comment: yes ? thread : "none", place: `${doc.path}:${lineAt(doc.text, at)}`, on: oneLine(quote, 120), said: oneLine(text, 200) });
    return { target: `${doc.path}:${lineAt(doc.text, at)} in ${room.name}`, effect: `comment on "${oneLine(quote, 80)}": "${oneLine(text, 200)}"`, steps: [{ says: "write the message", operation: "comment-say", input: { path: { project: id, thread }, body: { content: text } } }, { says: "put it on the words", operation: "room-change", input: room.change(doc, [{ c: quote, p: at, t: thread }]) }], done: "commented", whole: true, read: async () => (await room.applied(), state(true)), check: `${BIN} review list ${id}`, help: [`Take it back: \`${BIN} review delete ${id} ${thread}\``] };
  },
});

const again = async (id: string, thread: string): Promise<Thread | undefined> => {
  const [threads, one] = [dict(await api.call("threads", { path: { project: id } })), thread];
  const value = threads[one];
  return isDict(value) ? { id: one, doc: "", path: "", line: 0, quote: "", messages: dicts(value.messages), resolved: value.resolved === true, by: "" } : undefined;
};
const said = (one: Thread | undefined): State => Object.fromEntries((one?.messages ?? []).map((each) => [`message ${str(each.id)}`, oneLine(str(each.content), 200)]));
const reply = defineChange(api, {
  spec: { path: "review reply", summary: "Answer a comment", positionals: [PROJECT, THREAD], flags: [TEXT], notes: ["Everybody who shares the project sees it and gets a notice"], examples: [`${BIN} review reply "My paper" 6b2ba0c6 --text 'Done'`] },
  plan: async (parsed) => {
    const { id, one, target } = await load(...(parsed.positionals as [string, string]));
    const text = flagString(parsed, "text") as string;
    return { target, effect: `answer: "${oneLine(text, 200)}"`, operation: "comment-say", input: { path: { project: id, thread: one.id }, body: { content: text } }, done: "answered", first: said(one), read: async () => said(await again(id, one.id)), check: `${BIN} review view ${id} ${one.id}` };
  },
});
const MESSAGE = { name: "message", desc: "The id of the message, as `review view` prints it (default: your last one)" };
const messageOf = (one: Thread, given: string | undefined): Dict => (given ? one.messages.find((each) => str(each.id).startsWith(given)) : one.messages.at(-1)) ?? fail("NOT_FOUND", `the comment has no message '${given}'`, one.messages.map((each) => `${str(each.id)}: ${oneLine(str(each.content), 60)}`));
const edit = defineChange(api, {
  spec: { path: "review edit", summary: "Change a message of a comment", positionals: [PROJECT, THREAD, MESSAGE], flags: [TEXT], examples: [`${BIN} review edit "My paper" 6b2ba0c6 --text 'Do we really?'`] },
  plan: async (parsed) => {
    const { id, one, target } = await load(...(parsed.positionals as [string, string]));
    const message = messageOf(one, parsed.positionals[2]);
    const text = flagString(parsed, "text") as string;
    return { target: `"${oneLine(str(message.content), 80)}" in ${target}`, effect: `make it "${oneLine(text, 200)}"`, operation: "comment-edit", input: { path: { project: id, thread: one.id, message: str(message.id) }, body: { content: text } }, done: "changed the message", first: said(one), sets: { [`message ${str(message.id)}`]: oneLine(text, 200) }, read: async () => said(await again(id, one.id)), noop: () => (message.content === text ? "it says so already" : undefined), check: `${BIN} review view ${id} ${one.id}` };
  },
});
const unsay = defineChange(api, {
  spec: { path: "review unsay", summary: "Delete one message of a comment, not the whole comment", positionals: [PROJECT, THREAD, { ...MESSAGE, desc: "The id of the message, as `review view` prints it", required: true }], examples: [`${BIN} review unsay "My paper" 6b2ba0c6 6b2ba0d4`] },
  plan: async (parsed) => {
    const { id, one, target } = await load(...(parsed.positionals as [string, string]));
    const message = messageOf(one, parsed.positionals[2]);
    return { target: `"${oneLine(str(message.content), 80)}" in ${target}`, effect: "delete this message", operation: "comment-unsay", input: { path: { project: id, thread: one.id, message: str(message.id) } }, done: "deleted the message", first: said(one), read: async () => said(await again(id, one.id)), check: `${BIN} review view ${id} ${one.id}` };
  },
});
const settle = (on: boolean): Command =>
  defineChange(api, {
    spec: { path: on ? "review resolve" : "review reopen", summary: on ? "Mark a comment as resolved: it leaves the open ones" : "Open a resolved comment again", positionals: [PROJECT, THREAD], examples: [`${BIN} review ${on ? "resolve" : "reopen"} "My paper" 6b2ba0c6`] },
    plan: async (parsed) => {
      const { id, one, target } = await load(...(parsed.positionals as [string, string]));
      const state = (yes: boolean): State => ({ state: yes ? "resolved" : "open" });
      return { target, effect: on ? "mark it as resolved" : "open it again", operation: on ? "comment-resolve" : "comment-reopen", input: { path: { project: id, doc: one.doc, thread: one.id } }, done: on ? "resolved it" : "opened it again", first: state(one.resolved), sets: state(on), read: async () => state((await again(id, one.id))?.resolved ?? false), noop: () => (one.resolved === on ? `it is ${on ? "resolved" : "open"} already` : undefined), check: `${BIN} review view ${id} ${one.id}`, help: [`Undo: \`${BIN} review ${on ? "reopen" : "resolve"} ${id} ${one.id}\``] };
    },
  });
const remove = defineChange(api, {
  spec: { path: "review delete", summary: "Delete a comment with all its answers", positionals: [PROJECT, THREAD], notes: ["It cannot be brought back; `review resolve` can be undone"], examples: [`${BIN} review delete "My paper" 6b2ba0c6`] },
  plan: async (parsed) => {
    const { id, one, target } = await load(...(parsed.positionals as [string, string]));
    return { target, effect: `delete it with ${plural(Math.max(0, one.messages.length - 1), "answer")}`, operation: "comment-delete", input: { path: { project: id, doc: one.doc, thread: one.id } }, done: "deleted the comment", first: { comment: "there" }, sets: { comment: "gone" }, read: async () => ({ comment: (await again(id, one.id)) ? "there" : "gone" }), check: `${BIN} review list ${id} --every` };
  },
});

const changes = defineRows(
  { path: "review changes", summary: "The tracked changes that wait to be accepted or rejected", name: "changes", noun: "change", columns: ["place", "kind", "text", "by", "at"], positionals: [PROJECT], flags: [{ name: "file", type: "string", value: "<path>", desc: "Only those in this file" }], examples: [`${BIN} review changes "My paper"`] },
  async (parsed, full) => {
    const { id, answer } = await ofProject(parsed.positionals[0] ?? "", panel);
    const file = flagString(parsed, "file");
    const allowed = dict(answer.room.project.features).trackChanges === true;
    return { view: view(`tracked changes of ${answer.room.name}`, "by file and place"), rows: answer.changes.filter((one) => !file || one.path === file).map((one) => ({ id: one.id, place: place(one), kind: one.kind, text: short(one.text, full), by: one.by, at: one.time })), page: pageOf(id), tabs: `comments: \`${BIN} review list ${id}\``, open: `${BIN} files read ${id} <the file> --lines <around the line>`, command: `${BIN} review changes ${id}${file ? ` --file ${word(file)}` : ""}`, ...(allowed ? {} : { emptyScope: "; tracking changes needs a paid plan of the project's owner" }), help: [`Accept or reject: \`${BIN} review accept ${id} <id>\`, \`${BIN} review reject ${id} <id>\`; \`all\` stands for every one`] };
  },
);
const decide = (yes: boolean): Command =>
  defineChange(both, {
    spec: { path: yes ? "review accept" : "review reject", summary: yes ? "Accept tracked changes: they become normal text" : "Reject tracked changes: the text goes back to how it was", positionals: [PROJECT, { name: "change", desc: "The ids, as `review changes` prints them, or `all`", required: true, variadic: true }], flags: [{ name: "file", type: "string", value: "<path>", desc: "With `all`: only those in this file" }], examples: [`${BIN} review ${yes ? "accept" : "reject"} "My paper" all --file main.tex`] },
    plan: async (parsed) => {
      const [given = "", ...ids] = parsed.positionals;
      const file = flagString(parsed, "file");
      const { id, answer } = await ofProject(given, panel);
      const all = answer.changes.filter((one) => !file || one.path === file);
      const chosen = ids.length === 1 && ids[0] === "all" ? all : ids.map((each) => all.find((one) => one.id === each) ?? fail("NOT_FOUND", `there is no tracked change '${each}'`, near(each, all.map((one) => one.id), "The changes")));
      if (!chosen.length) fail("NOT_FOUND", `${answer.room.name} has no tracked changes${file ? ` in ${file}` : ""}`);
      const docs = [...new Set(chosen.map((one) => one.path))];
      const state = (there: Tracked[]): State => Object.fromEntries(chosen.map((one) => [`${one.kind} "${oneLine(one.text, 60)}" at ${place(one)}`, there.some((other) => other.id === one.id) ? "waits" : "settled"]));
      const steps: WritePlan["steps"] = [];
      for (const path of docs) {
        const mine = chosen.filter((one) => one.path === path);
        if (yes) {
          steps.push({ says: `accept ${plural(mine.length, "change")} in ${path}`, operation: "changes-accept", input: { path: { project: id, doc: mine[0]?.doc as string }, body: { change_ids: mine.map((one) => one.id) } } });
          continue;
        }
        // A rejected change is taken back by its opposite, from the last to the first so that places hold; `u` says that it is an undo.
        const room = docs.length === 1 ? answer.room : await Room.open(id);
        const doc = await room.doc(path);
        const op = mine.toSorted((a, b) => b.at - a.at).map((one) => (one.kind === "insert" ? { p: one.at, d: one.text, u: true } : { p: one.at, i: one.text, u: true }));
        steps.push({ says: `reject ${plural(mine.length, "change")} in ${path}`, operation: "room-change", input: room.change(doc, op) });
      }
      return { target: `${plural(chosen.length, "tracked change")} in ${answer.room.name}`, effect: yes ? "accept them" : "reject them", steps, resumes: true, done: yes ? "accepted them" : "rejected them", first: state(chosen), sets: state([]), settle: true, read: async () => state((await panel(id)).changes), check: `${BIN} review changes ${id}` };
    },
  });
const track = defineChange(api, {
  spec: { path: "review track", summary: "Turn the tracking of changes on or off for everybody in a project (needs a paid plan of its owner)", positionals: [PROJECT, { name: "state", desc: "on or off", required: true }], examples: [`${BIN} review track "My paper" on`] },
  plan: async (parsed) => {
    const [given = "", wish = ""] = parsed.positionals;
    if (wish !== "on" && wish !== "off") usage(`'${wish}' is neither on nor off`);
    const room = await openRoom(given);
    const id = str(room.project._id);
    const state = (one: Room): State => ({ tracking: one.project.trackChangesState === true ? "on" : isDict(one.project.trackChangesState) && Object.values(one.project.trackChangesState).some(Boolean) ? "on for some" : "off" });
    return { target: room.name, effect: `turn tracking ${wish}`, operation: "changes-track", input: { path: { project: id }, body: { on: wish === "on" } }, done: `turned tracking ${wish}`, first: state(room), sets: { tracking: wish }, read: async () => state(await Room.open(id)), noop: (before) => (before.tracking === wish ? `it is ${wish} already` : undefined), ...(dict(room.project.features).trackChanges === true ? {} : { unchecked: "the plan of the project's owner has no tracked changes: Overleaf may take the request and still track nothing" }), check: `${BIN} review changes ${id}` };
  },
});

const review: Group = { name: "review", summary: "Comments on the text and tracked changes: read, write, answer, resolve, accept, reject", subcommands: { list, view: read, add, reply, edit, unsay, resolve: settle(true), reopen: settle(false), delete: remove, changes, accept: decide(true), reject: decide(false), track }, fallback: "list" };
export default review;

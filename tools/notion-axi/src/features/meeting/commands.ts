import { readFile } from "node:fs/promises";
import { basename } from "node:path";
import { at, defineWrite, dict, dicts, fail, flagBool, flagString, head, listView, moves, oneLine, str, truncate, usage, view, type Command, type Dict, type Group, type Output, type State, type WriteStep } from "axi-site-kit";
import { link, needId, parseRef, short } from "../../ids.ts";
import { users } from "../../props.ts";
import { readRecord, time } from "../../records.ts";
import { contentOf, named, resolve, targetOf } from "../../target.ts";
import { callTool, toolAnswer } from "../../tools.ts";
import { currentUser, currentWorkspace } from "../../workspace.ts";
import { findEvent } from "../calendar/events.ts";
import { machineZone } from "../calendar/times.ts";
import { api } from "./api.ts";
import { actionsIn, notesIn } from "./note.ts";
import { filterOf } from "./query.ts";

const BIN = "notion-axi";
const PAGE = "https://app.notion.com/meet";

const ask = async (tool: "mcp-query-meeting-notes", body: Dict): Promise<Dict> => toolAnswer(await api.call(tool, { body }));
const NOTE = { name: "note", desc: "The meeting note: id, link or exact title; a page with notes in it works too", required: true };

async function peopleOf(ids: string[]): Promise<string[]> {
  if (!ids.length) return [];
  const all = await users();
  return ids.map((id) => all.find((one) => one.id === parseRef(id)?.id)?.name || id);
}

/** People in a row of the list: one address, several, or a list of them as JSON. */
const idsIn = (value: unknown): string[] => [...new Set((Array.isArray(value) ? value.map(String).join(" ") : str(value)).match(/[0-9a-f]{8}-?(?:[0-9a-f]{4}-?){3}[0-9a-f]{12}/gi) ?? [])];

const notes: Command = {
  spec: {
    path: "meeting list",
    summary: "List your meeting notes, newest first, filtered by title, time and people",
    positionals: [{ name: "words", desc: "Words that all stand in the title", variadic: true }],
    flags: [
      { name: "since", type: "string", value: "<day>", desc: "Made on this day or later: 2026-12-01, monday, or so long ago: 7d, 2w, 3m" },
      { name: "until", type: "string", value: "<day>", desc: "Made on this day or before" },
      { name: "with", type: "list", value: "<people>", desc: "These people were there (name, email, id or me)" },
      { name: "by", type: "list", value: "<people>", desc: "Made by" },
      { name: "edited-since", type: "string", value: "<day>", desc: "Changed on this day or later" },
      { name: "edited-by", type: "list", value: "<people>", desc: "Last changed by" },
      { name: "filter", type: "string", value: "<json>", desc: "The site's own filter, for `or`, `not` and the rest" },
    ],
    examples: [`${BIN} meeting`, `${BIN} meeting list sync --since 2w --with ada@example.com`],
    notes: ["The site gives 50 at most: narrow the time for older ones"],
    screen: "list",
  },
  run: async (parsed) => {
    const filter = await filterOf(parsed);
    const answer = await ask("mcp-query-meeting-notes", filter ? { filter } : {});
    if (!Array.isArray(answer.results)) fail("NOTION_ERROR", str(answer.message, str(answer.text, "Notion gives no list of meeting notes")));
    const rows = dicts(answer.results);
    const people = rows.map((row) => idsIn(row.Attendees));
    const names = await peopleOf([...new Set(people.flat())]);
    const nameOf = new Map([...new Set(people.flat())].map((id, i) => [id, names[i] ?? id]));
    const shown = rows.map((row, i) => ({
      made: str(row["Created time"]).slice(0, 16).replace("T", " "),
      title: oneLine(str(row.Title, "(no title)")),
      ...(nameOf.size ? { with: (people[i] ?? []).map((id) => nameOf.get(id)).join(", ") } : {}),
      id: short(parseRef(str(row.url))?.id ?? ""),
    }));
    return listView({
      name: "meetings",
      noun: "meeting note",
      view: view("your meeting notes", "newest first"),
      page: PAGE,
      open: `${BIN} meeting show <id>`,
      rows: shown,
      total: answer.has_more ? undefined : rows.length,
      offset: 0,
      ...(filter ? { emptyScope: "that fit" } : {}),
      extra: { times: "UTC" },
      help: [...(answer.has_more ? [`There are more: --until ${shown.at(-1)?.made.slice(0, 10)} shows those before`] : []), `\`${BIN} meeting create "<title>"\` makes one`],
    });
  },
};

const LONG = 6000;

const show: Command = {
  spec: {
    path: "meeting show",
    summary: "Read a meeting note: summary, what is left to do, notes, people, and the transcript",
    positionals: [NOTE],
    flags: [
      { name: "transcript", short: "t", type: "boolean", desc: "What was said, with the speakers" },
      { name: "full", type: "boolean", desc: "Long texts whole" },
    ],
    examples: [`${BIN} meeting show <id>`, `${BIN} meeting show "Weekly sync" --transcript`],
    screen: "item",
  },
  run: async (parsed) => {
    const { id } = await targetOf(parsed);
    const spoken = flagBool(parsed, "transcript");
    const answer = await callTool("mcp-fetch", { id, ...(spoken ? { include_transcript: true } : {}) });
    const found = notesIn(str(answer.text));
    const first = found[0] ?? fail("NOT_FOUND", `'${str(answer.title, id)}' is no meeting note and has none in it`, [`Run \`${BIN} meeting list\` for your meeting notes`, `Run \`${BIN} page get ${short(id)}\` to read the page`]);
    const all = flagBool(parsed, "full");
    const cut = (text: string): string => (all ? text : truncate(text, LONG).text);
    const shown = await Promise.all(
      found.map(async (note) => {
        const todo = actionsIn(note);
        return {
          ...(found.length > 1 ? { note: note.title, id: short(parseRef(note.link)?.id ?? "") } : {}),
          ...(note.attendees.length ? { people: (await peopleOf(note.attendees)).join(", ") } : {}),
          summary: note.summary ? cut(note.summary) : "none: Notion writes one from a recording",
          ...(todo.length ? { to_do: todo } : {}),
          ...(note.notes ? { notes: cut(note.notes) } : {}),
          ...(spoken ? { transcript: note.transcript ? cut(note.transcript) : "none: nothing was recorded" } : {}),
        };
      }),
    );
    const long = found.flatMap((note) => [note.summary, note.notes, spoken ? (note.transcript ?? "") : ""]).some((text) => text.length > LONG);
    const own = short(parseRef(first.link)?.id ?? id);
    return {
      ...head(view(found.length > 1 ? `meeting notes in the page '${str(answer.title)}'` : `meeting note '${first.title || str(answer.title)}'`), { page: link(found.length > 1 ? id : (parseRef(first.link)?.id ?? id)) }),
      ...(found.length === 1 ? shown[0] : { count: `${found.length} meeting notes`, meetings: shown }),
      ...moves([
        ...(spoken ? [] : [{ action: "read what was said", command: `${BIN} meeting show ${own} --transcript` }]),
        ...(long && !all ? [{ action: "read it whole", command: `${BIN} meeting show ${own}${spoken ? " --transcript" : ""} --full` }] : []),
        { action: "link it to a calendar event", command: `${BIN} meeting link ${own} <event>` },
      ]),
    } as Output;
  },
};

const eventBody = async (text: string): Promise<{ title: string; rest: Dict; mcp: Dict }> => {
  const event = await findEvent(text, machineZone());
  const { accountId, calendarId } = event.calendar;
  return { title: event.title || event.id, rest: { calendar: { account_id: accountId, calendar_id: calendarId }, event_id: event.id }, mcp: { calendar: { accountId, calendarId }, eventId: event.id } };
};

/** Where a new note goes, as the tool wants it named. */
async function parentOf(text: string): Promise<{ body: Dict; said: string }> {
  if (/^me$/i.test(text)) return { body: { type: "user", url: `user://${(await currentUser()).id}` }, said: "your private pages" };
  const team = /^teamspace:(.+)$/i.exec(text)?.[1];
  if (team) return { body: { type: "teamspace", url: link(needId(team, "a teamspace", `${BIN} people teams`)) }, said: `teamspace ${team}` };
  const { id, title, scheme } = await resolve(text);
  if (scheme === "collection") return { body: { type: "dataSource", url: `collection://${id}` }, said: `data source ${short(id)}` };
  const block = await readRecord("block", id);
  const source = str(block?.collection_id) || str(at(block, "format.collection_pointer.id"));
  if (source && /^collection_view/.test(str(block?.type))) return { body: { type: "dataSource", url: `collection://${source}` }, said: named("database", id, title) };
  return { body: { type: "page", url: link(id) }, said: named("page", id, title) };
}

const create: Command = defineWrite(api, {
  spec: {
    path: "meeting create",
    summary: "Make a meeting note, by itself or for a calendar event",
    positionals: [{ name: "title", desc: "Its title; an event gives its own" }],
    flags: [
      { name: "to", type: "string", value: "<page>", desc: "A page, a database, `teamspace:<id>` or `me`; default: where your meeting notes go" },
      { name: "text", type: "string", value: "<markdown>", desc: "What stands in its Notes" },
      { name: "file", type: "string", value: "<path|->", desc: "The same from a file or stdin" },
      { name: "event", type: "string", value: "<event>", desc: "The calendar event it is for (id, link or title): its note, made when it has none" },
    ],
    examples: [`${BIN} meeting create "Weekly sync" --text "- topic 1"`, `${BIN} meeting create --event "Weekly sync"`, `${BIN} meeting create "Review" --to <database>`],
  },
  noDiff: "a new note has no state before",
  plan: async (parsed) => {
    const title = parsed.positionals[0];
    const [content, event, parent] = await Promise.all([contentOf(parsed), flagString(parsed, "event") ? eventBody(flagString(parsed, "event") as string) : undefined, flagString(parsed, "to") ? parentOf(flagString(parsed, "to") as string) : undefined]);
    if (!title && !event) usage("the note needs a title, or --event");
    if (event && (title || content)) usage("an event gives its note the title, and its text is written afterwards", [`Leave the title and --text out; then \`${BIN} page edit <note> --append "..."\``]);
    return {
      target: parent?.said ?? "where your meeting notes go",
      effect: event ? `make the meeting note of '${event.title}', or find it` : `make the meeting note '${title}'`,
      done: event ? `the meeting note of '${event.title}' is there` : `made the meeting note '${title}'`,
      operation: "mcp-create-meeting-note",
      input: { body: { ...(parent ? { parent: parent.body } : {}), ...(title ? { title } : {}), ...(content ? { content } : {}), ...(event ? { calendarEvent: event.mcp } : {}) } },
      whole: true,
      after: (answer): State | undefined => {
        const said = toolAnswer(answer);
        return said.url ? { note: str(said.url), ...(said.status === "existing" ? { was: "there before" } : {}) } : undefined;
      },
      check: `${BIN} meeting list`,
    };
  },
});

const attach: Command = defineWrite(api, {
  spec: {
    path: "meeting link",
    summary: "Link a meeting note to a calendar event",
    positionals: [NOTE, { name: "event", desc: "The event: id, link or exact title", required: true }],
    flags: [{ name: "beside", type: "boolean", desc: "Also when the event has another meeting note already" }],
    examples: [`${BIN} meeting link <note> <event>`],
  },
  noDiff: "Notion does not say which event a note is linked to",
  plan: async (parsed) => {
    const [{ id, title }, event] = await Promise.all([targetOf(parsed), eventBody(parsed.positionals[1] as string)]);
    return {
      target: named("meeting note", id, title),
      effect: `link it to the event '${event.title}'`,
      done: `linked the note to '${event.title}'`,
      operation: "rest-meeting-link",
      input: { path: { id }, body: { calendar_event: event.rest, ...(flagBool(parsed, "beside") ? { allow_other_meeting_notes: true } : {}) } },
      sets: { event: event.title },
      check: `${BIN} meeting show ${short(id)}`,
    };
  },
});

const convert: Command = defineWrite(api, {
  spec: {
    path: "meeting convert",
    summary: "Make a database a meetings database: its rows can be meeting notes then",
    positionals: [{ name: "database", desc: "Id, link or exact title", required: true }],
    flags: [
      { name: "date", type: "string", value: "<property>", desc: "The date property to use as the day of the meeting; default: the one there is, or a new one" },
      { name: "people", type: "string", value: "<property>", desc: "The person property to use for the attendees" },
    ],
    examples: [`${BIN} meeting convert <database>`, `${BIN} meeting convert "Meetings" --date When --people Who`],
    notes: ["The rows that are there stay as they are"],
  },
  noDiff: "`db get <database>` prints its properties before the change",
  plan: async (parsed) => {
    const { id, title, scheme } = await targetOf(parsed, 0, "database");
    const [date, people] = [flagString(parsed, "date"), flagString(parsed, "people")];
    return {
      target: named("database", id, title),
      effect: "make it a meetings database",
      done: "it is a meetings database",
      operation: "mcp-convert-to-meetings-database",
      input: { body: { databaseUrl: scheme === "collection" ? `collection://${id}` : link(id), ...(date ? { dateProperty: date } : {}), ...(people ? { attendeesProperty: people } : {}) } },
      whole: true,
      after: (answer): State | undefined => {
        const said = toolAnswer(answer);
        return said.dateProperty ? { day: str(said.dateProperty), attendees: str(said.attendeesProperty) } : undefined;
      },
      check: `${BIN} db get ${short(id)}`,
    };
  },
});

const SOUNDS: Record<string, string> = { mp3: "audio/mpeg", m4a: "audio/mp4", aac: "audio/aac", wav: "audio/wav", ogg: "audio/ogg", oga: "audio/ogg", flac: "audio/flac", mid: "audio/midi", wma: "audio/x-ms-wma", mp4: "video/mp4", m4v: "video/mp4", mov: "video/quicktime", mkv: "video/x-matroska", avi: "video/x-msvideo", mpeg: "video/mpeg", wmv: "video/x-ms-wmv" };
/** A file above this goes up in parts. */
const WHOLE = 20 * 1024 * 1024;
const PART = 10 * 1024 * 1024;

/** The requests that bring a file to Notion; the first answer has its id. */
function uploadSteps(name: string, type: string, data: Buffer): WriteStep[] {
  const parts = data.length > WHOLE ? Math.ceil(data.length / PART) : 0;
  const path = (answers: unknown[]): { id: string } => ({ id: str(at(answers[0], "id")) });
  const send = (part: Buffer, number?: number): WriteStep => {
    const rest = { files: { file: { name, data: part, type } }, ...(number ? { body: { part_number: String(number) } } : {}) };
    return { says: number ? `upload part ${number} of ${parts}` : `upload ${name}`, operation: "rest-meeting-send", input: { path: { id: "(the id of the upload)" }, ...rest }, from: (answers) => ({ path: path(answers), ...rest }) };
  };
  return [
    { says: `ask for a place for ${name}`, operation: "rest-meeting-upload", input: { body: { filename: name, content_type: type, ...(parts ? { mode: "multi_part", number_of_parts: parts } : {}) } } },
    ...(parts ? Array.from({ length: parts }, (_, i) => send(data.subarray(i * PART, (i + 1) * PART), i + 1)) : [send(data)]),
    ...(parts ? [{ says: "put the parts together", operation: "rest-meeting-uploaded", input: { path: { id: "(the id of the upload)" }, body: {} }, from: (answers: unknown[]) => ({ path: path(answers), body: {} }) }] : []),
  ];
}

const transcribe: Command = defineWrite(api, {
  spec: {
    path: "meeting transcribe",
    summary: "Have Notion write a meeting note from a recording: transcript and summary",
    positionals: [{ name: "recording", desc: "An audio or video file, or the id of an audio, video or file block in a page", required: true }],
    flags: [
      { name: "to", type: "string", value: "<page>", desc: "The page that gets the note; needed for a file" },
      { name: "title", type: "string", value: "<title>", desc: "Its title; the summary can replace it" },
      { name: "language", type: "string", value: "<code>", desc: "The language spoken: en, tr; default: Notion finds out" },
      { name: "no-summary", type: "boolean", desc: "Only the transcript" },
    ],
    examples: [`${BIN} meeting transcribe call.m4a --to <page>`, `${BIN} meeting transcribe <block> --language tr`],
    notes: ["Notion works on it for some minutes: `meeting status <note>` says how far it is", "It needs a plan with AI meeting notes; without one Notion refuses, and says so"],
  },
  noDiff: "a new note has no state before",
  plan: async (parsed) => {
    const given = parsed.positionals[0] as string;
    const block = parseRef(given)?.id;
    const [title, language, to] = [flagString(parsed, "title"), flagString(parsed, "language"), flagString(parsed, "to")];
    const more: Dict = { ...(title ? { title } : {}), ...(language ? { language } : {}), ...(flagBool(parsed, "no-summary") ? { options: { kickoff_summary: false } } : {}) };
    const after = (answer: unknown): State => ({ note: link(str(at(answer, "id"))), state: str(at(answer, "meeting_notes.status"), "started") });
    const common = { whole: true, after, check: `${BIN} meeting status <note>` };
    if (block) return { ...common, target: `recording ${short(block)}`, effect: "have a meeting note written from it, below it", done: "Notion is writing the note", operation: "rest-meeting-record", input: { body: { source: { type: "block", block_id: block }, ...more } } };
    const name = basename(given);
    const type = SOUNDS[name.split(".").pop()?.toLowerCase() ?? ""] ?? usage(`'${name}' is no recording Notion takes`, [`It takes ${Object.keys(SOUNDS).map((one) => `.${one}`).join(", ")}`]);
    const page = await resolve(to ?? usage("--to names the page that gets the note"), "page");
    const data = await readFile(given).catch(() => fail("IO_ERROR", `could not read ${given}`));
    const steps = uploadSteps(name, type, data);
    const body = (id: string): Dict => ({ source: { type: "file_upload", file_upload_id: id }, parent: { type: "page_id", page_id: page.id }, ...more });
    return {
      ...common,
      target: named("page", page.id, page.title),
      effect: `have a meeting note written from ${name}`,
      done: "Notion is writing the note",
      steps: [...steps, { says: "have the note written", operation: "rest-meeting-record", input: { body: body("(the id of the upload)") }, from: (answers) => ({ body: body(str(at(answers[0], "id"))) }) }],
    };
  },
});

const status: Command = {
  spec: {
    path: "meeting status",
    summary: "Say how far Notion is with the notes of a recording, or how much free transcript time is left",
    positionals: [{ name: "note", desc: "The meeting note; without one, the time that is left" }],
    examples: [`${BIN} meeting status`, `${BIN} meeting status <note>`],
    screen: { none: "it answers one question" },
  },
  run: async (parsed) => {
    if (!parsed.positionals[0]) {
      const answer = dict(await api.call("meeting-usage", { body: { spaceId: (await currentWorkspace()).id } }));
      const minutes = (value: unknown): string => `${Math.round(Number(str(value, "0")) / 60)} min`;
      return { transcripts: answer.limit ? `${minutes(answer.usage)} of ${minutes(answer.limit)} used` : `${minutes(answer.usage)} used, no limit`, recording: str(answer.eligibility) };
    }
    const { id } = await targetOf(parsed);
    const block = dict(await api.call("rest-meeting-status", { path: { id } }));
    const note = dict(block.meeting_notes);
    if (block.type !== "meeting_notes") fail("NOT_FOUND", `${link(id)} is no meeting note`, [`Run \`${BIN} meeting list\` for your meeting notes`]);
    return { note: link(id), title: dicts(note.title).map((piece) => str(piece.plain_text)).join(""), state: str(note.status, "nothing was recorded: it is a note written by hand"), last_change: time(Date.parse(str(block.last_edited_time))), help: [`\`${BIN} meeting show ${short(id)}\` reads it`] };
  },
};

const group: Group = {
  name: "meeting",
  summary: "Meeting notes: list, read with summary, to-dos and transcript, make, link to a calendar event, write from a recording",
  subcommands: { list: notes, show, create, link: attach, transcribe, status, convert },
  fallback: "list",
};

export default group;

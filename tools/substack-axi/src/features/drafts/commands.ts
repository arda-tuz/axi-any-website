import { defineHandOver, dict, dicts, flagString, head, moves, num, place, str, usage, view, type Command, type Dict, type Group, type Output, type Parsed } from "axi-site-kit";
import { BY_PAGE, publishing } from "../../by-page.ts";
import { defineChange } from "../../change.ts";
import { attachFlags, draftSteps, whoCan, whoFlag } from "../../compose.ts";
import { attachment, BIN, HOME, short, when } from "../../format.ts";
import { defineList } from "../../listing.ts";
import { noteRef } from "../../refs.ts";
import { bodyText, treeOf } from "../../rich.ts";
import { site } from "../../site.ts";
import { needText, textFlags } from "../../text.ts";
import { api } from "./api.ts";

const meName = (): string => api.client().user?.name ?? "this account";

/** Drafts of notes. A draft becomes a note with the same id when it is published. */
const DRAFT = { name: "draft", desc: "The draft's id, `c-<id>` as `drafts list` prints it", required: true };
const PAGE = `${HOME}/home`;
const planned = (draft: Dict): string => (draft.trigger_at ? when(draft.trigger_at) : "-");
const load = async (given = ""): Promise<{ id: string; draft: Dict }> => {
  const id = noteRef(given);
  return { id, draft: dict(dict(await api.call("draft", { path: { id } })).draft) };
};
const name = (draft: Dict): string => `draft c-${str(draft.id)}: ${short(bodyText(draft), false, 120)}`;
const state = (draft: Dict): Record<string, string> => ({ text: bodyText(draft), publishes_at: planned(draft) });
/** What a change sends has to hold everything of the draft: Substack replaces it whole. */
const whole = (draft: Dict, change: Dict): Dict => ({ bodyJson: draft.body_json ?? treeOf(bodyText(draft)), attachmentIds: dicts(draft.attachments).map((a) => str(a.id)), tabId: "for-you", replyMinimumRole: str(draft.reply_minimum_role, "everyone"), ...change });

const list = defineList(
  { path: "drafts list", summary: "Your drafts of notes, the scheduled ones with their time", name: "drafts", noun: "draft", per: "20 drafts", columns: ["at", "publishes_at", "text", "has"], examples: [`${BIN} drafts`] },
  async (_parsed, full) => ({
    list: "drafts",
    view: view("your drafts of notes", "as Substack orders them"),
    ask: (cursor) => api.call("drafts", { query: { limit: "20", ...(cursor ? { cursor } : {}) } }),
    rows: (answer) => dicts(answer.drafts).map((draft) => ({ id: `c-${str(draft.id)}`, at: when(draft.updated_at ?? draft.date), publishes_at: planned(draft), text: short(bodyText(draft), full), has: dicts(draft.attachments).map((a) => str(a.type)).join(", ") || "-" })),
    next: (answer) => (answer.hasMore ? str(answer.nextCursor) : undefined),
    page: PAGE,
    open: `${BIN} drafts view <id>`,
    command: `${BIN} drafts list`,
    help: [`Run \`${BIN} drafts publish <id>\` to publish one now`],
  }),
);

const read: Command = {
  spec: { path: "drafts view", screen: "item", summary: "Read one draft whole", positionals: [DRAFT], examples: [`${BIN} drafts view c-420021733`] },
  run: async (parsed) => {
    const { id, draft } = await load(parsed.positionals[0]);
    return {
      ...head(view(`draft c-${id}`), { page: PAGE }),
      draft: { id: `c-${id}`, at: when(draft.updated_at ?? draft.date), publishes_at: planned(draft), text: bodyText(draft) || "-", ...(dicts(draft.attachments).length ? { has: dicts(draft.attachments).map(attachment) } : {}), who_can_reply: whoCan(str(draft.reply_minimum_role, "everyone")), ...(draft.parent_id ? { answers: `c-${str(draft.parent_id)}` } : {}) },
      ...place(site, `c-${id}`),
      ...moves([
        { action: "publish it now", command: `${BIN} drafts publish c-${id}` },
        { action: "change its text", command: `${BIN} drafts edit c-${id} --text "<text>"` },
        draft.trigger_at ? { action: "take its time away", command: `${BIN} drafts unschedule c-${id}` } : { action: "publish it at a time", command: `${BIN} drafts schedule c-${id} --at "<YYYY-MM-DD HH:MM>"` },
        { action: "delete it", command: `${BIN} drafts delete c-${id}` },
      ]),
    } as Output;
  },
};

const save = defineChange(api, {
  noDiff: `a new draft has no state before it: \`${BIN} drafts view <draft>\` shows it`,
  spec: { path: "drafts save", summary: "Keep a note as a draft; nobody else sees it", flags: [...textFlags("The note"), ...attachFlags, whoFlag], needs: ["text"], examples: [`${BIN} drafts save --text "An idea"`] },
  plan: async (parsed) => {
    const { steps, text, tree, says } = draftSteps(parsed);
    return {
      target: "your drafts of notes",
      effect: `keep as a draft: ${[text, ...says].filter(Boolean).join("; with ")}`,
      steps,
      done: "kept the draft",
      whole: true,
      sets: { text: bodyText({ body_json: tree }) },
      after: (answer) => ({ draft: `c-${str(dict(answer).id)}`, text: bodyText(dict(answer)) }),
      check: `${BIN} drafts list`,
      help: [`Publish it: \`${BIN} drafts publish <the draft's id>\``, `Delete it: \`${BIN} drafts delete <the draft's id>\``],
    };
  },
});

/** A time as the caller writes it, always UTC unless it names a zone; the page plans up to months ahead, never the past. */
function timeOf(parsed: Parsed): string {
  const given = flagString(parsed, "at") ?? usage("the time is missing", ['Give --at "2027-01-15 09:30" (UTC), or with a zone: "2027-01-15T09:30+03:00"']);
  const text = given.trim().replace(" ", "T");
  const time = Date.parse(/(?:Z|[+-]\d{2}:?\d{2})$/i.test(text) ? text : `${text}Z`);
  if (Number.isNaN(time) || !/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}/.test(text)) usage(`'${given}' is no time`, ['Write it as "2027-01-15 09:30" (UTC) or "2027-01-15T09:30+03:00"']);
  if (time <= Date.now()) usage(`${when(time)} UTC is over already`);
  return new Date(time).toISOString();
}

const change = (path: string, summary: string, own: { flags?: Command["spec"]["flags"]; needs?: string[]; notes?: string[]; example: string }, make: (parsed: Parsed, draft: Dict) => { effect: string; done: string; body: Dict; sets: Record<string, string> }): Command =>
  defineChange(api, {
    spec: { path, summary, positionals: [DRAFT], ...(own.flags ? { flags: own.flags } : {}), ...(own.needs ? { needs: own.needs } : {}), notes: own.notes ?? [], examples: [`${BIN} ${path} ${own.example}`] },
    plan: async (parsed) => {
      if (path === "drafts schedule") timeOf(parsed);
      if (path === "drafts edit") needText(parsed);
      const { id, draft } = await load(parsed.positionals[0]);
      const { effect, done, body, sets } = make(parsed, draft);
      const before = state(draft);
      return {
        target: name(draft),
        effect,
        operation: "draft-edit",
        input: { path: { id }, body: whole(draft, body) },
        done,
        sets,
        first: before,
        read: async () => state((await load(id)).draft),
        settle: true,
        noop: () => (Object.entries(sets).every(([key, value]) => before[key] === value) ? "the draft is already so" : undefined),
        check: `${BIN} drafts view c-${id}`,
      };
    },
  });

const edit = change("drafts edit", "Change the text of a draft", { flags: textFlags("The new text, whole"), needs: ["text"], notes: ["Its pictures, links, polls and time stay"], example: 'c-420021733 --text "A better idea"' }, (parsed, draft) => {
  const tree = treeOf(needText(parsed));
  return { effect: `change its text to: ${bodyText({ body_json: tree })}`, done: "changed the draft", body: { bodyJson: tree, ...(draft.trigger_at ? { trigger_at: draft.trigger_at } : {}) }, sets: { text: bodyText({ body_json: tree }) } };
});
const schedule = change(
  "drafts schedule",
  "Let Substack publish a draft at a time",
  { flags: [{ name: "at", type: "string", value: "<time>", desc: 'When: "2027-01-15 09:30" is UTC; with a zone: "2027-01-15T09:30+03:00"' }], needs: ["at"], example: 'c-420021733 --at "2027-01-15 09:30"' },
  (parsed) => {
    const at = timeOf(parsed);
    return { effect: `publish it on ${when(at)} UTC`, done: `it will be published on ${when(at)} UTC`, body: { trigger_at: at }, sets: { publishes_at: when(at) } };
  },
);
const unschedule = change("drafts unschedule", "Take the time of a draft away; it stays a draft", { example: "c-420021733" }, () => ({ effect: "keep it as a draft without a time", done: "it stays a draft without a time", body: { trigger_at: null }, sets: { publishes_at: "-" } }));

const publish = defineHandOver({
  spec: { path: "drafts publish", summary: "Publish a draft now: prints the one step for a browser, because Substack takes a note from its own page only", positionals: [DRAFT], notes: [`At a time, without a browser: \`${BIN} drafts schedule\``], examples: [`${BIN} drafts publish c-420021733`] },
  plan: async (parsed) => {
    const { id, draft } = await load(parsed.positionals[0]);
    return { ...publishing(id, draft, meName()), because: `not published: ${BY_PAGE}` };
  },
});

const remove = defineChange(api, {
  noDiff: `what is deleted has no state after it: the answer prints its text, and \`${BIN} drafts list\` no longer shows it`,
  spec: { path: "drafts delete", summary: "Delete a draft", positionals: [DRAFT], notes: ["It cannot be brought back"], examples: [`${BIN} drafts delete c-420021733`] },
  plan: async (parsed) => {
    const { id, draft } = await load(parsed.positionals[0]);
    return { target: name(draft), effect: "delete it for good", operation: "draft-delete", input: { path: { id } }, done: "deleted the draft", sets: { deleted: "yes" }, check: `${BIN} drafts list`, help: [`Its text was: ${bodyText(draft)}`] };
  },
});

const drafts: Group = { name: "drafts", summary: "Notes that are not published yet: keep, change, schedule, publish, delete", subcommands: { list, view: read, save, edit, schedule, unschedule, publish, delete: remove }, fallback: "list" };
export default drafts;

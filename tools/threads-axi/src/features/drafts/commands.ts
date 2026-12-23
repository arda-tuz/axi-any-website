import { dict, dicts, fail, flagString, str, usage, type Command, type Dict, type FlagSpec, type Group, type Parsed, type PositionalSpec, type State, type WritePlan } from "axi-site-kit";
import { homeTabs } from "../../around.ts";
import { defineChange } from "../../change.ts";
import { checkText, topicFlag, topicOf, whoFlag, whoOf, whoWords } from "../../compose.ts";
import { BIN, HOME, idOf, short, some, when } from "../../format.ts";
import { defineList } from "../../listing.ts";
import { loadPost } from "../../refs.ts";
import { needText, textFlags } from "../../text.ts";
import { api, ask, input } from "./api.ts";

/** Drafts, and drafts with a time: Threads keeps both in one list. */
const DRAFT: PositionalSpec = { name: "draft", desc: "A draft: its number from `drafts list` or `drafts scheduled`", required: true };
const AT: FlagSpec = { name: "at", type: "string", value: "<time>", desc: "When Threads publishes it, in UTC: `2027-01-05 09:30`, or from now: `90m`, `3h`, `2d`" };
const QUOTES: FlagSpec = { name: "quotes", type: "string", value: "<post>", desc: "The post it quotes" };

const allDrafts = async (): Promise<Dict[]> => dicts(dict(dict((await ask("drafts-all")).xth_threads_viewer).drafts).nodes);
const partsOf = (draft: Dict): Dict[] => dicts(dict(draft.draft_thread_items).nodes);
const timed = (draft: Dict): boolean => str(draft.schedule_publish_status) === "SCHEDULED";
const textIn = (draft: Dict): string => partsOf(draft).map((part) => str(part.text)).join("\n---\n");
const nameOf = (draft: Dict): string => `draft ${str(draft.id)}: "${short(textIn(draft), false, 90)}"`;
const stateOf = (draft?: Dict): Record<string, string> => (draft ? { text: textIn(draft), publishes: timed(draft) ? `${when(draft.schedule_publish_time)} UTC` : "not by itself", who_can_reply: whoWords(draft.reply_control) } : { text: "(none)" });

async function findDraft(given = ""): Promise<Dict> {
  const all = await allDrafts();
  return all.find((one) => str(one.id) === given.trim()) ?? fail("NOT_FOUND", `there is no draft '${given}'`, [all.length ? `There are: ${all.map(nameOf).join("; ")}` : "There are no drafts"]);
}
/** The time in seconds. A day that no calendar has is a mistake: JavaScript would count it on into the next month. */
function timeOf(parsed: Parsed): number {
  const given = flagString(parsed, "at")?.trim() ?? usage("--at is missing: when shall Threads publish it?");
  const span = /^(\d+)\s*([mhd])$/.exec(given);
  const [, day, clock = "00:00", zone = "Z"] = /^(\d{4}-\d\d-\d\d)(?:[T ](\d\d:\d\d(?::\d\d)?) ?(Z|[+-]\d\d:?\d\d)?)?$/i.exec(given) ?? [];
  if (!span && !day) usage(`'${given}' is no time`, ["Write `2027-01-05 09:30` (UTC), or a span from now: `90m`, `3h`, `2d`"]);
  const midnight = Date.parse(`${day}T00:00Z`);
  const there = span || (Number.isFinite(midnight) && new Date(midnight).toISOString().startsWith(day as string));
  const time = span ? Date.now() + Number(span[1]) * { m: 60_000, h: 3_600_000, d: 86_400_000 }[span[2] as "m" | "h" | "d"] : Date.parse(`${day}T${clock}${zone.toUpperCase()}`);
  if (!there || !Number.isFinite(time)) usage(`there is no such time: '${given}'`, ["Look at the day of the month and the hour"]);
  if (time < Date.now()) usage(`${when(time)} UTC is in the past`);
  return Math.floor(time / 1000);
}

/** One post of a draft as the composer sends it. */
const item = (text: string, { quotes = "", topic = "" } = {}): Dict => ({
  all_media_usertags: null, animated_image_attachment: null, attachment_upload_id: null, best_of_threads_attachment: null, custom_accessibility_caption: null, gen_ai_detection_method: null, inline_stickers: [], is_ghost_post: false, is_paid_partnership: false, is_spoiler_media: false, poll_attachment: null,
  quoted_post_id: quotes || null, snippet_attachment: null, tag_header: topic ? { display_text: topic } : null, text,
});
const whole = (items: Dict[], who: string): Dict => ({ crossreshare_to_ig_config: null, draft_thread_items: items, fediverse_composer_enabled: false, is_meta_only: false, is_reply_approval_enabled: false, is_threads_buddies_post: false, limit_by_region: [], reply_control: who });
/** `--text`, where a line of three dashes starts the next post. */
const textsOf = (parsed: Parsed): string[] => {
  const texts = needText(parsed).split(/^---[ \t]*$/m).map((text) => text.trim());
  texts.forEach((text, i) => {
    if (!text) usage(`post ${i + 1} of the draft is empty`);
    checkText(text, texts.length > 1 ? `post ${i + 1}` : "the text");
  });
  return texts;
};
const WHAT = "The post. A line of three dashes (---) starts the next post of a thread";
const madeId = (answer: unknown): string => str(dict(dict(dict(answer).xth_create_draft_thread).draft_thread).id);

const list = (path: "list" | "scheduled", summary: string): Command =>
  defineList({ path: `drafts ${path}`, summary, name: "drafts", noun: "draft", per: "all of them", columns: path === "list" ? ["text", "posts", "quotes", "changed"] : ["text", "publishes", "posts", "quotes", "status"], examples: [`${BIN} drafts ${path}`] }, async (_parsed, full) => ({
    list: `drafts ${path}`,
    view: path === "list" ? "posts you wrote and did not publish, as Threads orders them" : "posts that Threads publishes by itself (times in UTC)",
    ask: () => ask("drafts-all"),
    rows: (answer) =>
      dicts(dict(dict(answer.xth_threads_viewer).drafts).nodes)
        .filter((draft) => (path === "scheduled") === ["SCHEDULED", "EXECUTING", "FAILED"].includes(str(draft.schedule_publish_status)))
        .map((draft) => {
          const parts = partsOf(draft);
          const files = parts.flatMap((part) => dicts(part.media_attachments)).length;
          return { id: str(draft.id), text: `${short(textIn(draft), full)}${files ? ` (with ${some(files, "file")})` : ""}`, publishes: when(draft.schedule_publish_time), posts: parts.length, quotes: parts.map((part) => dict(part.quoted_post)).filter((post) => post.pk).map(idOf).join(", ") || "-", status: str(draft.schedule_publish_status, "-").toLowerCase(), changed: when(draft.update_time) };
        }),
    page: `${HOME}/drafts/`,
    tabs: homeTabs(""),
    open: `${BIN} drafts edit <id> --text "<text>"`,
    command: `${BIN} drafts ${path}`,
    help: path === "list" ? [`Give one a time: \`${BIN} drafts reschedule <id> --at "<time>"\``] : [`Take the time away: \`${BIN} drafts unschedule <id>\``],
  }));

/** What `save` and `schedule` share. */
async function fresh(parsed: Parsed): Promise<Pick<WritePlan, "input"> & { texts: string[]; who: string }> {
  const texts = textsOf(parsed);
  const quotes = flagString(parsed, "quotes");
  const [, who] = whoOf(parsed);
  const quoted = quotes ? (await loadPost(quotes)).id : "";
  return { texts, who, input: input("drafts-create", whole(texts.map((text, i) => item(text, i ? {} : { quotes: quoted, topic: topicOf(parsed) ?? "" })), who)) };
}
const flat = (text: string): string => text.replace(/\s+/g, " ").trim();
/** The draft with this text that came or changed since: for a request that Threads answered with an error. */
const draftSince = async (texts: string[], since: number): Promise<Dict | undefined> => (await allDrafts()).find((one) => Number(one.update_time) >= since && flat(textIn(one)) === flat(texts.join("\n---\n")));
/** The clock of this computer may be some seconds before that of Threads. */
const now = (): number => Date.now() / 1000 - 10;
const save = defineChange(api, {
  spec: { path: "drafts save", summary: "Keep a post or a thread as a draft", flags: [...textFlags(WHAT), QUOTES, topicFlag, whoFlag], needs: ["text"], notes: ["Pictures and polls: Threads' page adds them to the draft"], examples: [`${BIN} drafts save --text "Not yet"`, `${BIN} drafts save --text-file ./thread.txt`] },
  noDiff: `a new draft has no state before it: \`${BIN} drafts list\` shows it`,
  plan: async (parsed) => {
    const { texts, input: sent } = await fresh(parsed);
    const since = now();
    const state = (id: string): State => ({ id, page: `${HOME}/drafts/` });
    return { target: "a new draft", effect: `keep ${some(texts.length, "post")}: "${short(texts.join(" / "), true)}"`, operation: "drafts-create", input: sent as WritePlan["input"] & object, done: "draft kept", sets: {}, whole: true, after: (answer) => state(madeId(answer)), check: `${BIN} drafts list`, next: ({ id }) => [`Give it a time: \`${BIN} drafts reschedule ${id} --at "<time>"\``, `Undo: \`${BIN} drafts delete ${id}\``], find: async () => {
      const draft = await draftSince(texts, since);
      return draft && { now: state(str(draft.id)), done: true };
    } };
  },
});
const SET = (draft_id: string, time: number, state = "SCHEDULED"): Dict => ({ input: { draft_id, schedule_publish_state: state, schedule_publish_time: time } });
const schedule = defineChange(api, {
  spec: { path: "drafts schedule", summary: "Let Threads publish a post or a thread by itself at a time", flags: [...textFlags(WHAT), AT, QUOTES, topicFlag, whoFlag], needs: ["text", "at"], examples: [`${BIN} drafts schedule --text "Happy new year" --at "2027-01-01 00:00"`, `${BIN} drafts schedule --text "Later" --at 3h`] },
  noDiff: `a new post has no state before it: \`${BIN} drafts scheduled\` shows it`,
  plan: async (parsed) => {
    const time = timeOf(parsed);
    const { texts, input: sent } = await fresh(parsed);
    const since = now();
    let id = "";
    return {
      target: "a new post with a time",
      effect: `publish ${some(texts.length, "post")} at ${when(time)} UTC: "${short(texts.join(" / "), true)}"`,
      steps: [
        { says: "keep it as a draft", operation: "drafts-create", input: sent as WritePlan["input"] & object },
        { says: "give it the time", operation: "drafts-schedule", input: input("drafts-schedule", SET("(the number of the draft)", time)), from: (answers) => input("drafts-schedule", SET((id = madeId(answers[0])), time)) },
      ],
      done: `Threads publishes it at ${when(time)} UTC`,
      sets: { publishes: `${when(time)} UTC` },
      whole: true,
      after: (answer) => {
        const set = dict(dict(answer).xdt_text_app_schedule_draft);
        return { id, publishes: str(set.schedule_publish_status) === "SCHEDULED" ? `${when(set.schedule_publish_time)} UTC` : "not by itself" };
      },
      check: `${BIN} drafts scheduled`,
      next: (state) => (state.publishes === "not by itself" ? [`It is a draft without a time. Give it one: \`${BIN} drafts reschedule ${state.id} --at "${when(time)}"\``, `Or delete it: \`${BIN} drafts delete ${state.id}\``] : [`Undo, and keep it as a draft: \`${BIN} drafts unschedule ${state.id}\``, `Undo for good: \`${BIN} drafts delete ${state.id}\``]),
      find: async () => {
        const draft = id ? (await allDrafts()).find((one) => str(one.id) === id) : await draftSince(texts, since);
        if (!draft) return undefined;
        const { publishes = "" } = stateOf(draft);
        return { now: { id: str(draft.id), publishes }, done: publishes === `${when(time)} UTC` };
      },
    };
  },
});
const edit = defineChange(api, {
  spec: { path: "drafts edit", summary: "Give a draft another text, or change who can reply", positionals: [DRAFT], flags: [...textFlags(WHAT), whoFlag], notes: ["Its time, its quote and its topic stay"], examples: [`${BIN} drafts edit 1100000000000001 --text "Better words"`] },
  plan: async (parsed) => {
    const draft = await findDraft(parsed.positionals[0]);
    const id = str(draft.id);
    const parts = partsOf(draft);
    const texts = flagString(parsed, "text") ?? flagString(parsed, "text-file") ? textsOf(parsed) : parts.map((part) => str(part.text));
    if (!flagString(parsed, "text") && !flagString(parsed, "text-file") && !flagString(parsed, "who")) usage("nothing to change", ['Give --text "...", --text-file <path> or --who <who>']);
    // The request replaces the draft; what it does not send is gone.
    if (parts.some((part) => dicts(part.media_attachments).length || part.poll_attachment || part.animated_image_attachment)) usage("the draft holds pictures or a poll, and they would be lost: Threads replaces the whole draft", [`Change it in the page: ${HOME}/drafts/`]);
    const who = flagString(parsed, "who") ? whoOf(parsed)[1] : str(draft.reply_control).toLowerCase();
    const items = texts.map((text, i) => item(text, { quotes: str(dict(parts[i]?.quoted_post).pk), topic: str(dict(parts[i]?.tag_header).display_text) || str(dict(parts[i]?.tag_header).display_name) }));
    return { target: nameOf(draft), effect: `text "${short(texts.join(" / "), true)}", who can reply: ${whoWords(who)}`, operation: "drafts-update", input: input("drafts-update", { draft_thread_id: id, ...whole(items, who) }), done: "draft changed", sets: { text: texts.join("\n---\n"), who_can_reply: whoWords(who) }, first: stateOf(draft), read: async () => stateOf((await allDrafts()).find((one) => str(one.id) === id)), settle: true, check: `${BIN} drafts ${timed(draft) ? "scheduled" : "list"}` };
  },
});
const reschedule = defineChange(api, {
  spec: { path: "drafts reschedule", summary: "Give a draft a time, or a scheduled post another one", positionals: [DRAFT], flags: [AT], needs: ["at"], examples: [`${BIN} drafts reschedule 1100000000000001 --at "2027-01-05 09:30"`] },
  plan: async (parsed) => {
    const time = timeOf(parsed);
    const draft = await findDraft(parsed.positionals[0]);
    const id = str(draft.id);
    return { target: nameOf(draft), effect: `Threads publishes it at ${when(time)} UTC`, operation: "drafts-schedule", input: input("drafts-schedule", SET(id, time)), done: `Threads publishes it at ${when(time)} UTC`, sets: { publishes: `${when(time)} UTC` }, first: stateOf(draft), read: async () => stateOf((await allDrafts()).find((one) => str(one.id) === id)), settle: true, check: `${BIN} drafts scheduled`, help: [`Undo: \`${BIN} drafts unschedule ${id}\``] };
  },
});
const unschedule = defineChange(api, {
  spec: { path: "drafts unschedule", summary: "Take the time from a scheduled post; it stays as a draft", positionals: [DRAFT], examples: [`${BIN} drafts unschedule 1100000000000001`] },
  plan: async (parsed) => {
    const draft = await findDraft(parsed.positionals[0]);
    const id = str(draft.id);
    const first = stateOf(draft);
    return { target: nameOf(draft), effect: "no time; it stays as a draft", operation: "drafts-schedule", input: input("drafts-schedule", SET(id, Number(draft.schedule_publish_time) || 0, "CANCELLED")), done: "it has no time any more", sets: { publishes: "not by itself" }, first, read: async () => stateOf((await allDrafts()).find((one) => str(one.id) === id)), settle: true, noop: () => (timed(draft) ? undefined : "it has no time already"), check: `${BIN} drafts list` };
  },
});
const remove = defineChange(api, {
  spec: { path: "drafts delete", summary: "Delete a draft or a scheduled post, for good", positionals: [DRAFT], examples: [`${BIN} drafts delete 1100000000000001`] },
  plan: async (parsed) => {
    const draft = await findDraft(parsed.positionals[0]);
    const id = str(draft.id);
    return { target: nameOf(draft), effect: "deleted for good", operation: "drafts-delete", input: input("drafts-delete", { draft_thread_id: id }), done: "draft deleted", sets: { text: "(none)" }, first: stateOf(draft), read: async () => stateOf((await allDrafts()).find((one) => str(one.id) === id)), settle: true, check: `${BIN} drafts list` };
  },
});

const drafts: Group = { name: "drafts", summary: "Drafts and scheduled posts", subcommands: { list: list("list", "Your drafts"), scheduled: list("scheduled", "The posts that Threads publishes by itself at their time"), save, schedule, edit, reschedule, unschedule, delete: remove }, fallback: "list" };
export default drafts;

import { defineWrite, dict, dicts, fail, flagBool, flagList, flagString, head, listView, moves, num, place, str, strings, usage, view, type Command, type Dict, type FlagSpec, type Output, type Parsed, type State, type WritePlan } from "axi-site-kit";
import { tabLine } from "../../around.ts";
import { site } from "../../site.ts";
import { checkedHtml, plainHtml } from "../../compose.ts";
import { BIN, htmlText } from "../../piazza.ts";
import { localFile } from "../../text.ts";
import { api } from "./api.ts";
import { careersTabs, DASHBOARD, JOIN_CMD, organize, published, readDashboard, type Dashboard } from "./network.ts";

/**
 * What the network's screens let a student do beside reading them: follow and hide a company, a company's own
 * page and the upvote of an employee's story (students_company_dashboard_new.js, company_profile.js), RSVP
 * (datastore.js), the conversation's reply, spam, block and read marks (messages.js), the message to a
 * connected student (student_profile.js) and Job Postings (students_jobs.js). Companies or students see every
 * one of them, or may (a company's page counts its viewers), so none was ever sent: the requests are the page's
 * code, tested against the fake.
 */

const NETWORK = "Piazza Employer Network";
const UNDO: FlagSpec = { name: "undo", type: "boolean", desc: "Take it back" };
const dryRun = (parsed: Parsed): boolean => flagBool(parsed, "dry-run");

/** The page asks an account that is not published to accept the terms first; this tool leaves that to its own command. */
function needsPublished(d: Dashboard, what: string): void {
  if (!published(d.profile)) fail("FORBIDDEN", `the profile is not published: the page asks to accept the terms of the ${NETWORK} before ${what}`, [`Run \`${JOIN_CMD}\` to accept them and publish the profile, if the user wants that`]);
}

/** The state from what the plan read (`first`), and from the same read after the change. */
const states = <T>(first: T, again: () => Promise<T>, state: (now: T) => State): { first: State; read: () => Promise<State> } => ({ first: state(first), read: async () => state(await again()) });

/** A company of the page by its name, its id (co_...) or the last part of its address. */
function companyOf(d: Dashboard, wanted: string): Dict {
  const { shown, hidden } = organize(d);
  const key = wanted.trim().toLowerCase();
  const all = [...shown, ...hidden];
  const found = all.find((c) => [c.name, c.id, c.internal_id].some((one) => str(one).toLowerCase() === key));
  return found ?? fail("NOT_FOUND", `the network shows this account no company "${wanted}"`, [`The companies: ${all.map((c) => str(c.name)).join(", ") || "none"}`]);
}
const COMPANY = { name: "company", desc: "The company: its name, its id (co_...) or the last part of its address", required: true };

export const companyFollow = defineWrite(api, {
  spec: {
    path: "careers company-follow",
    summary: "Follow a company of the network (the card's plus), or stop following it with --undo",
    positionals: [COMPANY],
    flags: [UNDO],
    examples: [`${BIN} careers company-follow "Example Co" --dry-run`, `${BIN} careers company-follow "Example Co" --undo`],
    notes: ["Two requests: the network's page, then company.follow_unfollow {internal_id[, unfollow]}; then the page again for the result", "The company sees who follows it. The page asks for a published profile first"],
  },
  plan: async (parsed): Promise<WritePlan> => {
    const undo = flagBool(parsed, "undo");
    const d = await readDashboard();
    const company = companyOf(d, String(parsed.positionals[0]));
    needsPublished(d, "following a company");
    const id = str(company.internal_id);
    const wanted = undo ? "no" : "yes";
    return {
      target: `${str(company.name)} in the ${NETWORK}`,
      effect: undo ? "stop following the company" : "follow the company: it sees that the account does",
      operation: "careers-follow",
      input: { body: { internal_id: id, ...(undo ? { unfollow: true } : {}) } },
      done: `${undo ? "stopped following" : "followed"} ${str(company.name)}`,
      ...states(d, readDashboard, (now) => ({ following: strings(now.profile.following).includes(id) ? "yes" : "no" })),
      sets: { following: wanted },
      noop: (before) => (before.following === wanted ? `the account ${undo ? "does not follow" : "follows"} it already` : undefined),
      check: `${BIN} careers companies`,
    };
  },
});

export const companyHide = defineWrite(api, {
  spec: {
    path: "careers company-hide",
    summary: "Hide a company from the account's list (the card's x), or show it again with --undo",
    positionals: [COMPANY],
    flags: [UNDO],
    examples: [`${BIN} careers company-hide "Example Co" --dry-run`, `${BIN} careers company-hide "Example Co" --undo`],
    notes: ["Two requests: the network's page, then company.hide {id[, unhide]}; then the page again for the result"],
  },
  plan: async (parsed): Promise<WritePlan> => {
    const undo = flagBool(parsed, "undo");
    const d = await readDashboard();
    const company = companyOf(d, String(parsed.positionals[0]));
    const id = str(company.id);
    const wanted = undo ? "no" : "yes";
    return {
      target: `${str(company.name)} in the ${NETWORK}`,
      effect: undo ? "show the company in the list again" : "hide the company from the account's list",
      operation: "careers-hide",
      input: { body: { id, ...(undo ? { unhide: true } : {}) } },
      done: `${undo ? "shows" : "hid"} ${str(company.name)}${undo ? " again" : ""}`,
      ...states(d, readDashboard, (now) => ({ hidden: strings(now.profile.hidden).includes(id) ? "yes" : "no" })),
      sets: { hidden: wanted },
      noop: (before) => (before.hidden === wanted ? `it is ${undo ? "not hidden" : "hidden already"}` : undefined),
      check: `${BIN} careers companies${undo ? "" : " --hidden"}`,
    };
  },
});

// ---------------------------------------------------------------------------------------------
// A company's own page

/** The employees' stories of a company's page, in its order (the account's school first, then by name), answered questions only. */
function storiesOf(page: Dict): Array<{ alum: Dict; answer: Dict; index: number }> {
  const byName = (a: Dict, b: Dict): number => str(a.name).localeCompare(str(b.name));
  const alumni = Object.values(dict(page.alumni)).map(dict).sort((a, b) => Number(Boolean(b.my_school)) - Number(Boolean(a.my_school)) || byName(a, b));
  return alumni.flatMap((alum) => dicts(alum.answers).map((answer, index) => ({ alum, answer, index })).filter((one) => str(one.answer.a)));
}
const readCompany = async (company: Dict): Promise<Dict> => dict(await api.call("careers-company", { body: { internal_id: str(company.internal_id) } }));
const upvotes = (answer: Dict, me: string): State => ({ upvotes: String(num(answer.upvotes)), upvoted_by_the_account: strings(answer.upvoted_users).includes(me) ? "yes" : "no" });

export const company: Command = {
  spec: {
    path: "careers company",
    screen: "item",
    summary: "One company's page: its key details, about, culture, what its recruiters say and look for, employees' stories with their upvotes, product, news and links, and its upcoming events",
    positionals: [COMPANY],
    examples: [`${BIN} careers company "Example Co"`],
    notes: ["Two requests: the network's page, then company.get_profile_for_student {internal_id}. The page also counts a view (company.student_view_company), which this command never sends; whether the site counts the read itself is not known", "Photos and videos are given as links"],
  },
  run: async (parsed) => {
    const d = await readDashboard();
    const listed = companyOf(d, String(parsed.positionals[0]));
    const page = await readCompany(listed);
    const details = dict(page.key_details);
    const out: Output = { ...head(view(`${str(page.name) || str(listed.name)} in the ${NETWORK}`, "the page's sections in its order"), { page: `${DASHBOARD}#/company_profile/${str(listed.internal_id)}` }), id: str(listed.internal_id), name: str(page.name) || str(listed.name), following: listed.following ? "yes" : "no" };
    out.key_details = {
      headquarters: str(details.location) || str(page.location),
      other_locations: str(details.offices) || str(page.location),
      size: `${str(details.size) || str(page.size)} Employees`,
      ...Object.fromEntries((["industry", "visa", "hiring", "positions"] as const).filter((key) => str(details[key])).map((key) => [key === "visa" ? "visa_sponsorship" : key, str(details[key])])),
    };
    const section = (name: string, text: unknown): void => {
      const shown = htmlText(text);
      if (shown) out[name] = shown;
    };
    const social = Object.entries(dict(page.social_links)).filter(([, link]) => str(link));
    if (social.length) out.links = Object.fromEntries(social.map(([name, link]) => [name, str(link)]));
    section("about", page.about);
    section("culture", page.culture);
    const said = dicts(page.what_recruiters_say).filter((one) => str(one.a));
    if (said.length) out.what_recruiters_say = said.map((one) => ({ question: str(one.q), answer: htmlText(one.a) }));
    section("what_we_look_for", page.requirements);
    const me = str(d.profile.user_id);
    const stories = storiesOf(page);
    if (stories.length) out.stories = stories.map(({ alum, answer }, i) => ({ story: i + 1, employee: str(alum.name), title: str(alum.title), school: str(alum.school), question: str(answer.q), answer: htmlText(answer.a), upvotes: num(answer.upvotes), upvoted_by_the_account: upvotes(answer, me).upvoted_by_the_account }));
    section("product", page.product);
    const news = dicts(page.links);
    if (news.length) out.news = news.map((one) => ({ title: str(one.text), text: htmlText(one.blob), url: str(one.url) }));
    const quora = dicts(page.quora);
    if (quora.length) out.quora_answers = quora.map((one) => ({ title: str(one.title), summary: htmlText(one.summary), url: str(one.link) }));
    if (list(page.images).length) out.photos = list(page.images);
    const videos = dicts(page.videos);
    if (videos.length) out.videos = videos.map((one) => `${str(one.title)} (https://www.youtube.com/watch?v=${str(one.id)})`);
    const quoted = `"${str(listed.name)}"`;
    const isHidden = strings(d.profile.hidden).includes(str(listed.id));
    return {
      ...out,
      ...place(site, str(listed.internal_id)),
      ...moves([
        listed.following ? { action: "stop following it", command: `${BIN} careers company-follow ${quoted} --undo` } : { action: "follow it (it sees that the account does)", command: `${BIN} careers company-follow ${quoted}` },
        isHidden ? { action: "show it in the list again", command: `${BIN} careers company-hide ${quoted} --undo` } : { action: "hide it from the account's list", command: `${BIN} careers company-hide ${quoted}` },
        ...(stories.length ? [{ action: "upvote a story", command: `${BIN} careers company-upvote ${quoted} <story>` }] : []),
        { action: "see its job postings", command: `${BIN} careers jobs --company ${quoted}` },
      ]),
    };
  },
};
const list = (value: unknown): string[] => (Array.isArray(value) ? value.map((one) => (typeof one === "string" ? one : str(dict(one).url))).filter(Boolean) : []);

export const companyUpvote = defineWrite(api, {
  spec: {
    path: "careers company-upvote",
    summary: "Upvote an employee's story on a company's page, or take the upvote back with --undo",
    positionals: [COMPANY, { name: "story", desc: "The story's number in `careers company <company>`", required: true }],
    flags: [UNDO],
    examples: [`${BIN} careers company-upvote "Example Co" 1 --dry-run`],
    notes: ["Three requests: the network's page, the company's page, then company.upvote_experience_handler {alum_id, internal_id, index, downvote}; then the company's page again for the result"],
  },
  plan: async (parsed): Promise<WritePlan> => {
    const undo = flagBool(parsed, "undo");
    const d = await readDashboard();
    const listed = companyOf(d, String(parsed.positionals[0]));
    const me = str(d.profile.user_id);
    const first = storiesOf(await readCompany(listed));
    const story = first[Number(parsed.positionals[1]) - 1];
    if (!story) fail("NOT_FOUND", `${str(listed.name)} has no story ${String(parsed.positionals[1])}`, [first.length ? `Its stories: 1 to ${first.length} (\`${BIN} careers company "${str(listed.name)}"\`)` : "Its page has no story"]);
    const wanted = undo ? "no" : "yes";
    return {
      target: `the story of ${str(story.alum.name)} at ${str(listed.name)}: "${str(story.answer.q)}"`,
      effect: undo ? "take the account's upvote back" : "upvote the story",
      operation: "careers-upvote",
      input: { body: { alum_id: str(story.alum.id), internal_id: str(listed.internal_id), index: story.index, downvote: undo } },
      done: undo ? "took the upvote back" : "upvoted the story",
      ...states<Dict>(story.answer, async () => storiesOf(await readCompany(listed)).find((one) => one.alum.id === story.alum.id && one.index === story.index)?.answer ?? {}, (now) => upvotes(now, me)),
      sets: { upvoted_by_the_account: wanted },
      noop: (before) => (before.upvoted_by_the_account === wanted ? `the account ${undo ? "has not upvoted" : "upvoted"} it already` : undefined),
      check: `${BIN} careers company "${str(listed.name)}"`,
    };
  },
});

// ---------------------------------------------------------------------------------------------
// RSVP

export const rsvp = defineWrite(api, {
  spec: {
    path: "careers rsvp",
    summary: "RSVP to an employer event of the network, or take it back with --undo (the event's RSVP and Un-RSVP)",
    positionals: [{ name: "event", desc: "The event's id from `careers events`", required: true }],
    flags: [UNDO],
    examples: [`${BIN} careers rsvp kevt0000000001 --dry-run`],
    notes: ["Three requests: the network's page and the events, then company_event.follow_unfollow_event {event_id[, unfollow]} (company_event_v2.rsvp for an event whose id holds ev2); then the page again for the result", "The company and the other attendees see the account's name. The page asks for a published profile before an RSVP"],
  },
  plan: async (parsed): Promise<WritePlan> => {
    const undo = flagBool(parsed, "undo");
    const id = String(parsed.positionals[0]).trim();
    const [d, answer] = await Promise.all([readDashboard(), api.call("careers-events", { body: {} })]);
    const event = dicts(answer).find((one) => str(one.id) === id) ?? fail("NOT_FOUND", `the network has no event ${id} for this account`, [`Run \`${BIN} careers events\` for the events and their ids`]);
    if (!undo) needsPublished(d, "an RSVP");
    const wanted = undo ? "not RSVP'd" : "RSVP'd";
    return {
      target: `"${str(event.title)}" (${str(event.start_date_str) || str(event.start_date)}) in the ${NETWORK}`,
      effect: undo ? "take the RSVP back" : "RSVP: the company and the other attendees see the account's name",
      operation: id.includes("ev2") ? "careers-rsvp-v2" : "careers-rsvp",
      input: { body: { event_id: id, ...(undo ? { unfollow: true } : {}) } },
      done: undo ? "took the RSVP back" : "RSVP'd",
      ...states(d, readDashboard, (now) => ({ rsvp: now.following.includes(id) ? "RSVP'd" : "not RSVP'd" })),
      sets: { rsvp: wanted },
      noop: (before) => (before.rsvp === wanted ? `the account ${undo ? "has no RSVP for" : "RSVP'd to"} it already` : undefined),
      check: `${BIN} careers events`,
    };
  },
});

// ---------------------------------------------------------------------------------------------
// Messages: what an open conversation offers

/** The page tells what a conversation's other side is by the start of its id (`getTypeOfId`). */
const typeOf = (id: string): "campaign" | "company" | "company_user" | "student" => (id.startsWith("cc_") ? "campaign" : id.startsWith("co_") ? "company" : id.startsWith("cu_") ? "company_user" : "student");
/** `getSecondaryUserId`: the third part of a key of three parts, else the key itself. */
const otherOf = (key: string): string => (key.split(":").length === 3 ? (key.split(":")[2] as string) : key);

const KEY = { name: "key", desc: "The conversation's key from `careers messages`", required: true };
async function conversationOf(key: string): Promise<Dict | undefined> {
  for (const box_type of ["inbox", "outbox"]) {
    let updated_before: number | undefined;
    for (;;) {
      const answer = dict(await api.call("careers-conversations", { body: { box_type, limit: 20, ...(updated_before ? { updated_before } : {}) } }));
      const rows = dicts(answer.conversations);
      const found = rows.find((one) => str(one.conversation_key) === key);
      if (found) return found;
      const next = num(rows.at(-1)?.[box_type === "inbox" ? "last_other" : "last_mine"]);
      if (rows.length < 20 || !next || next === updated_before) break;
      updated_before = next;
    }
  }
  return undefined;
}
async function theConversation(parsed: Parsed): Promise<{ key: string; c: Dict; who: string }> {
  const key = String(parsed.positionals[0]).trim();
  const c = (await conversationOf(key)) ?? fail("NOT_FOUND", `no conversation with key '${key}' in the Inbox or the Outbox`, [`Run \`${BIN} careers messages\` for the conversations and their keys`]);
  const user = dict(c.secondary_user);
  return { key, c, who: [str(user.name), str(user.affiliation)].filter(Boolean).join(" - ") };
}
/** The text of a message as the page's editor sends it: HTML without line breaks. */
function messageHtml(parsed: Parsed): string {
  const text = flagString(parsed, "text") ?? "";
  if (!text.trim()) usage("a message needs --text");
  const html = flagBool(parsed, "html") ? checkedHtml(text, "--text") : text.split(/\n{2,}/).map((part) => `<p>${plainHtml(part).replace(/\n/g, "<br />")}</p>`).join("");
  return html.replace(/\n/g, "");
}
const TEXT: FlagSpec[] = [
  { name: "text", type: "string", value: "<text>", desc: "The message, as plain text" },
  { name: "html", type: "boolean", desc: "--text is HTML, as the page's editor writes it" },
];

export const messageReply = defineWrite(api, {
  spec: {
    path: "careers message-reply",
    summary: "Reply in a conversation with an employer or a student (Send)",
    positionals: [KEY],
    flags: [...TEXT, { name: "attach", type: "string", value: "<file>", desc: "A file to send with it" }],
    examples: [`${BIN} careers message-reply <key> --text "Thank you, I am interested." --dry-run`],
    notes: ["Three requests: the network's page, the conversations, then memo.send_message_student_cu (an employer), _campaign or _student; with --attach the upload before it; then the conversations again for the result", "It reaches the other side at once and cannot be taken back. The page has no reply for a blocked conversation, a resume request or a request to connect"],
  },
  plan: async (parsed): Promise<WritePlan> => {
    const content = messageHtml(parsed);
    const path = flagString(parsed, "attach");
    const file = path === undefined ? undefined : localFile(path, "the attachment");
    const [d, { key, c, who }] = await Promise.all([readDashboard(), theConversation(parsed)]);
    needsPublished(d, "a reply");
    if ((c.can_message !== undefined && c.can_message !== "yes") || ["resume_request", "connect_request"].includes(str(c.type)) || c.no_reply) fail("FORBIDDEN", `replies are disabled in this conversation with ${who}`, [c.can_message === "blocked" ? `Run \`${BIN} careers message-block ${key} --undo\` to unblock the company first` : `Run \`${BIN} careers messages --show ${key}\` to read it`]);
    const other = otherOf(key) === key ? str(c.secondary_user_id) : otherOf(key);
    const type = typeOf(other);
    if (type === "company") fail("FORBIDDEN", "the page sends no reply to this kind of conversation");
    const share = dict(dict(d.profile.company)[str(c.company_id)]).share_contact;
    const uid = str(d.profile.user_id);
    const sent = file && !dryRun(parsed) ? dict(await api.call("careers-message-attachment", { query: { uid }, files: { attach: { name: file.name, data: file.bytes, type: file.type } } })) : undefined;
    return {
      target: `the conversation with ${who}`,
      effect: `send the message to ${who}${file ? `, with ${file.name} (sent first: the upload)` : ""}`,
      operation: type === "campaign" ? "careers-reply-campaign" : type === "student" ? "careers-message-student" : "careers-reply-employer",
      input: { body: { secondary_id: other, content, ...(share === undefined ? {} : { share_contact: share }), ...(sent ? { attachment_url: str(sent.attachment_url), attachment_name: str(sent.attachment_name) } : {}) } },
      done: `sent the message to ${who}`,
      ...states(c, async () => (await conversationOf(key)) ?? {}, (now) => ({ messages: String(dicts(now.messages).length), last_message: htmlText(dicts(now.messages).at(-1)?.content), last_attachment: str(dicts(now.messages).at(-1)?.attachment_name) || "none" })),
      sets: { messages: String(dicts(c.messages).length + 1), last_message: htmlText(content), last_attachment: file?.name ?? "none" },
      check: `${BIN} careers messages --show ${key}`,
    };
  },
});

/** The three switches of a conversation. */
export const messageRead = defineWrite(api, {
  spec: {
    path: "careers message-read",
    summary: "Mark a conversation read, as opening it on the page does",
    positionals: [KEY],
    examples: [`${BIN} careers message-read <key> --dry-run`],
    notes: ["Two requests: the conversations, then memo.student_mark_conversation_read; then the conversations again. The page has no way back to unread"],
  },
  plan: async (parsed): Promise<WritePlan> => {
    const { key, c, who } = await theConversation(parsed);
    const id = str(c.secondary_user_id);
    return {
      target: `the conversation with ${who}`,
      effect: "mark it read",
      operation: "careers-message-read",
      input: { body: { secondary_id: id, secondary_user_type: typeOf(id), ...(c.type === undefined ? {} : { memo_type: str(c.type) }) } },
      done: "marked it read",
      ...states(c, async () => (await conversationOf(key)) ?? {}, (now) => ({ unread: now.unread === true ? "yes" : "no" })),
      sets: { unread: "no" },
      noop: (before) => (before.unread === "no" ? "it is read already" : undefined),
      check: `${BIN} careers messages`,
    };
  },
});

export const messageSpam = defineWrite(api, {
  spec: {
    path: "careers message-spam",
    summary: "Mark a conversation as spam (Mark this message as spam), or unmark it with --undo",
    positionals: [KEY],
    flags: [UNDO],
    examples: [`${BIN} careers message-spam <key> --dry-run`],
    notes: ["Three requests: the network's page, the conversations, then memo.mark_unmark_spam; then the conversations again. It is counted against the sender: enough marks stop the sender's messages"],
  },
  plan: async (parsed): Promise<WritePlan> => {
    const undo = flagBool(parsed, "undo");
    const [d, { key, c, who }] = await Promise.all([readDashboard(), theConversation(parsed)]);
    const wanted = undo ? "no" : "yes";
    return {
      target: `the conversation with ${who}`,
      effect: undo ? "unmark it as spam" : "mark it as spam: it counts against the sender",
      operation: "careers-message-spam",
      input: { body: { user_id: str(d.profile.user_id), secondary_id: str(c.secondary_user_id), status: undo ? "not_spam" : "spam", type: str(c.type) } },
      done: undo ? "unmarked it as spam" : "marked it as spam",
      ...states(c, async () => (await conversationOf(key)) ?? {}, (now) => ({ spam: now.spam ? "yes" : "no" })),
      sets: { spam: wanted },
      noop: (before) => (before.spam === wanted ? `it is ${undo ? "not marked" : "marked already"}` : undefined),
      check: `${BIN} careers messages --show ${key}`,
    };
  },
});

export const messageBlock = defineWrite(api, {
  spec: {
    path: "careers message-block",
    summary: "Block a conversation's company from contacting the account again (I'm not interested in ...), or allow it again with --undo",
    positionals: [KEY],
    flags: [UNDO],
    examples: [`${BIN} careers message-block <key> --dry-run`, `${BIN} careers message-block <key> --undo`],
    notes: [`Two requests: the conversations, then company.block_unblock; then the conversations again. \`${BIN} careers profile-unblock <company>\` unblocks from the settings`],
  },
  plan: async (parsed): Promise<WritePlan> => {
    const undo = flagBool(parsed, "undo");
    const { key, c, who } = await theConversation(parsed);
    const user = dict(c.secondary_user);
    if (!str(user.company_id)) fail("FORBIDDEN", `the conversation with ${who} is not with a company: the page offers no block there`);
    const wanted = undo ? "no" : "yes";
    return {
      target: `${str(user.affiliation)} (the conversation with ${who})`,
      effect: undo ? "let the company contact the account again" : "block the company from contacting the account again",
      operation: "careers-message-block",
      input: { body: { user_id: str(c.primary_user_id), company_user_id: str(c.secondary_user_id), company_id: str(user.company_id), status: undo ? "yes" : "blocked", ...(!undo && c.campaign ? { campaign_id: str(c.campaign) } : {}) } },
      done: undo ? `unblocked ${str(user.affiliation)}` : `blocked ${str(user.affiliation)}`,
      ...states(c, async () => (await conversationOf(key)) ?? {}, (now) => ({ blocked: now.can_message === "blocked" ? "yes" : "no" })),
      sets: { blocked: wanted },
      noop: (before) => (before.blocked === wanted ? `it is ${undo ? "not blocked" : "blocked already"}` : undefined),
      check: `${BIN} careers messages --show ${key}`,
    };
  },
});

export const studentMessage = defineWrite(api, {
  spec: {
    path: "careers student-message",
    summary: "Send a message to a student the account is connected with (the profile dialog's Message)",
    positionals: [{ name: "id", desc: "The student's id from `careers network`", required: true }],
    flags: TEXT,
    examples: [`${BIN} careers student-message kabc123def456 --text "Hello" --dry-run`],
    notes: [`Two requests: the student's profile (the name), then memo.send_message_student_student {content, secondary_id}. It reaches the student and cannot be taken back; it is then in \`${BIN} careers messages --box outbox\``],
  },
  noDiff: `a new message has no state before it: \`${BIN} careers messages --box outbox\` shows it`,
  plan: async (parsed): Promise<WritePlan> => {
    const id = String(parsed.positionals[0]).trim();
    const content = messageHtml(parsed);
    const other = dict(await api.call("careers-student", { body: { user_id: id, asCompany: false } }));
    if (!other.name) fail("NOT_FOUND", `the network shows no student ${id}`, [`Run \`${BIN} careers network\` for the students and their ids`]);
    return {
      target: `${str(other.name)} (${id}) in the ${NETWORK}`,
      effect: `send the message to ${str(other.name)}: "${htmlText(content)}"`,
      operation: "careers-message-student",
      input: { body: { secondary_id: id, content } },
      done: `sent the message to ${str(other.name)}`,
      check: `${BIN} careers messages --box outbox`,
    };
  },
});

// ---------------------------------------------------------------------------------------------
// Job Postings

const JOB_TYPES = ["Full Time", "Internship"];

interface Job {
  job: Dict;
  /** From the open roles (their resume goes through the page); the older postings are links. */
  role: boolean;
}
async function readJobs(): Promise<Job[]> {
  const [roles, posts] = await Promise.all([api.call("careers-open-roles", { body: {} }), api.call("careers-job-posts", { body: {} })]);
  return [...dicts(roles).map((job) => ({ job: { ...job, job_type: job.job_type === "fulltime" ? "Full Time" : "Internship" }, role: true })), ...dicts(posts).map((job) => ({ job, role: false }))];
}
/** `filterMatchedJobs`: a posting with filters whose program and major fit the profile. */
function matches(job: Dict, profile: Dict): boolean {
  if (!job.filters) return false;
  const filters = dict(job.filters);
  const mine = dict(profile.academics);
  const programs = strings(filters.program).map((one) => one.replace(/program_/, "").toLowerCase());
  const majors = strings(filters.major);
  return (!programs.length || programs.includes(str(mine.program).toLowerCase())) && (!majors.length || majors.some((one) => str(mine.major).includes(one)));
}
const submitted = (d: Dashboard, job: Dict): boolean => Boolean(dict(dict(dict(dict(d.profile.company)[str(job.company_id)]).open_roles)[str(job.id)]).resume);
const urlOf = (job: Dict): string => (str(job.job_url).startsWith("http") ? str(job.job_url) : `https://${str(job.job_url)}`);

function jobRow({ job, role }: Job, d: Dashboard): Output {
  const visa = str(dict(job.filters).visa);
  return {
    id: str(job.id),
    title: str(job.job_title),
    company: str(job.company_name),
    type: str(job.job_type),
    location: Array.isArray(job.job_location) ? strings(job.job_location).join("; ") : str(job.job_location),
    posted_on: str(job.created_at),
    apply: !role || job.application_type === "link" ? urlOf(job) : submitted(d, job) ? "resume submitted" : `${BIN} careers job-resume ${str(job.id)} <file>`,
    ...(visa === "yes" ? { visa: "Sponsoring for this position" } : visa === "no" ? { visa: "Not sponsoring for this position" } : {}),
    ...(str(job.summary) ? { summary: htmlText(job.summary) } : {}),
  };
}

export const jobs: Command = {
  spec: {
    path: "careers jobs",
    screen: "list",
    summary: "Job Postings of the network: the ones that match the profile's program and major when there are any (Your Matches), all with --all, by type or company",
    flags: [
      { name: "all", type: "boolean", desc: "All Postings, not only Your Matches" },
      { name: "type", type: "string", value: "<fulltime|internship>", choices: ["fulltime", "internship"], desc: "Job type (All Postings)" },
      { name: "company", type: "repeat", value: "<name>", desc: "The company (All Postings; repeatable)" },
    ],
    examples: [`${BIN} careers jobs`, `${BIN} careers jobs --all --type internship`],
    notes: ["Three requests at the same time: the network's page (the profile the matches are made of), company_open_roles.get_open_role_posts and company_job_posting.get_open_job_posts"],
  },
  run: async (parsed) => {
    const [d, all] = await Promise.all([readDashboard(), readJobs()]);
    const type = flagString(parsed, "type");
    const companies = flagList(parsed, "company");
    const names = [...new Set(all.map((one) => str(one.job.company_name)))].sort();
    for (const one of companies) if (!names.some((name) => name.toLowerCase() === one.toLowerCase())) fail("NOT_FOUND", `no posting is of the company "${one}"`, [`The companies with postings: ${names.join(", ") || "none"}`]);
    const matched = all.filter((one) => matches(one.job, d.profile));
    const wide = flagBool(parsed, "all") || type !== undefined || companies.length > 0 || !matched.length;
    const wantedType = type === undefined ? undefined : JOB_TYPES[type === "fulltime" ? 0 : 1];
    const shown = wide ? all.filter(({ job }) => (!wantedType || job.job_type === wantedType) && (!companies.length || companies.some((one) => one.toLowerCase() === str(job.company_name).toLowerCase()))) : matched;
    const lists = [
      { name: `Your Matches (${matched.length})`, command: `${BIN} careers jobs` },
      { name: `All Postings (${all.length})`, command: `${BIN} careers jobs --all` },
    ];
    const narrowed = wantedType !== undefined || companies.length > 0;
    return listView({
      name: "jobs",
      noun: "posting",
      view: view(`Job Postings of the ${NETWORK}: ${wide ? "All Postings" : "Your Matches"}`, "in the order of the site"),
      page: `${DASHBOARD}#/jobs`,
      tabs: `${tabLine(lists, narrowed ? "" : lists[wide ? 1 : 0]?.name)}; types fulltime, internship: \`${BIN} careers jobs --type <type>\`; ${careersTabs("Job Postings")}`,
      open: "nothing: a posting is whole here, and `apply` says how to apply for it",
      rows: shown.map((one) => jobRow(one, d)),
      total: shown.length,
      offset: 0,
      emptyScope: narrowed ? "of this type and company" : "in the network",
    });
  },
};

export const jobResume = defineWrite(api, {
  spec: {
    path: "careers job-resume",
    summary: "Submit a resume for a job posting (its Submit resume)",
    positionals: [
      { name: "job", desc: "The posting's id from `careers jobs`", required: true },
      { name: "file", desc: "The resume (a pdf)", required: true },
    ],
    flags: [{ name: "update-profile", type: "boolean", desc: "Also make it the profile's resume" }],
    examples: [`${BIN} careers job-resume <id> ./resume.pdf --dry-run`],
    notes: ["Four requests: the network's page, the two lists of postings, then the upload (POST /careers/upload_resume_open_role); then the page again for the result", "It reaches the company and cannot be taken back"],
  },
  plan: async (parsed): Promise<WritePlan> => {
    const id = String(parsed.positionals[0]).trim();
    const file = localFile(String(parsed.positionals[1]), "the resume");
    const [d, all] = await Promise.all([readDashboard(), readJobs()]);
    const found = all.find((one) => str(one.job.id) === id) ?? fail("NOT_FOUND", `the network has no job posting ${id}`, [`Run \`${BIN} careers jobs --all\` for the postings and their ids`]);
    const { job } = found;
    if (!found.role || job.application_type === "link") fail("FORBIDDEN", `"${str(job.job_title)}" takes applications on the company's own page`, [`Apply there: ${urlOf(job)}`]);
    return {
      target: `"${str(job.job_title)}" at ${str(job.company_name)}`,
      effect: `submit ${file.name} to ${str(job.company_name)} for this job${flagBool(parsed, "update-profile") ? " and make it the profile's resume" : ""}`,
      operation: "careers-job-resume",
      input: { body: { role_id: id, type: "board", ...(flagBool(parsed, "update-profile") ? { update_profile: "true" } : {}) }, files: { file: { name: file.name, data: file.bytes, type: file.type } } },
      done: `submitted ${file.name}`,
      ...states(d, readDashboard, (now) => ({ resume: submitted(now, job) ? "submitted" : "not submitted" })),
      sets: { resume: "submitted" },
      noop: (before) => (before.resume === "submitted" ? "a resume was submitted already: the page offers no second one" : undefined),
      check: `${BIN} careers jobs --all`,
    };
  },
});

export const actionCommands: Record<string, Command> = {
  company,
  "company-follow": companyFollow,
  "company-hide": companyHide,
  "company-upvote": companyUpvote,
  rsvp,
  "message-reply": messageReply,
  "message-read": messageRead,
  "message-spam": messageSpam,
  "message-block": messageBlock,
  "student-message": studentMessage,
  jobs,
  "job-resume": jobResume,
};

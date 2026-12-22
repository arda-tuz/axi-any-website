import { dict, dicts, fail, flagString, str, usage, type Command, type CommandSpec, type Dict, type Group, type Parsed, type State } from "axi-site-kit";
import { defineChange, noWayBack, wayBack } from "../../change.ts";
import { authorOf, handle, repostedIn } from "../../format.ts";
import { variables } from "../../graphql.ts";
import { postId } from "../../names.ts";
import { readPost } from "../../one-post.ts";
import { isMine, myself, readUser } from "../../person.ts";
import { naming } from "../../post.ts";
import { repliersNamed, repliersOf, WHO, WHO_NOTE } from "../../repliers.ts";
import { site } from "../../site.ts";
import { hiddenComments } from "../../talk.ts";
import { api } from "./api.ts";

/** The menu "More" of a post. Each command reads the post, names it, sends one request and reads the change back. */
const BIN = "x-axi";
const SAMPLE = "1000000000000000001";
const POST = { name: "post", desc: "The post's id or link", required: true };
const OWN = { ...POST, desc: "The id or link of an own post" };

const look = async (id: string): Promise<Dict> => (await readPost((input) => api.call("manage-post", input), id)).post;
const by = (post: Dict): string => handle(authorOf(post));
interface Target {
  id: string;
  post: Dict;
}
/** The post a command names. A repost stands for another post: the caller has to name that one. */
async function given(parsed: Parsed): Promise<Target> {
  const id = postId(parsed.positionals[0] ?? "");
  const post = await look(id);
  const shared = repostedIn(post);
  return shared ? usage(`${id} is a repost: use the id of the post itself, ${str(shared.rest_id)}`) : { id, post };
}
async function own(parsed: Parsed): Promise<Target> {
  const target = await given(parsed);
  if (!(await isMine(target.post))) fail("FORBIDDEN", `post ${target.id} is by ${by(target.post)}, not by you: this works on own posts only`);
  return target;
}
/** X answers a refusal of these with status 200 and `success: false`. */
const taken = (member: string) => (answer: unknown): undefined => {
  if (dict(dict(answer)[member]).success === false) fail(site.errorCode, "X did not take the change: it answered `success: false`", ["Nothing was changed"]);
  return undefined;
};
/** The ways back in the page, with the labels of X's client code of 2026-12-22. */
const menu = (label: string, of = "the post"): string => `${of}, its button "More", '${label}'`;
const BACK = {
  pin: (id: string) => wayBack(`${BIN} manage unpin ${id}`, menu("Unpin from profile")),
  unpin: (id: string) => wayBack(`${BIN} manage pin ${id}`, menu("Pin to your profile")),
  highlight: (id: string) => wayBack(`${BIN} manage unhighlight ${id}`, menu("Add/remove from Highlights")),
  unhighlight: (id: string) => wayBack(`${BIN} manage highlight ${id}`, menu("Add/remove from Highlights")),
  repliers: (id: string, who: string) => wayBack(`${BIN} manage who-can-reply ${id} ${who}`, menu("Change who can reply")),
  hide: (id: string) => wayBack(`${BIN} manage show-reply ${id}`, menu("Unhide reply", "the reply on the page 'Hidden replies' of your post")),
  show: (id: string) => wayBack(`${BIN} manage hide-reply ${id}`, menu("Hide reply", "the reply")),
  mute: (id: string) => wayBack(`${BIN} manage unmute ${id}`, menu("Unmute this conversation")),
  unmute: (id: string) => wayBack(`${BIN} manage mute ${id}`, menu("Mute this conversation")),
};

// The profile: the pinned post and Highlights

const pinnedOf = (post: Dict): string => {
  const ids = dict(authorOf(post).pinned_items).tweet_ids_str;
  return Array.isArray(ids) && ids.length ? String(ids[0]) : "";
};
function pinning(on: boolean, spec: CommandSpec): Command {
  return defineChange(api, {
    spec,
    plan: async (parsed) => {
      const { id, post } = await own(parsed);
      const before = pinnedOf(post);
      const state = (pinned: string): State => ({ pinned: pinned || "nothing" });
      return {
        target: naming(id, post),
        effect: on ? `pin it to the top of your profile${before ? `; it takes the place of ${before}, which is pinned now` : ""}` : "unpin it; your profile then has no pinned post",
        operation: on ? "manage-pin" : "manage-unpin",
        input: { body: variables(on ? "pinTweetMutation" : "unpinTweetMutation", { tweetId: id }) },
        done: on ? `pinned post ${id}` : `unpinned post ${id}`,
        first: state(before),
        noop: () => ((before === id) === on ? `it is ${on ? "pinned already" : `not pinned; pinned now: ${before || "nothing"}`}` : undefined),
        after: taken(on ? "pin_tweet" : "unpin_tweet"),
        read: async () => state(pinnedOf(await look(id))),
        settle: true,
        check: `${BIN} people posts me --limit 3`,
        undo: on ? (before ? BACK.unpin(before) : BACK.pin(id)) : BACK.unpin(id),
      };
    },
  });
}
const pin = pinning(true, { path: "manage pin", summary: "Pin an own post to the top of the profile, in the place of the one pinned now", positionals: [OWN], notes: ["Everybody sees it on the profile. X keeps one pinned post; the output names the one it replaces", `Undo: ${BACK.pin("<post>")}`], examples: [`${BIN} manage pin ${SAMPLE} --dry-run`, `${BIN} manage pin ${SAMPLE}`] });
const unpin = pinning(false, { path: "manage unpin", summary: "Take the pinned post off the top of the profile", positionals: [OWN], notes: ["The post itself stays", `Undo: ${BACK.unpin("<post>")}`], examples: [`${BIN} manage unpin ${SAMPLE}`] });

async function highlighted(id: string): Promise<boolean> {
  const result = dict(dict(dict(await api.call("manage-highlighted", { body: variables("highlightItemQuery", { tweetId: id }) })).tweet_result_by_rest_id).result);
  return dict((result.tweet ? dict(result.tweet) : result).highlights_info).highlighted === true;
}
function highlighting(on: boolean, spec: CommandSpec): Command {
  return defineChange(api, {
    spec,
    plan: async (parsed) => {
      const { id, post } = await own(parsed);
      const before = await highlighted(id);
      if (on && !before && dict((await readUser((await myself()).name)).highlights_info).can_highlight_tweets === false) fail("FORBIDDEN", "X does not give this account Highlights: they belong to Premium", [`One post can stand on top of the profile without it: \`${BIN} manage pin ${id}\``]);
      const state = (now: boolean): State => ({ highlighted: now ? "yes" : "no" });
      return {
        target: naming(id, post),
        effect: on ? "put it into the tab Highlights of your profile" : "take it out of the tab Highlights of your profile",
        operation: on ? "manage-highlight" : "manage-unhighlight",
        input: { body: variables(on ? "highlightItemHighlightMutation" : "highlightItemUndoMutation", { tweetId: id }) },
        done: on ? `put post ${id} into Highlights` : `took post ${id} out of Highlights`,
        first: state(before),
        noop: () => (before === on ? `it is ${on ? "in Highlights already" : "not in Highlights"}` : undefined),
        after: taken(on ? "tweet_highlights_put" : "tweet_highlights_delete"),
        read: async () => state(await highlighted(id)),
        settle: true,
        check: `${BIN} people highlights me`,
        undo: on ? BACK.highlight(id) : BACK.unhighlight(id),
      };
    },
  });
}
const highlight = highlighting(true, { path: "manage highlight", summary: "Put an own post into the tab Highlights of the profile", positionals: [OWN], notes: ["Everybody sees the tab. X gives it to Premium accounts", `Undo: ${BACK.highlight("<post>")}`], examples: [`${BIN} manage highlight ${SAMPLE}`] });
const unhighlight = highlighting(false, { path: "manage unhighlight", summary: "Take a post out of the tab Highlights", positionals: [OWN], notes: ["The post itself stays", `Undo: ${BACK.unhighlight("<post>")}`], examples: [`${BIN} manage unhighlight ${SAMPLE}`] });

// Replies

/** X offers two of the groups to some accounts only. */
async function offered(id: string, policy: string): Promise<boolean> {
  if (policy !== "MyNetwork" && policy !== "Subscribers") return true;
  const menu = dict(await api.call("manage-repliers", { body: variables("conversationControlSubmenuQuery", { tweetId: id }) }));
  if (policy === "Subscribers") return dict(menu.viewer_v2).is_active_creator === true;
  return dicts(dict(menu.get_conversation_control_settings).settings).some((one) => one.policy === policy && one.available === true);
}
const whoCanReply = defineChange(api, {
  spec: {
    path: "manage who-can-reply",
    summary: "Change who can reply to an own post",
    positionals: [OWN, { name: "who", desc: WHO.join(" | "), required: true }],
    notes: [WHO_NOTE, "Replies that are there stay. For a new post: `write post --who-can-reply`", `Undo: ${BACK.repliers("<post>", "<who it was before>")}`],
    examples: [`${BIN} manage who-can-reply ${SAMPLE} following`, `${BIN} manage who-can-reply ${SAMPLE} everyone`],
  },
  plan: async (parsed) => {
    const want = repliersNamed(parsed.positionals[1] ?? "");
    const { id, post } = await own(parsed);
    const before = repliersOf(post);
    if (str(dict(post.reply_to_results).rest_id)) usage(`${id} is itself a reply: who can reply is set on the first post of a conversation`);
    if (dict(post.community_results).result) usage(`${id} is a post in a community: there the community decides who can reply`);
    if (before !== want.word && !(await offered(id, want.policy))) fail("FORBIDDEN", `X does not offer this account '${want.menu}'`, [`Others: ${WHO.filter((word) => word !== want.word).join(", ")}`]);
    const state = (now: string): State => ({ who_can_reply: now });
    return {
      target: naming(id, post),
      effect: `who can reply: ${want.said}`,
      operation: want.policy ? "manage-limit" : "manage-open",
      input: { body: want.policy ? variables("changeConversationControlPutMutation", { tweetId: id, mode: want.policy }) : variables("changeConversationControlDeleteMutation", { tweetId: id }) },
      done: `who can reply to post ${id}: ${want.said}`,
      first: state(before),
      noop: () => (before === want.word ? `it is so already: ${want.said}` : undefined),
      read: async () => state(repliersOf(await look(id))),
      settle: true,
      check: `${BIN} post ${id}`,
      ...(WHO.includes(before) ? { undo: BACK.repliers(id, before) } : {}),
    };
  },
});

function hiding(on: boolean, spec: CommandSpec): Command {
  return defineChange(api, {
    spec,
    plan: async (parsed) => {
      const { id, post } = await given(parsed);
      const root = str(dict(post.legacy).conversation_id_str);
      if (!root || root === id) usage(`${id} is not a reply: give the id of a comment below an own post`);
      const top = await look(root);
      if (!(await isMine(top))) fail("FORBIDDEN", `the conversation was started by ${by(top)}, not by you: only its author hides replies`, [`To see no more of ${by(post)}: \`${BIN} people mute ${by(post)}\``]);
      const hidden = async (): Promise<boolean> => (await hiddenComments((cursor) => api.call("manage-hidden", { body: variables("hiddenRepliesModeratedTimelineQuery", { rootTweetId: root, count: 20, cursor }) }), root)).comments.some((one) => one.id === id);
      const before = await hidden();
      const state = (now: boolean): State => ({ hidden: now ? "yes" : "no" });
      return {
        target: `${naming(id, post)}, below your post ${root}`,
        effect: on ? "hide this reply: it goes to the page of hidden replies, which everybody can open" : "show this reply below your post again",
        operation: on ? "manage-hide" : "manage-show",
        input: { body: variables(on ? "hideReplyItemMutation" : "unhideReplyMutation", { tweetId: id }) },
        done: on ? `hid reply ${id}` : `reply ${id} is shown again`,
        first: state(before),
        noop: () => (before === on ? `it is ${on ? "hidden already" : "not hidden"}` : undefined),
        read: async () => state(await hidden()),
        settle: true,
        check: `${BIN} comments ${root} --hidden-by-author`,
        undo: on ? BACK.hide(id) : BACK.show(id),
      };
    },
  });
}
const COMMENT = { name: "comment", desc: "The id or link of a reply below an own post", required: true };
const hideReply = hiding(true, { path: "manage hide-reply", summary: "Hide a reply below an own post", positionals: [COMMENT], notes: ["It is not deleted: everybody can open the page of hidden replies, and its author can see that it is hidden", `Undo: ${BACK.hide("<comment>")}`], examples: [`${BIN} manage hide-reply ${SAMPLE}`] });
const showReply = hiding(false, { path: "manage show-reply", summary: "Show a hidden reply again", positionals: [COMMENT], notes: [`The hidden ones: \`${BIN} comments <post> --hidden-by-author\``, `Undo: ${BACK.show("<comment>")}`], examples: [`${BIN} manage show-reply ${SAMPLE}`] });

// Conversations of others

const muted = (post: Dict): boolean => post.conversation_muted === true;
function muting(on: boolean, spec: CommandSpec): Command {
  return defineChange(api, {
    spec,
    plan: async (parsed) => {
      const { id, post } = await given(parsed);
      const before = muted(post);
      const state = (now: boolean): State => ({ muted: now ? "yes" : "no" });
      return {
        target: naming(id, post),
        effect: on ? "no more notifications about this conversation" : "notifications about this conversation again",
        operation: on ? "manage-mute" : "manage-unmute",
        input: { body: { tweet_id: id } },
        done: on ? "muted the conversation" : "unmuted the conversation",
        first: state(before),
        noop: () => (before === on ? `it is ${on ? "muted already" : "not muted"}` : undefined),
        read: async () => state(muted(await look(id))),
        settle: true,
        check: `${BIN} post ${id}`,
        undo: on ? BACK.mute(id) : BACK.unmute(id),
      };
    },
  });
}
const mute = muting(true, { path: "manage mute", summary: "Mute the notifications of a conversation", positionals: [POST], notes: ["Nobody is told. The posts stay visible; to mute a person: `people mute`", `Undo: ${BACK.mute("<post>")}`], examples: [`${BIN} manage mute ${SAMPLE}`] });
const unmute = muting(false, { path: "manage unmute", summary: "Get the notifications of a conversation again", positionals: [POST], notes: [`Undo: ${BACK.unmute("<post>")}`], examples: [`${BIN} manage unmute ${SAMPLE}`] });

const leave = defineChange(api, {
  spec: {
    path: "manage leave",
    summary: "Leave a conversation you were mentioned in, for good",
    positionals: [POST],
    notes: ["There is no undo: your name there is no longer a link to you, nobody can mention you in it again, and you get no notifications of it", "To end the notifications only: `manage mute`"],
    examples: [`${BIN} manage leave ${SAMPLE} --dry-run`, `${BIN} manage leave ${SAMPLE}`],
  },
  plan: async (parsed) => {
    const { id, post } = await given(parsed);
    const me = await myself();
    const same = (name: unknown): boolean => str(name).toLowerCase() === me.name.toLowerCase();
    const left = (now: Dict): boolean => me.id !== undefined && dicts(dict(dict(now.unmention_data).hydrate).unmentioned_users_results).some((one) => str(one.rest_id) === me.id);
    const before = left(post);
    const mentioned = dicts(post.mention_entities).some((one) => same(one.screen_name)) || (me.id !== undefined && str(dict(post.reply_to_user_results).rest_id) === me.id);
    if (!before && !mentioned) usage(`post ${id} by ${by(post)} does not mention you: there is nothing to leave`, [`To end its notifications: \`${BIN} manage mute ${id}\``]);
    const named = naming(id, post);
    const state = (now: boolean): State => ({ you: now ? "left it" : "in it" });
    return {
      target: named,
      effect: "leave the conversation",
      undo: noWayBack("X lets nobody back into a conversation they left"),
      operation: "manage-leave",
      input: { body: variables("leaveConversationMutation", { tweetId: id }) },
      done: "left the conversation",
      first: state(before),
      noop: () => (before ? "you left it already" : undefined),
      after: (answer) => {
        const said = str(dict(answer).unmention_user);
        if (said !== "Done") fail(site.errorCode, `X did not take you out of the conversation: it answered '${said}'`);
        return undefined;
      },
      read: async () => state(left(await look(id))),
      settle: true,
      check: `${BIN} post ${id}`,
      help: [],
    };
  },
});

const REFUSED: Record<string, string> = {
  InvalidLink: "the source has to be the link of a post on X",
  NoVerifiedPhoneNumber: "X takes requests only from accounts with a verified phone number",
  RateLimit: "the daily limit of requests is reached",
  NonEligiblePhoneNumber: "X does not accept the phone number of this account for it",
  NonUniquePhoneNumber: "the phone number of this account belongs to another account as well",
};
const REASON_MAX = 2000;
const noteRequest = defineChange(api, {
  spec: {
    path: "manage note-request",
    summary: "Ask the writers of community notes for a note on a misleading post",
    positionals: [POST],
    flags: [
      { name: "reason", type: "string", value: "<text>", desc: `What is misleading, at most ${REASON_MAX} characters` },
      { name: "source", type: "string", value: "<post link>", desc: "A post on X that shows it" },
    ],
    notes: ["It reaches other people and cannot be taken back. X allows a few a day, one for each post"],
    examples: [`${BIN} manage note-request ${SAMPLE} --reason 'The picture is from 2019' --dry-run`, `${BIN} manage note-request ${SAMPLE}`],
  },
  plan: async (parsed) => {
    const reason = flagString(parsed, "reason")?.trim() || null;
    const from = flagString(parsed, "source");
    const source = from === undefined ? null : `https://x.com/i/status/${postId(from)}`;
    if (reason && reason.length > REASON_MAX) usage(`the reason has at most ${REASON_MAX} characters, this one ${reason.length}`);
    const { id, post } = await given(parsed);
    const asked = async (): Promise<Dict> => dict(dict(await api.call("manage-asked", { body: variables("noteRequestIntroSlotQuery", { tweetId: id }) })).note_request);
    const state = (now: Dict): State => ({ requested: now.created_at ? "yes" : "no" });
    const before = await asked();
    const named = naming(id, post);
    const nothing = before.created_at ? "you asked for a note on it already" : before.has_live_note === true ? "it has a community note already" : undefined;
    return {
      target: named,
      effect: `ask for a community note${reason ? `; reason: ${JSON.stringify(reason)}` : ""}${source ? `; source: ${source}` : ""}`,
      undo: noWayBack("X has no way to take a request for a note back"),
      operation: "manage-ask-note",
      input: { body: variables("useNoteRequestFormMutation", { tweetId: id, sourceLink: source, suggestion: reason }) },
      done: "asked for a community note",
      first: state(before),
      noop: () => nothing,
      // A refusal comes with status 200 and another type.
      after: (answer) => {
        const said = dict(dict(answer).birdwatchbatsignal_create);
        const code = str(said.error_code);
        if (said.__typename !== "BirdwatchBatSignal") fail(code === "RateLimit" ? "RATE_LIMITED" : site.errorCode, `X did not take the request: ${REFUSED[code] ?? (code || "it gave no reason")}`, ["Do not send it again today"]);
        return undefined;
      },
      read: async () => state(await asked()),
      settle: true,
      check: `${BIN} post ${id}`,
      help: ["A note appears below the post only when its writers find it helpful"],
    };
  },
});

const manage: Group = {
  name: "manage",
  summary: "The menu of a post: pin and highlight own posts, who can reply, hide replies, mute or leave a conversation, ask for a community note",
  kind: "write",
  subcommands: { pin, unpin, highlight, unhighlight, "who-can-reply": whoCanReply, "hide-reply": hideReply, "show-reply": showReply, mute, unmute, leave, "note-request": noteRequest },
};
export default manage;

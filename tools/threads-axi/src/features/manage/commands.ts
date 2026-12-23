import { dict, fail, flagBool, flagString, str, usage, type Command, type Dict, type Group } from "axi-site-kit";
import { homeTabs, postTabs } from "../../around.ts";
import { defineChange, defineSwitch, type Subject } from "../../change.ts";
import { whoFlag, whoOf, whoWords } from "../../compose.ts";
import { BIN, codeOf, HOME, info, nextOf, nodes, pk, postName, postPage, threadPosts } from "../../format.ts";
import { definePosts } from "../../posts.ts";
import { archivePart, inArchive, isMine, loadAny, loadPost, POST, postRef } from "../../refs.ts";
import { api, ask, input } from "./api.ts";

/** The menu of an own post, and of the replies below it. */
type Id = Parameters<typeof input>[0];
const REPLY = { ...POST, name: "reply", desc: "A reply below a post of yours: the code `comments list` prints as `id`" };
interface Pair {
  words: [on: string, off: string];
  state: string;
  summaries: [string, string];
  operations: [on: Id, off: Id];
  now: (post: Dict) => boolean;
  variables: (id: string, on: boolean) => Dict;
  notes?: string[];
  reply?: boolean;
}
const pair = ({ words: [on, off], state, summaries, operations, now, variables, notes, reply }: Pair): ReturnType<typeof defineSwitch> =>
  defineSwitch(api, {
    on: `manage ${on}`,
    off: `manage ${off}`,
    state,
    summaries,
    positional: reply ? REPLY : POST,
    example: "DhOS5QrG8t5",
    ...(notes ? { notes } : {}),
    operations,
    read: async (given, turnOn): Promise<Subject> => {
      const { id, code, post } = await loadPost(given);
      if (!reply && !(await isMine(post))) usage(`${postName(post)} is not yours`);
      if (reply && !info(post).is_reply) usage(`${postName(post)} is no reply`);
      return { target: postName(post), now: now(post), ref: code, check: `${BIN} post view ${code}`, input: input(operations[turnOn ? 0 : 1], variables(id, turnOn)), again: async () => now((await loadPost(code)).post) };
    },
  });

const [pin, unpin] = pair({
  words: ["pin", "unpin"],
  state: "pinned",
  summaries: ["Pin a post of yours to the top of your profile", "Unpin a post"],
  operations: ["manage-pin", "manage-unpin"],
  now: (post) => Boolean(dict(info(post).pinned_post_info).is_pinned_to_profile),
  variables: (post_id) => ({ post_id }),
});
const [hideLikes, showLikes] = pair({
  words: ["hide-likes", "show-likes"],
  state: "counts hidden",
  summaries: ["Hide the like and share counts of a post of yours from others", "Show them again"],
  operations: ["manage-counts", "manage-counts"],
  now: (post) => Boolean(post.like_and_view_counts_disabled),
  variables: (mediaID, on) => ({ mediaID, like_and_view_counts_disabled: on }),
});
const [pinReply, unpinReply] = pair({
  words: ["pin-reply", "unpin-reply"],
  state: "pinned",
  summaries: ["Pin a reply to the top of those below your post", "Unpin a reply"],
  operations: ["manage-pin-reply", "manage-unpin-reply"],
  now: (post) => Boolean(dict(info(post).pinned_post_info).is_pinned_to_parent_post),
  variables: (post_id) => ({ post_id }),
  reply: true,
});
const [hideReply, showReply] = pair({
  words: ["hide-reply", "show-reply"],
  state: "hidden",
  summaries: ["Hide a reply of somebody below your post", "Show a hidden reply again"],
  operations: ["manage-hide-reply", "manage-show-reply"],
  now: (post) => dict(info(post).hush_info).can_unhush === true,
  variables: (mediaID) => ({ mediaID }),
  notes: ["The writer is not told. Your own replies cannot be hidden"],
  reply: true,
});

/** The window "Post options" of an own post. It sends both of its choices each time. */
const optionsOf = (post: Dict): { who_can_reply: string; replies_wait_for_your_yes: string } => ({ who_can_reply: whoWords(info(post).reply_control), replies_wait_for_your_yes: info(post).is_reply_approval_enabled ? "yes" : "no" });
const options = defineChange(api, {
  spec: {
    path: "manage options",
    summary: "Choose who can reply to a post of yours and quote it, and whether replies wait for your yes",
    positionals: [POST],
    flags: [{ ...whoFlag, desc: "Who can reply and quote: everyone, followers, following (whom you follow), or mentioned" }, { name: "approval", type: "string", value: "<on|off>", desc: "on: others see a reply only after `manage approve`", choices: ["on", "off"] }],
    notes: ["What you do not name stays as it is"],
    examples: [`${BIN} manage options DhOS5QrG8t5 --who mentioned`, `${BIN} manage options DhOS5QrG8t5 --approval on`],
  },
  plan: async (parsed) => {
    const [who, approval] = [flagString(parsed, "who"), flagString(parsed, "approval")];
    if (!who && !approval) usage("nothing to change", ["Give --who <who> or --approval <on|off>"]);
    const { id, code, post } = await loadPost(parsed.positionals[0]);
    if (!(await isMine(post))) usage(`${postName(post)} is not yours`);
    if (info(post).is_reply) usage(`${postName(post)} is a reply: only a post has these options`);
    const first = optionsOf(post);
    const sets = { who_can_reply: who ?? first.who_can_reply, replies_wait_for_your_yes: approval ? (approval === "on" ? "yes" : "no") : first.replies_wait_for_your_yes };
    const words = `who can reply: ${sets.who_can_reply}; replies wait for your yes: ${sets.replies_wait_for_your_yes}`;
    return {
      target: postName(post),
      effect: words,
      operation: "manage-options",
      input: input("manage-options", { mediaID: id, replyControl: who ? whoOf(parsed)[1] : str(info(post).reply_control).toLowerCase(), isReplyApprovalEnabled: sets.replies_wait_for_your_yes === "yes" }),
      done: words,
      sets,
      first,
      read: async () => optionsOf((await loadPost(code)).post),
      settle: true,
      noop: () => (first.who_can_reply === sets.who_can_reply && first.replies_wait_for_your_yes === sets.replies_wait_for_your_yes ? `already so: ${words}` : undefined),
      check: `${BIN} post view ${code}`,
      help: [`Undo: \`${BIN} manage options ${code} --who ${first.who_can_reply} --approval ${first.replies_wait_for_your_yes === "yes" ? "on" : "off"}\``, ...(sets.replies_wait_for_your_yes === "yes" ? [`The replies that wait: \`${BIN} manage pending ${code}\``] : [])],
    };
  },
});

/** The replies that wait for a yes, or those that were ignored. */
const waiting = async (post_id: string, approval_status: "pending" | "ignored", after: string | null): Promise<Dict> => ask("manage-pending", { after, approval_status, first: 20, post_id });
const waitingIn = (answer: Dict): unknown => dict(info(dict(answer.media)).reply_approval_info).pending_replies_by_status;
const pending = definePosts({ path: "manage pending", summary: "The replies to a post of yours that wait for your yes", name: "replies", noun: "reply", nouns: "replies", per: "20 replies", positionals: [POST], flags: [{ name: "ignored", type: "boolean", desc: "Those you ignored instead" }], notes: ["Replies wait only below a post with `manage options <post> --approval on`"], examples: [`${BIN} manage pending DhOS5QrG8t5`] }, async (parsed) => {
  const { id, code, post } = await loadPost(parsed.positionals[0]);
  if (!(await isMine(post))) usage(`${postName(post)} is not yours`);
  const ignored = flagBool(parsed, "ignored");
  return {
    list: `manage pending ${id} ${ignored}`,
    view: `replies to ${postName(post)} that ${ignored ? "you ignored" : "wait for your yes"}`,
    ask: (after) => waiting(id, ignored ? "ignored" : "pending", after),
    from: waitingIn,
    page: postPage(post),
    tabs: postTabs(code, ""),
    command: `${BIN} manage pending ${code}${ignored ? " --ignored" : ""}`,
    help: [`Let one be seen: \`${BIN} manage approve ${code} <id>\``, ...(ignored ? [] : [`Leave one unseen: \`${BIN} manage ignore ${code} <id>\``])],
  };
});
const answerWaiting = (path: "approve" | "ignore", summary: string): Command =>
  defineChange(api, {
    spec: { path: `manage ${path}`, summary, positionals: [POST, { ...POST, name: "reply", desc: "The reply: its `id` from `manage pending`" }], examples: [`${BIN} manage ${path} DhOS5QrG8t5 DhOTHXTiBIJ`] },
    plan: async (parsed) => {
      const { id, code, post } = await loadPost(parsed.positionals[0]);
      if (!(await isMine(post))) usage(`${postName(post)} is not yours`);
      const reply = postRef(parsed.positionals[1]);
      const among = async (status: "pending" | "ignored"): Promise<Dict | undefined> => {
        for (let after: string | null | undefined = null; after !== undefined; ) {
          const part = waitingIn(await waiting(id, status, after));
          const found = nodes(part).flatMap(threadPosts).find((one) => pk(one) === reply);
          if (found) return found;
          after = nextOf(part);
        }
        return undefined;
      };
      const [waits, left] = await Promise.all([among("pending"), among("ignored")]);
      const found = waits ?? left ?? fail("NOT_FOUND", `no reply ${codeOf(reply)} waits below ${postName(post)}`, [`\`${BIN} manage pending ${code}\` lists them, with --ignored those you ignored`]);
      const wanted = path === "approve" ? "seen by others" : "ignored";
      const operation = path === "approve" ? "manage-approve" : "manage-ignore";
      return {
        target: `${postName(found)}, below ${postName(post)}`,
        effect: wanted,
        operation,
        input: input(operation, { parentMediaID: id, replyMediaID: reply }),
        done: wanted,
        sets: { reply: wanted },
        first: { reply: waits ? "waits" : "ignored" },
        read: async () => ({ reply: (await among("pending")) ? "waits" : (await among("ignored")) ? "ignored" : "seen by others" }),
        settle: true,
        noop: () => (!waits && path === "ignore" ? "ignored already" : undefined),
        check: `${BIN} manage pending ${code}`,
        ...(path === "ignore" ? { help: [`Undo: \`${BIN} manage approve ${code} ${codeOf(reply)}\``] } : { help: [`Hide it after all: \`${BIN} manage hide-reply ${codeOf(reply)}\``] }),
      };
    },
  });

const [archive, unarchive] = defineSwitch(api, {
  on: "manage archive",
  off: "manage unarchive",
  state: "archived",
  summaries: ["Archive a post of yours: only you see it, and nothing is lost", "Bring a post back from the archive"],
  positional: POST,
  example: "DhOS5QrG8t5",
  operations: ["manage-archive", "manage-unarchive"],
  read: async (given, on): Promise<Subject> => {
    const { id, code, post, archived: now } = await loadAny(given);
    if (!(await isMine(post))) usage(`${postName(post)} is not yours`);
    return { target: postName(post), now, ref: code, check: `${BIN} manage archived`, input: input(on ? "manage-archive" : "manage-unarchive", { input: { media_id: id } }), again: async () => Boolean(await inArchive(id)) };
  },
});
const archived = definePosts({ path: "manage archived", summary: "The posts you archived", per: "25 posts", examples: [`${BIN} manage archived`] }, async () => ({
  list: "manage archived",
  view: "your archived posts, newest first",
  ask: archivePart,
  from: (answer) => answer.archivedPostsFeed,
  page: `${HOME}/archive/`,
  tabs: homeTabs(""),
  command: `${BIN} manage archived`,
  help: [`Bring one back: \`${BIN} manage unarchive <id>\``],
}));

const manage: Group = {
  name: "manage",
  summary: "The menu of your own posts: pin, hide counts, archive, who can reply; pin, hide or approve replies",
  subcommands: { options, pending, approve: answerWaiting("approve", "Let others see a reply that waits below your post"), ignore: answerWaiting("ignore", "Leave a reply that waits below your post unseen"), pin, unpin, "hide-likes": hideLikes, "show-likes": showLikes, archive, unarchive, archived, "pin-reply": pinReply, "unpin-reply": unpinReply, "hide-reply": hideReply, "show-reply": showReply },
};
export default manage;

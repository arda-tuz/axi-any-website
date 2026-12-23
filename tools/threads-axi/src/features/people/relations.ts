import { dict, flagString, str, usage, type Command, type Dict } from "axi-site-kit";
import { defineChange, defineSwitch, type Subject } from "../../change.ts";
import { BIN, who } from "../../format.ts";
import { loadPerson, ofPerson, PERSON } from "../../refs.ts";
import { api, ask, input } from "./api.ts";

/** Follow, mute, block, restrict, and the bell. */
type Id = Parameters<typeof input>[0];
interface Pair {
  words: [on: string, off: string];
  state: string;
  summaries: [string, string];
  operations: [on: Id, off: Id];
  now: (state: Dict) => boolean;
  /** Where the state stands: on the card of a person, or in the menu of their profile. */
  from?: "card" | "menu";
  variables: (id: string, on: boolean) => Dict;
  notes: string[];
}
const pair = ({ words: [on, off], state, summaries, operations, now, from = "menu", variables, notes }: Pair): [on: Command, off: Command] =>
  defineSwitch(api, {
    on: `people ${on}`,
    off: `people ${off}`,
    state,
    summaries,
    positional: PERSON,
    example: "@openai",
    notes,
    operations,
    read: async (given, turnOn): Promise<Subject> => {
      const read = async (one: string): Promise<Dict> => (from === "card" ? loadPerson(one) : (await ofPerson(one, async (userID) => dict((await ask("people-menu", { userID })).user))).answer);
      const person = await read(given);
      const name = `@${str(person.username)}`;
      if (str(person.pk) === api.client().user?.id) usage("that is yourself");
      return { target: who(person), now: now(status(person)), ref: name, check: `${BIN} people view ${name}`, input: input(operations[turnOn ? 0 : 1], variables(str(person.pk), turnOn)), again: async () => now(status(await read(name))) };
    },
  });
const status = (person: Dict): Dict => dict(person.friendship_status);
const PLACE = "ig_text_feed_profile";
const NO_SOURCE = { barcelona_source_quote_post_id: null, barcelona_source_reply_id: null, ranking_info_token: null };

export const [follow, unfollow] = pair({
  words: ["follow", "unfollow"],
  state: "following",
  summaries: ["Follow somebody; with a private account this asks to", "Stop following somebody, or take the request back"],
  operations: ["people-follow", "people-unfollow"],
  from: "card",
  now: (state) => Boolean(state.following || state.outgoing_request),
  variables: (target_user_id, on) => ({ target_user_id, container_module: PLACE, media_id_attribution: null, ...NO_SOURCE, ...(on ? { canonical_supp_nav_chain_with_topic_tag_media_id: null, nav_chain: null } : {}) }),
  notes: ["The person is told that you follow", "A private account accepts first: until then `people view` says `you asked to follow`"],
});
export const [mute, unmute] = pair({
  words: ["mute", "unmute"],
  state: "muted",
  summaries: ["Mute somebody: their posts leave your feed", "Take a mute back"],
  operations: ["people-mute", "people-unmute"],
  now: (state) => Boolean(state.muting),
  variables: (userID, on) => ({ userID, container_module: PLACE, media_id: null, ...(on ? NO_SOURCE : {}) }),
  notes: ["The person is not told"],
});
export const [block, unblock] = pair({
  words: ["block", "unblock"],
  state: "blocked",
  summaries: ["Block somebody: neither sees the other", "Take a block back"],
  operations: ["people-block", "people-unblock"],
  now: (state) => Boolean(state.blocking),
  variables: (user_id, on) => ({ user_id, container_module: PLACE, media_id: null, consistent_thread_fbid: null, is_messaging_nua: false, ...(on ? NO_SOURCE : {}) }),
  notes: ["The person is not told. A block ends following in both directions; taking it back does not bring that back", "It holds on Instagram too: the two share their accounts"],
});
export const [restrict, unrestrict] = pair({
  words: ["restrict", "unrestrict"],
  state: "restricted",
  summaries: ["Restrict somebody: you get no notifications about their replies, and they are not told", "Lift a restriction"],
  operations: ["people-restrict", "people-unrestrict"],
  now: (state) => Boolean(state.is_restricted),
  variables: (user_id) => ({ user_id, consistent_thread_fbid: null, is_messaging_nua: false }),
  notes: ["It holds on Instagram too: the two share their accounts"],
});

const HOW = ["all", "highlights", "off"] as const;
type How = (typeof HOW)[number];
const SENT: Record<How, string | null> = { all: "ALL", highlights: "MOST_RELEVANT", off: null };
const heard = (on: unknown, often: unknown): How => (on ? (often === "MOST_RELEVANT" ? "highlights" : "all") : "off");
const bellNow = async (userID: string): Promise<{ posts: How; replies: How }> => {
  const set = dict(dict((await ask("people-bell", { userID })).user).text_app_favorite_user_notification_setting);
  return { posts: heard(set.enable_top_level_posts, set.top_level_posts_notification_frequency), replies: heard(set.enable_replies, set.replies_notification_frequency) };
};
export const bell = defineChange(api, {
  spec: {
    path: "people bell",
    summary: "Choose which posts of somebody you follow make a notification",
    positionals: [PERSON],
    flags: [
      { name: "posts", type: "string", value: "<which>", desc: "Their posts: all, highlights or off", choices: [...HOW] },
      { name: "replies", type: "string", value: "<which>", desc: "Their replies: all, highlights or off", choices: [...HOW] },
    ],
    notes: ["What you do not name stays as it is. Only for people you follow"],
    examples: [`${BIN} people bell @openai --posts all`, `${BIN} people bell @openai --posts off --replies off`],
  },
  plan: async (parsed) => {
    const wanted = { posts: flagString(parsed, "posts") as How | undefined, replies: flagString(parsed, "replies") as How | undefined };
    if (!wanted.posts && !wanted.replies) usage("say what should make a notification", ["Give --posts or --replies: all, highlights or off"]);
    const person = await loadPerson(parsed.positionals[0]);
    const name = `@${str(person.username)}`;
    const id = str(person.pk);
    if (!status(person).following) usage(`you do not follow ${name}; Threads has the bell only for those you follow`, [`First \`${BIN} people follow ${name}\``]);
    const first = await bellNow(id);
    const next = { posts: wanted.posts ?? first.posts, replies: wanted.replies ?? first.replies };
    return {
      target: who(person),
      effect: `notifications: posts ${next.posts}, replies ${next.replies}`,
      operation: "people-bell-set",
      input: input("people-bell-set", { enable_push: next.posts !== "off" || next.replies !== "off", enable_replies: next.replies !== "off", enable_top_level_posts: next.posts !== "off", replies_notification_frequency: SENT[next.replies], subscribed_user_id: id, top_level_posts_notification_frequency: SENT[next.posts] }),
      done: `notifications: posts ${next.posts}, replies ${next.replies}`,
      sets: next,
      first,
      read: () => bellNow(id),
      settle: true,
      noop: () => (next.posts === first.posts && next.replies === first.replies ? `already so: posts ${next.posts}, replies ${next.replies}` : undefined),
      check: `${BIN} people view ${name}`,
    };
  },
});

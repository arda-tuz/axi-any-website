import { join } from "node:path";
import type { Fake } from "axi-site-kit/testing";
import { fixtureOf, instructions, post, tweetEntry, variablesOf } from "../../../test/e2e/timeline.ts";

/** Two own posts, a reply below the first, a post of somebody else that names the owner, one that does not, and a repost. */
type Json = any;
const ME = "1000000000000000001";
export const [OWN, SECOND, REPLY, CALLS, OTHER, REPOST, OTHERS_REPLY, IN_COMMUNITY] = [1, 2, 3, 4, 5, 6, 7, 8].map((n) => String(2000000000000008000n + BigInt(n))) as [string, string, string, string, string, string, string, string];

export interface ManageState {
  pinned: string;
  highlighted: Set<string>;
  canHighlight: boolean;
  policy: Record<string, string>;
  /** X offers "they and whom they follow". */
  network: boolean;
  hidden: Set<string>;
  muted: Set<string>;
  left: Set<string>;
  asked: Set<string>;
  noted: Set<string>;
  /** X refuses the next write, with status 200. */
  refuse: string;
  /** The writes, in order, with what they carried. */
  writes: string[];
}

export default function install(fake: Fake): ManageState {
  const state: ManageState = { pinned: SECOND, highlighted: new Set(), canHighlight: true, policy: {}, network: true, hidden: new Set(), muted: new Set(), left: new Set(), asked: new Set(), noted: new Set(), refuse: "", writes: [] };
  const shape = fixtureOf(join(import.meta.dirname, "fixtures", "manage-post.json"));
  const ok = (data: Json): Json => ({ unchecked: true, body: { data } });
  const texts: Record<string, [string, string, string]> = {
    [OWN]: ["sample_reader", "My herb garden", OWN], [SECOND]: ["sample_reader", "Rain at last", SECOND], [REPLY]: ["rude_ron", "Your herbs are ugly", OWN], [CALLS]: ["herb_ann", "@sample_reader look at this", CALLS],
    [OTHER]: ["herb_ann", "Moss cures everything", OTHER], [REPOST]: ["sample_reader", "RT", REPOST], [OTHERS_REPLY]: ["rude_ron", "No it does not", OTHER], [IN_COMMUNITY]: ["sample_reader", "Hello growers", IN_COMMUNITY],
  };
  const make = (id: string): Json => {
    const [by, text, root] = texts[id] as [string, string, string];
    const out = post(shape, { id, by, text });
    out.legacy = { ...out.legacy, conversation_id_str: root };
    out.core.user_results.result.pinned_items = by === "sample_reader" ? { tweet_ids_str: state.pinned ? [state.pinned] : [] } : {};
    out.conversation_muted = state.muted.has(id);
    const policy = state.policy[id];
    out.details.conversation_control = policy ? { policy } : null;
    if (root !== id) out.reply_to_results = { rest_id: root };
    if (id === CALLS) out.mention_entities = [{ screen_name: "sample_reader", id_str: ME }];
    if (id === REPOST) out.legacy.retweeted_status_results = { result: make(OTHER) };
    if (id === IN_COMMUNITY) out.community_results = { result: { rest_id: "5" } };
    out.unmention_data = { id: "u", ...(state.left.has(id) ? { hydrate: { unmentioned_users_results: [{ rest_id: ME }] } } : {}) };
    return out;
  };
  fake.handle("manage-post", (request) => {
    const { restId } = variablesOf(request);
    return ok({ tweet_result_by_rest_id: texts[restId] ? { result: make(restId) } : {} });
  });
  fake.handle("person-profile", () => ok({ user_result_by_screen_name: { result: { __typename: "User", rest_id: ME, core: { screen_name: "sample_reader" }, highlights_info: { can_highlight_tweets: state.canHighlight } } } }));
  fake.handle("manage-highlighted", (request) => ok({ tweet_result_by_rest_id: { result: { __typename: "Tweet", rest_id: variablesOf(request).tweetId, highlights_info: { highlighted: state.highlighted.has(variablesOf(request).tweetId) } } } }));
  fake.handle("manage-repliers", () => ok({ viewer_v2: { is_active_creator: false }, get_conversation_control_settings: { settings: [{ policy: "Co", available: true }, { policy: "MyNetwork", available: state.network }] } }));
  fake.handle("manage-hidden", (request) => {
    const root = variablesOf(request).rootTweetId;
    const rows = [...state.hidden].filter((id) => texts[id]?.[2] === root).map((id) => tweetEntry(make(id)));
    return ok({ tweet_result_by_rest_id: { result: { __typename: "Tweet", moderated_tweet_timeline: { timeline: { instructions: instructions(rows, {}) } } } } });
  });
  fake.handle("manage-asked", (request) => {
    const id = variablesOf(request).tweetId;
    return ok({ note_request: { has_live_note: state.noted.has(id), ...(state.asked.has(id) ? { created_at: 1760000000000 } : {}) }, post: {} });
  });
  const write = (id: string, act: (sent: Json) => Json, refusal: (code: string) => Json = () => ({})): void =>
    fake.handle(id, (request) => {
      const sent = Object.keys(variablesOf(request)).length ? variablesOf(request) : (request.body as Json);
      state.writes.push(`${id} ${Object.values(sent).join(" ")}`);
      const refused = state.refuse;
      state.refuse = "";
      return ok(refused ? refusal(refused) : act(sent));
    });
  const no = (member: string) => () => ({ [member]: { success: false } });
  write("manage-pin", ({ tweetId }) => ((state.pinned = tweetId), { pin_tweet: { success: true, added_tweet_to_highlights: false } }), no("pin_tweet"));
  write("manage-unpin", () => ((state.pinned = ""), { unpin_tweet: { success: true } }));
  write("manage-highlight", ({ tweetId }) => (state.highlighted.add(tweetId), { tweet_highlights_put: { success: true } }), no("tweet_highlights_put"));
  write("manage-unhighlight", ({ tweetId }) => (state.highlighted.delete(tweetId), { tweet_highlights_delete: { success: true } }));
  write("manage-limit", ({ tweetId, mode }) => ((state.policy[tweetId] = mode), { tweet_conversation_control_put: "Done" }));
  write("manage-open", ({ tweetId }) => (delete state.policy[tweetId], { tweet_conversation_control_delete: "Done" }));
  write("manage-hide", ({ tweetId }) => (state.hidden.add(tweetId), { tweet_moderate_put: "Done" }));
  write("manage-show", ({ tweetId }) => (state.hidden.delete(tweetId), { tweet_unmoderate_put: "Done" }));
  write("manage-leave", ({ tweetId }) => (state.left.add(tweetId), { unmention_user: "Done" }), (code) => ({ unmention_user: code }));
  write("manage-ask-note", ({ tweetId }) => (state.asked.add(tweetId), { birdwatchbatsignal_create: { __typename: "BirdwatchBatSignal" } }), (error_code) => ({ birdwatchbatsignal_create: { __typename: "BirdwatchError", error_code } }));
  for (const [id, on] of [["manage-mute", true], ["manage-unmute", false]] as const)
    fake.handle(id, (request) => {
      const one = String((request.body as Json).tweet_id);
      state.writes.push(`${id} ${one}`);
      if (on) state.muted.add(one);
      else state.muted.delete(one);
      return { unchecked: true, body: { id_str: one } };
    });
  return state;
}

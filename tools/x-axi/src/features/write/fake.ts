import { join } from "node:path";
import type { Fake } from "axi-site-kit/testing";
import { fixtureOf, instructions, post, variablesOf } from "../../../test/e2e/timeline.ts";

/** One own post, one of somebody else, and three that X keeps from being answered, quoted or deleted. */
type Json = any;
export interface WriteState {
  /** The account pays for long posts and long videos. */
  premium: boolean;
  deleted: string[];
  /** So many reads after a delete still show the post. */
  slow: number;
}
export const OWN = "2000000000000004001";
export const OTHER = "2000000000000004002";
export const CLOSED = "2000000000000004003";
export const SECRET = "2000000000000004004";
export const REPOST = "2000000000000004005";

/** A community the owner is a member of, and one they are not. */
export const HERBS = "1000000000000000301";
export const SHIPS = "1000000000000000302";

export default function install(fake: Fake): WriteState {
  const state: WriteState = { premium: false, deleted: [], slow: 0 };
  const shape = fixtureOf(join(import.meta.dirname, "fixtures", "write-post.json"));
  const make = (id: string, by: string, text: string, more: Json = {}): Json => post(shape, { id, by, text, more });
  const secret = make(SECRET, "sample_locked", "For my followers");
  secret.core.user_results.result.privacy = { protected: true };
  const posts: Record<string, Json> = {
    [OWN]: make(OWN, "sample_reader", "deneme"),
    [OTHER]: make(OTHER, "sample_writer", "What do you think?"),
    [CLOSED]: { __typename: "TweetWithVisibilityResults", tweet: make(CLOSED, "sample_writer", "Only friends answer"), limited_action_results: { limited_actions: [{ limited_action_type: "Reply" }] } },
    [SECRET]: secret,
    [REPOST]: make(REPOST, "sample_reader", "RT", { legacy: { retweeted_status_results: { result: make(OTHER, "sample_writer", "What do you think?") } } }),
  };
  fake.handle("write-post", (request) => {
    const id = String(variablesOf(request).restId);
    const hidden = state.deleted.includes(id) && state.slow-- <= 0;
    return { unchecked: true, body: { data: { tweet_result_by_rest_id: posts[id] && !hidden ? { result: posts[id] } : {} } } };
  });
  fake.handle("account-rights", () => {
    const held = ["feature/sample", ...(state.premium ? ["client_feature_switch/subscriptions_feature_1014/true", "client_feature_switch/subscriptions_long_video_upload/true"] : [])];
    return { unchecked: true, body: { data: { viewer: { claims: [{ id: "c", resources: held.map((rest_id) => ({ id: rest_id, rest_id })) }] } } } };
  });
  const community = (id: string): Json => ({ __typename: "Community", rest_id: id, name: id === HERBS ? "Herb &amp; growers" : "Ships", rules: [{ name: "Be kind." }, { name: "No ads." }], viewer_relationship: { role: id === HERBS ? "Member" : "NonMember" }, actions: {} });
  fake.handle("write-community", (request) => {
    const id = String(variablesOf(request).communityId);
    return { unchecked: true, body: { data: { community_results_by_rest_id: { result: id === HERBS || id === SHIPS ? community(id) : { __typename: "CommunityUnavailable" } } } } };
  });
  fake.handle("write-communities", () => {
    const entry = { entry_id: `community-${HERBS}`, content: { __typename: "TimelineTimelineItem", itemContent: { __typename: "TimelineCommunity", community_results: { rest_id: HERBS, result: community(HERBS) } } } };
    return { unchecked: true, body: { data: { viewer_v2: { user_results: { result: { __typename: "User", community_memberships_timeline: { timeline: { instructions: instructions([entry], {}) } } } } } } } };
  });
  fake.handle("write-delete", (request) => {
    state.deleted.push(String((request.body as Json).variables.tweetId));
    return { unchecked: true, body: { data: { delete_tweet: { tweet_results: {} } } } };
  });
  return state;
}

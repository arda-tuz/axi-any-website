import { join } from "node:path";
import type { Fake } from "axi-site-kit/testing";
import { fixtureOf, instructions, post, tweetEntry, tweetItem, variablesOf } from "../../../test/e2e/timeline.ts";

/** Invented communities: one the owner is in, an open one, one where a moderator decides, one that threw the owner out, one that is the owner's own. */
type Json = any;
interface FakeCommunity {
  id: string;
  name: string;
  role: string;
  policy: string;
  /** Why the owner cannot join at once. */
  noJoin?: string | undefined;
  noLeave?: string;
  question?: string;
  members: string[];
}
export interface CommunitiesState {
  communities: Map<string, FakeCommunity>;
  /** The writes, in order, with what they carried. */
  writes: Array<{ of: string; sent: Json }>;
  /** What each read of posts asked for. */
  asked: Json[];
  /** X takes a request to join and answers with another type. */
  refuse: boolean;
}
export const [HERBS, SKY, SHIPS, CAVES, TREES] = ["1500000000000000201", "1500000000000000202", "1500000000000000203", "1500000000000000204", "1500000000000000205"] as const;
export const idOf = (n: number): string => String(2000000000000006000n + BigInt(n));
/** A page of 3 posts at a time, this many in all. */
export const POSTS = 7;

const user = (id: string, handle: string, name: string): Json => ({ __typename: "User", rest_id: id, core: { name, screen_name: handle }, profile_bio: { description: "Grows &amp; sells", entities: { description: {} } }, verification: { is_blue_verified: false }, relationship_perspectives: { following: false, followed_by: false } });
const PEOPLE: Record<string, Json> = { "51": user("51", "herb_ann", "Ann"), "52": user("52", "herb_bo", "Bo"), "53": { __typename: "UserUnavailable", unavailable_reason: "Suspended" } };

export default function install(fake: Fake): CommunitiesState {
  const state: CommunitiesState = { communities: new Map(), writes: [], asked: [], refuse: false };
  const put = (one: Partial<FakeCommunity> & { id: string; name: string }): void => void state.communities.set(one.id, { role: "NonMember", policy: "Open", members: ["51"], ...one });
  put({ id: HERBS, name: "Herbs &amp; spices", role: "Member", members: ["51", "52", "53"] });
  put({ id: SKY, name: "Sky" });
  put({ id: SHIPS, name: "Ships", policy: "RestrictedJoinRequestsRequireModeratorApproval", noJoin: "ViewerRequestRequired", question: "Which ship &amp; why?" });
  put({ id: CAVES, name: "Caves", noJoin: "ViewerIsRemoved" });
  put({ id: TREES, name: "Trees", role: "Admin", noLeave: "ViewerIsSoleAdmin" });
  const shape = fixtureOf(join(import.meta.dirname, "fixtures", "communities-posts.json"));
  const ok = (data: Json): Json => ({ unchecked: true, body: { data } });
  const end = { __typename: "TimelineTerminateTimeline", direction: "Bottom" };
  const small = (one: FakeCommunity): Json => ({ __typename: "Community", rest_id: one.id, name: one.name, member_count: 5800 + one.members.length, is_nsfw: one.id === CAVES, is_pinned: one.id === HERBS, ...(one.id === SKY ? {} : { primary_community_topic: { topic_name: "Gardening" } }) });
  const whole = (one: FakeCommunity): Json => ({
    ...small(one),
    description: "Who grows &lt;what&gt;",
    created_at: Date.UTC(2024, 4, 6, 7, 8),
    creator_results: { result: PEOPLE["51"] },
    join_policy: one.policy,
    question: one.question ?? "",
    rules: ["Be kind.", "No &amp; never ads."].map((name, i) => ({ __typename: "CommunityRule", rest_id: String(i), name })),
    viewer_relationship: { role: one.role, moderation_state: one.noJoin === "ViewerIsRemoved" ? { __typename: "CommunityUserRemovedModerationState", rule: { name: "Be kind." } } : { __typename: "CommunityUserDefaultModerationState" } },
    actions: {
      join_action_result: one.role !== "NonMember" ? { __typename: "CommunityJoinActionUnavailable", reason: "ViewerIsMember", message: "" } : one.noJoin ? { __typename: "CommunityJoinActionUnavailable", reason: one.noJoin, message: "" } : { __typename: "CommunityJoinAction" },
      leave_action_result: one.role === "NonMember" ? { __typename: "CommunityLeaveActionUnavailable", reason: "ViewerNotMember" } : one.noLeave ? { __typename: "CommunityLeaveActionUnavailable", reason: one.noLeave } : { __typename: "CommunityLeaveAction" },
    },
  });
  const get = (id: string): FakeCommunity | undefined => state.communities.get(id);
  const holder = (id: string, inner: (one: FakeCommunity) => Json): Json => {
    const one = get(id);
    return { community_results_by_rest_id: { result: one ? { __typename: "Community", rest_id: id, ...inner(one) } : { __typename: "CommunityUnavailable" } } };
  };

  fake.handle("communities-mine", () => {
    const own = [...state.communities.values()].filter((one) => one.role !== "NonMember");
    const entries = own.map((one) => ({ entry_id: `community-${one.id}`, content: { __typename: "TimelineTimelineItem", itemContent: { __typename: "TimelineCommunity", community_results: { rest_id: one.id, result: small(one) } } } }));
    return ok({ viewer_v2: { user_results: { result: { __typename: "User", community_memberships_timeline: { timeline: { instructions: [...instructions(entries, {}), end] } } } } } });
  });
  fake.handle("communities-search", (request) => ok({ communities_search_slice: { items_results: variablesOf(request).query === "s sea" ? [SKY, SHIPS].map((id) => ({ result: small(get(id) as FakeCommunity) })) : [] } }));
  fake.handle("communities-topics", () => ok({ fetch_user_community_topics: { community_topics: [{ topic_id: "1", topic_name: "Sports", subtopics: [{ topic_id: "2", topic_name: "Rowing" }] }, { topic_id: "901", topic_name: "Science", subtopics: [] }] } }));
  fake.handle("communities-one", (request) => {
    const one = get(variablesOf(request).communityId);
    return ok({ community_results_by_rest_id: { result: one ? whole(one) : { __typename: "CommunityUnavailable" } } });
  });

  const make = (n: number, text: string, more: Json = {}): Json => post(shape, { id: idOf(n), by: "herb_ann", name: "Ann", text, at: Date.UTC(2026, 2, 28 - (n % 100)), more });
  /** Three posts a page; the last page is followed by an empty one, as X does it. */
  const page = (cursor: string | null, entry: (n: number) => Json, first: number): Json => {
    const from = Number(cursor ?? 0);
    const entries = Array.from({ length: Math.max(0, Math.min(3, POSTS - from)) }, (_, i) => entry(first + from + i + 1));
    return { timeline: { instructions: [{ __typename: "TimelineClearCache" }, ...instructions(entries, { top: "T", bottom: String(from + entries.length) })] } };
  };
  /** X writes the community above the post, and mixes its own suggestions of communities into the list. */
  const mixed = (id: string, member: string, first: number, of: string): void =>
    fake.handle(id, (request) => {
      const sent = variablesOf(request);
      state.asked.push({ of: id, topicId: sent.topicId, cursor: sent.cursor });
      const answer = page(sent.cursor, (n) => {
        const entry = tweetEntry(make(n, `Post ${n}`));
        entry.content.itemContent.social_context = { __typename: "TimelineGeneralContext", context_type: "Community", text: (get(of) as FakeCommunity).name, landing_url: { url: `https://twitter.com/i/communities/${of}`, url_type: "ExternalUrl" } };
        return entry;
      }, first);
      if (!sent.cursor) answer.timeline.instructions[1].entries.splice(2, 0, { entry_id: "community-to-join-1", content: { __typename: "TimelineTimelineModule", header: { text: "Discover new Communities" }, items: [{ entry_id: "community-to-join-1-1", item: { itemContent: { __typename: "TimelineCommunity", community_results: { rest_id: SKY, result: small(get(SKY) as FakeCommunity) } } } }] } });
      return ok({ viewer_v2: { [member]: answer } });
    });
  mixed("communities-new", "communities_timeline", 100, HERBS);
  mixed("communities-ranked", "ranked_communities_timeline", 200, HERBS);
  mixed("communities-explore", "explore_communities_timeline", 300, SKY);

  fake.handle("communities-posts", (request) => {
    const sent = variablesOf(request);
    state.asked.push({ of: "posts", mode: sent.rankingMode, cursor: sent.cursor });
    return ok(holder(sent.communityId, () => ({ ranked_community_timeline: page(sent.cursor, (n) => tweetEntry(make(n, `Leaf ${n}`)), { Relevance: 0, Recency: 10, Likes: 20 }[sent.rankingMode as "Likes"]) })));
  });
  fake.handle("communities-words", (request) => {
    const sent = variablesOf(request);
    state.asked.push({ of: "words", mode: sent.rankingMode, query: sent.query });
    return ok(holder(sent.communityId, () => ({ community_filtered_timeline: sent.query === "mint" ? page(sent.cursor, (n) => tweetEntry(make(n, `Mint ${n}`)), 30) : { timeline: { instructions: instructions([], { top: "T", bottom: "0" }) } } })));
  });
  fake.handle("communities-media", (request) => {
    const { communityId, cursor } = variablesOf(request);
    const tile = (n: number): Json => ({ entry_id: `communities-grid-0-tweet-${idOf(n)}`, item: { itemContent: tweetItem(make(n, `Picture ${n}`)) } });
    // The later pages of a grid leave out when a post was written.
    const later = (n: number): Json => {
      const one = tile(n);
      one.item.itemContent.tweet_results.result.details = { full_text: `Picture ${n}` };
      return one;
    };
    const pages: Record<string, Json[]> = {
      first: [{ __typename: "TimelineTerminateTimeline", direction: "Top" }, ...instructions([{ entry_id: "communities-grid-0", content: { __typename: "TimelineTimelineModule", items: [tile(41), tile(42)] } }], { top: "T", bottom: "G2" })],
      G2: [{ __typename: "TimelineAddToModule", module_entry_id: "communities-grid-0", module_items: [later(43)] }, ...instructions([], { bottom: "G3" })],
      G3: instructions([], { bottom: "G3" }),
    };
    return ok(holder(communityId, () => ({ community_media_timeline: { timeline: { instructions: pages[cursor ?? "first"] } } })));
  });
  const crowd = (id: string, member: string, of: (one: FakeCommunity) => string[]): void =>
    fake.handle(id, (request) => {
      const { communityId, cursor } = variablesOf(request);
      return ok(holder(communityId, (one) => {
        const ids = of(one);
        const from = cursor ? Number(cursor.slice(1)) : 0;
        const entries = ids.slice(from, from + 2).map((n) => ({ entry_id: `user-${n}`, content: { __typename: "TimelineTimelineItem", itemContent: { __typename: "TimelineUser", user_results: { rest_id: n, result: PEOPLE[n] } } } }));
        const last = from + 2 >= ids.length;
        return { [member]: { timeline: { instructions: [...instructions(entries, last ? {} : { bottom: `M${from + 2}` }), ...(last ? [end] : [])] } } };
      }));
    });
  crowd("communities-members", "members_timeline", (one) => one.members);
  crowd("communities-moderators", "moderators_timeline", (one) => one.members.slice(0, 1));

  const writing = (id: string, act: (one: FakeCommunity) => Json): void =>
    fake.handle(id, (request) => {
      const sent = variablesOf(request);
      state.writes.push({ of: id.replace("communities-", ""), sent });
      return ok(act(get(sent.communityId) as FakeCommunity));
    });
  writing("communities-join", (one) => ((one.role = "Member"), { community_join: whole(one) }));
  writing("communities-ask", (one) => {
    if (state.refuse) return { community_join_request_create: { __typename: "CommunityJoinRequestUnavailable" } };
    one.noJoin = "ViewerRequestPending";
    return { community_join_request_create: { __typename: "CommunityJoinRequest", user_relationship: { community_results: { result: whole(one) } } } };
  });
  writing("communities-leave", (one) => ((one.role = "NonMember"), { community_leave: whole(one) }));
  return state;
}

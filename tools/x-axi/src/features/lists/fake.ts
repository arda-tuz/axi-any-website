import { join } from "node:path";
import type { Fake } from "axi-site-kit/testing";
import { fixtureOf, instructions, post, tweetEntry, tweetItem, variablesOf } from "../../../test/e2e/timeline.ts";

/** Four invented lists: a private and a public one of the owner, a followed one of somebody else, and one the owner has nothing to do with. */
type Json = any;
interface FakeList {
  id: string;
  name: string;
  description: string | null;
  mode: "Public" | "Private";
  owner: Json;
  members: string[];
  following: boolean;
}
export interface ListsState {
  lists: Map<string, FakeList>;
  /** The writes, in order, with what they carried. */
  writes: Array<{ of: string; sent: Json }>;
  /** The operations of every read. */
  reads: string[];
  /** Pinned tabs: `Tag:AI`, `List:<id>`. */
  tabs: string[];
  /** So many tabs fit on Home. */
  room: number;
  /** The next created list never becomes visible. */
  swallow: boolean;
}
export const [HERBS, TREES, SKY, SHIPS] = ["1000000000000000201", "1000000000000000202", "1000000000000000203", "1000000000000000204"] as const;
const ME = "1000000000000000001";
export const idOf = (n: number): string => String(2000000000000005000n + BigInt(n));
/** Posts of the list Sky: X sends as many as it likes, here 5 on a page. */
export const POSTS = 12;

const user = (id: string, handle: string, name: string): Json => ({ __typename: "User", rest_id: id, core: { name, screen_name: handle }, profile_bio: { description: "Grows &amp; sells", entities: { description: {} } }, privacy: { protected: false }, verification: { is_blue_verified: false }, relationship_perspectives: { following: false, followed_by: false, muting: false, blocking: false } });
export const TOPICS: Record<string, string> = { AI: "Artificial intelligence", Garden: "Gardening", Sea: "Sea and ships" };

export default function install(fake: Fake): ListsState {
  const people: Record<string, Json> = { [ME]: user(ME, "sample_reader", "Reader"), "31": user("31", "herb_ann", "Ann"), "32": user("32", "herb_bo", "Bo"), "33": user("33", "sky_office", "Sky Office") };
  const state: ListsState = { lists: new Map(), writes: [], reads: [], tabs: ["Tag:AI", "Tag:Garden"], room: 4, swallow: false };
  const put = (id: string, name: string, owner: string, more: Partial<FakeList> = {}): void => void state.lists.set(id, { id, name, description: null, mode: "Public", owner: people[owner], members: [], following: false, ...more });
  put(HERBS, "Herbs &amp; spices", ME, { description: "Who grows &lt;what&gt;", mode: "Private", members: ["31", "32"] });
  put(TREES, "Trees", ME);
  put(SKY, "Sky", "33", { members: ["33"], following: true });
  put(SHIPS, "Ships", "33");
  const shape = fixtureOf(join(import.meta.dirname, "fixtures", "lists-posts.json"));
  const ok = (data: Json): Json => ({ unchecked: true, body: { data } });
  /** As X does it: no id of the owner, an own list counts as followed, and no word about 0 members or followers. */
  const item = (list: FakeList): Json => ({ __typename: "TimelineTwitterList", list: { __typename: "List", rest_id: list.id, name: list.name, accessibility: list.mode, ...(list.members.length ? { members_context: `${list.members.length} members` } : {}), ...(list.id === SKY ? { followers_context: "2.2K followers including @herb_ann" } : {}), following: list.following || list.owner.rest_id === ME, pinning: state.tabs.includes(`List:${list.id}`), owner_results: { result: { ...list.owner, rest_id: undefined } } } });
  const plain = (list: FakeList): Json => ({ entry_id: `list-${list.id}`, content: { __typename: "TimelineTimelineItem", itemContent: item(list) } });
  const group = (id: string, header: string, items: Json[]): Json => ({ entry_id: id, content: { __typename: "TimelineTimelineModule", header: { text: header }, items: items.map((itemContent, i) => ({ entry_id: `${id}-${i}`, item: { itemContent } })) } });
  const end = { __typename: "TimelineTerminateTimeline", direction: "Bottom" };
  const get = (id: string): FakeList => state.lists.get(id) as FakeList;
  const reading = (id: string, answer: (variables: Json) => Json): void =>
    fake.handle(id, (request) => {
      state.reads.push(id);
      return ok(answer(variablesOf(request)));
    });

  reading("lists-mine", () => {
    const own = [...state.lists.values()].filter((list) => list.owner.rest_id === ME || list.following);
    const pinned = own.filter((list) => state.tabs.includes(`List:${list.id}`));
    return { viewer_v2: { list_management_timeline: { timeline: { instructions: [end, ...instructions([
      ...(pinned.length ? [group("pinned-list-module-1", "Pinned Lists", pinned.map(item))] : []),
      group("list-to-follow-module-1", "Discover new Lists", [item({ ...get(SHIPS), id: "1000000000000000299", name: "Advice of X" })]),
      group("owned-subscribed-list-module-1", "Your Lists", own.length ? own.map(item) : [{ __typename: "TimelineMessagePrompt" }]),
    ], { bottom: "M" })] } } } };
  });
  reading("lists-suggested", () => ({ list_discovery_list_mixer_timeline: { timeline: { instructions: [end, ...instructions([group("list-discovery-1", "Discover new Lists", [item(get(SHIPS))])], {})] } } }));
  reading("lists-search", ({ query, cursor }) => {
    const found = query === "s" && !cursor ? [SKY, SHIPS].map((id) => item(get(id))) : [];
    return { search_by_raw_query: { list_search_timeline: { timeline: { instructions: found.length ? instructions([group("list-search-0", "", found)], { bottom: "S2" }) : [end] } } } };
  });
  const byPerson = (id: string, member: string, find: (name: string) => string[]): void =>
    reading(id, ({ screenName }) => {
      if (!Object.values(people).some((one) => one.core.screen_name === screenName)) return {};
      return { user_result_by_screen_name: { result: { __typename: "User", [member]: { timeline: { instructions: instructions(find(screenName).map((list) => plain(get(list))), { top: "-1|1", bottom: "0|2" }) } } } } };
    });
  byPerson("lists-of", "all_subscribed_lists_timeline", (name) => (name === "sky_office" ? [SKY, SHIPS] : []));
  byPerson("lists-with", "memberships_timeline", (name) => (name === "sky_office" ? [SKY] : []));
  reading("lists-one", ({ listId }) => {
    const list = state.lists.get(listId);
    return { list_by_rest_id_v2: { id: "l", rest_id: listId, ...(list ? { name: list.name, description: list.description ?? "", mode: list.mode, member_count: list.members.length, subscriber_count: list.id === SKY ? 2263 : 0, following: list.following, owner_results: { result: list.owner } } : {}) } };
  });
  const make = (n: number, more: Json = {}): Json => post(shape, { id: idOf(n), by: "sky_office", name: "Sky Office", text: n === 2 ? `Clouds. ${"Grey and white. ".repeat(25)}Then rain.` : `Sky ${n}`, at: Date.UTC(2026, 2, 28 - n), more });
  reading("lists-posts", ({ listId, cursor }) => {
    if (!state.lists.has(listId)) return { list_by_rest_id_v2: { rest_id: listId, tweets_timeline: {} } };
    const from = Number(cursor ?? 0);
    const rows = listId === SKY ? Array.from({ length: Math.max(0, Math.min(5, POSTS - from)) }, (_, i) => make(from + i + 1)) : [];
    const entries = rows.map((row) => tweetEntry(row));
    // Two posts of one talk stand together.
    if (from === 0 && entries.length) entries.splice(2, 2, { entry_id: "list-conversation-1", content: { __typename: "TimelineTimelineModule", items: [make(3), make(4)].map((row, i) => ({ entry_id: `list-conversation-1-tweet-${i}`, item: { itemContent: tweetItem(row) } })) } });
    return { list_by_rest_id_v2: { rest_id: listId, tweets_timeline: { timeline: { instructions: instructions(entries, { top: "T", bottom: String(from + rows.length) }) } } } };
  });
  const crowd = (id: string, member: string, of: (list: FakeList) => string[]): void =>
    reading(id, ({ listId, cursor }) => {
      const list = state.lists.get(listId);
      const from = Number(String(cursor ?? "0").split("|")[0]);
      const ids = list ? of(list) : [];
      const entries = ids.slice(from, from + 1).map((one) => ({ entry_id: `user-${one}`, content: { __typename: "TimelineTimelineItem", itemContent: { __typename: "TimelineUser", user_results: { rest_id: one, result: people[one] } } } }));
      return { list_by_rest_id_v2: { rest_id: listId, [member]: list ? { timeline: { instructions: [end, ...instructions(entries, { bottom: `${from + 1 < ids.length ? from + 1 : 0}|9` })] } } : {} } };
    });
  crowd("lists-members", "members_timeline", (list) => list.members);
  crowd("lists-followers", "subscribers_timeline", (list) => (list.id === SKY ? [ME] : []));
  reading("lists-holds", ({ listId, u0 }) => ({ list_by_rest_id_v2: { m0: get(listId).members.includes(u0) } }));

  const writing = (id: string, answer: (sent: Json) => Json): void =>
    fake.handle(id, (request) => {
      const sent = variablesOf(request);
      state.writes.push({ of: id.replace("lists-", ""), sent });
      return ok(answer(sent));
    });
  let next = 300;
  writing("lists-create", ({ name, description, isPrivate }) => {
    const id = `1000000000000000${next++}`;
    if (!state.swallow) put(id, name, ME, { description, mode: isPrivate ? "Private" : "Public" });
    return { list_create_v2: { rest_id: id, name } };
  });
  writing("lists-update", ({ listId, name, description, isPrivate }) => {
    Object.assign(get(listId), { name, description, mode: isPrivate ? "Private" : "Public" });
    return { list_update_v2: { name, description, accessibility: isPrivate ? "Private" : "Public" } };
  });
  writing("lists-delete", ({ listId }) => (state.lists.delete(listId), { list_delete: "Done" }));
  writing("lists-add", ({ listId, userId }) => {
    if (userId === "33") return { list_member_add_v4: { __typename: "AddListMemberInvalidRequestResult", add_list_member_invalid_request_reason: "MaxMembersExceeded" } };
    get(listId).members.push(userId);
    return { list_member_add_v4: { __typename: "AddListMemberSuccessResult" } };
  });
  writing("lists-take-out", ({ listId, userId }) => {
    const list = get(listId);
    list.members = list.members.filter((one) => one !== userId);
    return { list_member_remove_v3: { __typename: "List" } };
  });
  writing("lists-follow", ({ listId }) => ((get(listId).following = true), { list_subscribe_v3: { rest_id: listId, following: true } }));
  writing("lists-unfollow", ({ listId }) => ((get(listId).following = false), { list_unsubscribe_v3: { rest_id: listId, following: false } }));

  // The tabs of Home.
  const tab = (key: string): Json => {
    const [type, id] = key.split(":") as [string, string];
    if (type === "Tag") return { __typename: "TagPinnedTimeline", tag: `tag-${id}`, name: TOPICS[id], tab_label: id };
    if (type === "List") return { __typename: "ListPinnedTimeline", list: { rest_id: id, name: get(id).name } };
    return { __typename: "CommunityPinnedTimeline", community_results: { result: { __typename: "Community", rest_id: id, name: "Harbour talk" } } };
  };
  const keyOf = (type: string, id: string, strId: string | null): string => (type === "Tag" ? `Tag:${String(strId).replace("tag-", "")}` : `${type}:${id}`);
  reading("lists-tabs", () => ({ pinned_timelines: { pinned_timelines: state.tabs.map(tab) }, pinnable_timelines: { pinnable_timelines: [...Object.keys(TOPICS).map((id) => `Tag:${id}`), "Community:88"].filter((key) => !state.tabs.includes(key)).map(tab) } }));
  writing("lists-pin", ({ id, type, strId }) => {
    if (state.tabs.length >= state.room) return { pin_timeline: { __typename: "PinTimelineErrorResult", message: "Limit", reason: "MaxPinCapacityExceeded" } };
    state.tabs.push(keyOf(type, id, strId));
    return { pin_timeline: { __typename: "PinTimelineSuccessResult" } };
  });
  writing("lists-unpin", ({ id, type, strId }) => {
    state.tabs = state.tabs.filter((key) => key !== keyOf(type, id, strId));
    return { unpin_timeline: { __typename: "UnpinTimelineSuccessResult" } };
  });
  writing("lists-order", ({ pinnedTimelineItems }) => {
    state.tabs = pinnedTimelineItems.map((one: Json) => keyOf(one.pinned_timeline_type, one.id, one.str_id));
    return { update_pinned_timelines: { pinned_timelines: state.tabs.map(tab) } };
  });
  fake.handle("person-profile", (request) => {
    const found = Object.values(people).find((one) => one.core.screen_name === variablesOf(request).screenName);
    return ok(found ? { user_result_by_screen_name: { result: found } } : {});
  });
  return state;
}

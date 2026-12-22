import type { Fake } from "axi-site-kit/testing";
import { instructions, variablesOf } from "../../../test/e2e/timeline.ts";

/** Who follows whom around the invented accounts of `fake.ts`, and the owner's lists of muted, blocked and asking accounts. */
type Json = any;
export interface NetworkState {
  muted: Set<string>;
  blocked: Set<string>;
  /** Accounts that do not follow the owner any more, or do since a request was accepted. */
  followsOwner: Map<string, boolean>;
  bell: Set<string>;
  hidden: Set<string>;
  /** Ids of the people who ask to follow the owner. */
  asking: string[];
  /** The owner's posts are protected. */
  closed: boolean;
  /** `mute 9001`, `switch 9001 device=true`. */
  changes: string[];
  /** Every read of a list: operation, cursor. */
  lists: Array<{ of: string; cursor: string | null }>;
}
/** Followers of @sample_agency: 70 on X's first page, 50 on the next. */
export const FOLLOWERS = 95;

const person = (id: number, handle: string, more: Json = {}): Json => ({
  __typename: "User", rest_id: String(id), core: { name: `Fan ${id}`, screen_name: handle }, profile_bio: { description: "I &amp; the sky", entities: { description: {} } }, privacy: { protected: false }, verification: { is_blue_verified: false },
  relationship_perspectives: { following: false, followed_by: false, muting: false, blocking: false }, ...more,
});
const entry = (result: Json, id: string = result.rest_id): Json => ({ entry_id: `user-${id}`, content: { __typename: "TimelineTimelineItem", itemContent: { __typename: "TimelineUser", user_results: { rest_id: id, result } } } });

export function network(fake: Fake, exists: (name: string) => boolean): NetworkState {
  const state: NetworkState = { muted: new Set(), blocked: new Set(), followsOwner: new Map(), bell: new Set(), hidden: new Set(), asking: ["9004"], closed: false, changes: [], lists: [] };
  /** As X does it: its end mark stands on every page, only the place in the cursor tells the end. */
  const page = (entries: Json[], next: number): Json[] => [{ __typename: "TimelineTerminateTimeline", direction: "Bottom" }, ...instructions(entries, { top: "-1|100", bottom: `${next}|200` })];
  const note = (of: string, request: Json): string | null => {
    const { cursor = null } = variablesOf(request);
    state.lists.push({ of, cursor });
    return cursor;
  };
  const around = (id: string, list: string, make: (cursor: string | null) => Json[]): void =>
    fake.handle(id, (request) => {
      const cursor = note(id, request);
      const name = String(variablesOf(request).screenName).toLowerCase();
      if (!exists(name)) return { unchecked: true, body: { data: {} } };
      return { unchecked: true, body: { data: { user_result_by_screen_name: { result: { __typename: "User", [list]: { timeline: { instructions: name === "sample_agency" ? make(cursor) : page([], 0) } } } } } } };
    });
  around("people-followers", "followers_timeline", (cursor) => {
    const from = cursor ? Number(cursor.split("|")[0]) : 0;
    const to = Math.min(FOLLOWERS, from + (from ? 50 : 70));
    return page(Array.from({ length: to - from }, (_, i) => entry(person(5001 + from + i, `fan_${from + i + 1}`))), to < FOLLOWERS ? to : 0);
  });
  around("people-verified-followers", "blue_verified_followers_timeline", () => page([entry(person(5001, "fan_1", { verification: { is_blue_verified: true } }))], 0));
  around("people-known-followers", "friends_following_timeline", () => page([entry(person(5002, "fan_2", { relationship_perspectives: { following: true, followed_by: true } }))], 0));
  around("people-affiliates", "business_profile_team_timeline", () => page([entry(person(7001, "sample_lab")), entry(person(7002, "sample_museum"))], 0));
  around("people-following", "following_timeline", () => page([entry(person(6001, "a_friend")), entry({ __typename: "UserUnavailable", unavailable_reason: "Suspended" }, "6002")], 0));

  const own = (id: string, list: string, make: () => Json[]): void =>
    fake.handle(id, (request) => {
      note(id, request);
      return { unchecked: true, body: { data: { viewer_v2: { [list]: { timeline: { instructions: page(make(), 0) } } } } } };
    });
  const named = (ids: Iterable<string>): Json[] => [...ids].map((id) => entry(person(Number(id), id === "9004" ? "sample_asker" : `account_${id}`)));
  own("people-muted", "muting_timeline", () => named(state.muted));
  own("people-blocked", "blocking_timeline", () => named(state.blocked));
  own("people-requests", "incoming_follow_requests_timeline", () => named(state.asking));

  const change = (id: string, what: string, act: (user: string) => void): void =>
    fake.handle(id, (request) => {
      const user = String((request.body as Json).user_id);
      state.changes.push(`${what} ${user}`);
      act(user);
      return { unchecked: true, body: { id_str: user } };
    });
  change("people-mute", "mute", (user) => state.muted.add(user));
  change("people-unmute", "unmute", (user) => state.muted.delete(user));
  change("people-block", "block", (user) => (state.blocked.add(user), state.followsOwner.set(user, false)));
  fake.handle("people-switch", (request) => {
    const { id, device, retweets } = request.body as Json;
    state.changes.push(`switch ${id} ${device === undefined ? `retweets=${retweets}` : `device=${device}`}`);
    if (device !== undefined) state.bell[device === "true" ? "add" : "delete"](id);
    if (retweets !== undefined) state.hidden[retweets === "true" ? "delete" : "add"](id);
    return { unchecked: true, body: { relationship: { source: { notifications_enabled: state.bell.has(id) } } } };
  });
  const answer = (id: string, member: string, field: string, act: (user: string) => void): void =>
    fake.handle(id, (request) => {
      const user = String(variablesOf(request)[field]);
      state.changes.push(`${id.replace("people-", "")} ${user}`);
      act(user);
      return { unchecked: true, body: { data: { [member]: { __typename: "UserResults" } } } };
    });
  const answered = (user: string): void => void (state.asking = state.asking.filter((id) => id !== user));
  answer("people-accept-request", "accept_follow_request", "userId", (user) => (answered(user), state.followsOwner.set(user, true)));
  answer("people-refuse-request", "deny_follow_request", "userId", answered);
  answer("people-remove-follower", "remove_follower", "targetUserId", (user) => state.followsOwner.set(user, false));
  return state;
}

import { join } from "node:path";
import type { Fake } from "axi-site-kit/testing";
import { fixtureOf, instructions, post, tweetEntry, variablesOf } from "../../../test/e2e/timeline.ts";

/** One post on the fake site that can be liked and reposted; every other id is unknown. */
export interface ReactState {
  id: string;
  liked: boolean;
  reposted: boolean;
  /** The writes, in order. */
  writes: string[];
  /** So many reads after each write still show the state before it. */
  slow: number;
}

/** The account likes 25 posts; X gives 20 on a page. The newest like is number 25, and the posts' own dates run the other way. */
export const LIKES = 25;
const ME = "1000000000000000001";
export const likeId = (n: number): string => String(2000000000000001000n + BigInt(n));

export default function install(fake: Fake): ReactState {
  const state: ReactState = { id: "2000000000000000700", liked: false, reposted: false, writes: [], slow: 0 };
  const shape = fixtureOf(join(import.meta.dirname, "fixtures", "react-post.json"));
  let stale = 0;
  let before = { favorited: false, retweeted: false };
  fake.handle("react-post", (request) => {
    if (variablesOf(request).restId !== state.id) return { unchecked: true, body: { data: { tweet_result_by_rest_id: {} } } };
    const result = post(shape, { id: state.id, text: "Which tree is this?" });
    result.perspective = stale > 0 ? before : { favorited: state.liked, retweeted: state.reposted };
    if (stale > 0) stale--;
    return { unchecked: true, body: { data: { tweet_result_by_rest_id: { result } } } };
  });
  const list = fixtureOf(join(import.meta.dirname, "fixtures", "react-likes.json"));
  fake.handle("react-likes", (request) => {
    const { userId, count, cursor } = variablesOf(request);
    // For any other account X answers with an empty list.
    const from = userId !== ME ? 0 : cursor ? Number(cursor.slice(1)) : LIKES;
    const numbers = Array.from({ length: Math.min(from, count) }, (_, i) => from - i);
    const entries = numbers.map((n) => tweetEntry(post(list, { id: likeId(n), text: `Liked ${n}`, at: Date.UTC(2026, 0, 31 - n, 10), liked: true })));
    return { unchecked: true, body: { data: { user_result_by_rest_id: { result: { __typename: "User", favorites_by_time_timeline_v2: { timeline: { instructions: instructions(entries, { top: `T${from}`, bottom: `B${from - numbers.length}` }) } } } } } } };
  });
  const write = (id: string, act: () => unknown): void =>
    fake.handle(id, (request) => {
      before = { favorited: state.liked, retweeted: state.reposted };
      stale = state.slow;
      state.writes.push(`${id} ${variablesOf(request).tweetId}`);
      return { unchecked: true, body: { data: act() } };
    });
  write("react-like", () => ((state.liked = true), { favorite_tweet: "Done" }));
  write("react-unlike", () => ((state.liked = false), { unfavorite_tweet: "Done" }));
  write("react-unrepost", () => ((state.reposted = false), { unretweet: { source_tweet_results: { id: "t", rest_id: state.id, result: { __typename: "Tweet", id: "t" } } } }));
  return state;
}

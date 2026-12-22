import { join } from "node:path";
import type { Fake } from "axi-site-kit/testing";
import { fixtureOf, post, variablesOf } from "../../../test/e2e/timeline.ts";

/** Invented texts that are not posted: three drafts and two scheduled posts. The fake keeps what a write carries, as X does. */
type Json = any;
interface Row {
  id: string;
  request: Json;
  /** Seconds, as a request carries it. */
  at?: number;
  state?: string;
}
export interface DraftsState {
  drafts: Row[];
  scheduled: Row[];
  /** The writes, in order, with what they carried. */
  writes: Array<{ of: string; sent: Json }>;
  /** The next write is answered as done and changes nothing. */
  swallow: boolean;
}
export const [REPLY, PLAIN, NEXT, FAILED, THREAD] = ["1000000000000000301", "1000000000000000302", "1000000000000000303", "1000000000000000304", "1000000000000000306"] as const;
/** The post that is answered and quoted. */
export const ABOUT_POST = "2000000000000000801";
/** A minute that lies 40 days ahead. */
export const NEXT_AT = Math.floor(Date.now() / 60_000) * 60 + 40 * 86_400;

export default function install(fake: Fake): DraftsState {
  const state: DraftsState = {
    drafts: [
      { id: REPLY, request: { status: "Ash & oak <both>,\nI think", in_reply_to_status_id: ABOUT_POST, media_ids: ["71"], exclude_reply_user_ids: ["31"] } },
      { id: PLAIN, request: { status: "Notes on moss", media_ids: [] } },
      { id: THREAD, request: { status: "One", attachment_url: `https://x.com/i/status/${ABOUT_POST}`, thread_tweets: [{ status: "Two" }, { status: "Three" }] } },
    ],
    scheduled: [
      { id: NEXT, request: { status: "Open on Sunday", media_ids: [] }, at: NEXT_AT, state: "Scheduled" },
      { id: FAILED, request: { status: "Too late", media_ids: [] }, at: NEXT_AT - 60 * 86_400, state: "Failed" },
      { id: "1000000000000000305", request: { status: "Posted long ago", media_ids: [] }, at: NEXT_AT - 90 * 86_400, state: "Completed" },
    ],
    writes: [],
    swallow: false,
  };
  const shape = fixtureOf(join(import.meta.dirname, "fixtures", "drafts-post.json"));
  const ok = (data: Json): Json => ({ unchecked: true, body: { data } });
  const about = (): Json => post(shape, { id: ABOUT_POST, text: "Which tree is this?" });
  fake.handle("drafts-post", (request) => ok({ tweet_result_by_rest_id: variablesOf(request).restId === ABOUT_POST ? { result: about() } : {} }));
  // Of the further posts of a thread X names the type only.
  const row = ({ id, request, at, state: how }: Row): Json => ({
    id: `row-${id}`,
    rest_id: id,
    ...(request.in_reply_to_status_id ? { replied_tweet_results: { id: "r", rest_id: request.in_reply_to_status_id, result: about() } } : {}),
    tweet_create_request: { __typename: "PostTweetRequest", ...request, ...(request.thread_tweets ? { thread_tweets: request.thread_tweets.map(() => ({ __typename: "ThreadTweet" })) } : {}) },
    ...(at === undefined ? {} : { scheduling_info: { state: how, execute_at: at * 1000 } }),
  });
  fake.handle("drafts-list", () => ok({ viewer_v2: { draft_list: { response_data: state.drafts.map(row) } } }));
  fake.handle("drafts-scheduled", () => ok({ viewer_v2: { scheduled_tweet_list: state.scheduled.map(row) } }));

  let made = 2000000000000009000n;
  const write = (id: string, act: (sent: Json) => void, answer: (id: string) => Json): void =>
    fake.handle(id, (request) => {
      const sent = variablesOf(request);
      state.writes.push({ of: id, sent });
      made += 1n;
      if (!state.swallow) act(sent);
      state.swallow = false;
      return ok(answer(String(made)));
    });
  const replace = (rows: Row[], id: string, change: Partial<Row>): void => void Object.assign(rows.find((one) => one.id === id) as Row, change);
  write("drafts-put", ({ draft_tweet_id, post_tweet_request }) => replace(state.drafts, draft_tweet_id, { request: post_tweet_request }), () => ({ drafttweet_put: "Done" }));
  write("drafts-delete", ({ draft_tweet_ids }) => (state.drafts = state.drafts.filter(({ id }) => !draft_tweet_ids.includes(id))), () => ({ draft_tweets_batch_delete: "Done" }));
  write("drafts-schedule", ({ post_tweet_request, execute_at }) => state.scheduled.push({ id: String(made), request: post_tweet_request, at: execute_at, state: "Scheduled" }), (id) => ({ scheduledtweet_v2_insert: { rest_id: id, id: "s" } }));
  write("drafts-reschedule", ({ scheduled_tweet_id, post_tweet_request, execute_at }) => replace(state.scheduled, scheduled_tweet_id, { request: post_tweet_request, at: execute_at, state: "Scheduled" }), () => ({ scheduledtweet_put: "Done" }));
  // X can keep a deleted one, with this word on it.
  write("drafts-unschedule", ({ scheduled_tweet_id }) => replace(state.scheduled, scheduled_tweet_id, { state: "Canceled" }), () => ({ scheduledtweet_delete: "Done" }));
  return state;
}

import { join } from "node:path";
import type { Fake } from "axi-site-kit/testing";
import { cutInside, fixtureOf, instructions, opened, post, tweetEntry, variablesOf } from "../../../test/e2e/timeline.ts";

/** The bookmarks of the fake site: a list with the last saved first, and folders that a write changes. */
export interface BookmarksState {
  /** Post ids, the one saved last first. */
  saved: string[];
  folders: Array<{ id: string; name: string; posts: string[] }>;
  /** Posts that X no longer shows. */
  gone: Set<string>;
  /** The writes, in order: `add 1`, `put 1 Garden`. */
  writes: string[];
  /** How many reads after a write still show the state before it. */
  lag: number;
  /** After so many more pages of a folder X says that its limit is reached. */
  pagesLeft: number;
  /** So many next answers of a folder hold no list at all, as X's now and then do. */
  hollow: number;
  /** The variables of every list read. */
  asked: Array<Record<string, any>>;
}

const BASE = 2000000000000000000n;
/** The id of the n-th sample post. */
export const idOf = (n: number): string => String(BASE + BigInt(n));
/** Bookmark n was saved n minutes after this. */
const SAVED = Date.UTC(2026, 1, 1, 12);

/** Bookmark 90 quotes a post that quotes this long one, which X sends cut. */
export const DEEP = `${"Words that X cuts inside a quoted post. ".repeat(12)}The very last word, see https://t.co/deeplink01`;

export default function install(fake: Fake): BookmarksState {
  const folder = (id: number, name: string, ...posts: number[]): BookmarksState["folders"][number] => ({ id: String(2000000000000001000n + BigInt(id)), name, posts: posts.map(idOf) });
  const state: BookmarksState = {
    // 130 bookmarks: more than one page of 100. The newest post is not the last one saved.
    saved: Array.from({ length: 130 }, (_, i) => idOf(130 - i)),
    folders: [folder(1, "Tools & Parts", ...Array.from({ length: 25 }, (_, i) => 100 - i)), folder(2, "🌿 GARDENİNG", 3), folder(3, "Empty one"), folder(4, "Both", 3, 4)],
    gone: new Set([idOf(128)]),
    writes: [],
    lag: 0,
    pagesLeft: Number.POSITIVE_INFINITY,
    hollow: 0,
    asked: [],
  };
  const shape = fixtureOf(join(import.meta.dirname, "fixtures", "bookmarks-list.json"));
  const result = (id: string): any => {
    const n = Number(BigInt(id) - BASE);
    const found = post(shape, { id, text: n % 10 === 0 ? `A robot, number ${n}` : `Post number ${n}`, at: Date.UTC(2026, 0, 1) + n * 1000 });
    found.perspective.bookmarked = state.saved.includes(id);
    if (n === 90) {
      const deep = cutInside(post(shape, { id: idOf(902), by: "deep_writer", text: "" }), DEEP, [{ url: "https://t.co/deeplink01", expanded_url: "https://garden.example/deep" }]);
      const quoted = { ...post(shape, { id: idOf(901), by: "second_writer", text: "What it quotes" }), nested_quoted_tweet_results: { rest_id: deep.rest_id, result: deep } };
      found.quoted_tweet_results = { rest_id: quoted.rest_id, result: quoted };
    }
    return found;
  };
  const known = (id: string): boolean => BigInt(id) > BASE && BigInt(id) < BASE + 1000n && !state.gone.has(id);
  const entry = (id: string, sort: string): any => (known(id) ? { ...tweetEntry(result(id)), sort_index: sort } : { entry_id: `tweet-${id}`, sort_index: sort, content: { __typename: "TimelineTimelineItem", itemContent: { __typename: "TimelineTweet", tweet_results: {} } } });
  const savedAt = (id: string): string => String(BigInt(SAVED + Number(BigInt(id) - BASE) * 60_000) << 20n);
  const page = (ids: string[], variables: any, size: number, sort: (id: string) => string): any[] => {
    state.asked.push(variables);
    const from = Number(/^at(\d+)$/.exec(variables.cursor ?? "")?.[1] ?? 0);
    const rows = ids.slice(from, from + size);
    return instructions(rows.map((id) => entry(id, sort(id))), { top: `top${from}`, bottom: `at${from + rows.length}` });
  };

  fake.handle("bookmarks-list", (request) => {
    const v = variablesOf(request);
    return { unchecked: true, body: { data: { bookmark_timeline_v2: { timeline: { instructions: page(state.saved, v, Math.min(100, v.count), savedAt) } } } } };
  });
  fake.handle("bookmarks-search", (request) => {
    const v = variablesOf(request);
    const hits = state.saved.filter((id) => known(id) && result(id).details.full_text.toLowerCase().includes(String(v.rawQuery).toLowerCase()));
    return { unchecked: true, body: { data: { search_by_raw_query: { bookmarks_search_timeline: { timeline: { instructions: page(hits, v, 20, (id) => id) } } } } } };
  });
  fake.handle("bookmarks-folder", (request) => {
    if (state.pagesLeft-- <= 0) return { unchecked: true, status: 429, headers: { "x-rate-limit-reset": String(Math.floor(Date.now() / 1000) + 600) }, body: "Rate limit exceeded" };
    if (state.hollow > 0) {
      state.hollow--;
      return { unchecked: true, body: { data: {} } };
    }
    const v = variablesOf(request);
    const ids = state.folders.find((f) => f.id === v.bookmarkCollectionId)?.posts ?? [];
    const from = Number(/^at(\d+)$/.exec(v.cursor ?? "")?.[1] ?? 0);
    const body = page(ids, v, 20, () => "1");
    return { unchecked: true, body: { data: { bookmark_collection_timeline: { timeline: { instructions: from >= ids.length ? [{ __typename: "TimelineTerminateTimeline", direction: "Bottom" }] : body } } } } };
  });

  // Folders come 20 at a time.
  const slice = (cursor: string | null | undefined, item: (f: BookmarksState["folders"][number]) => unknown): unknown => {
    const from = Number(cursor ?? 0);
    const more = state.folders.length > from + 20;
    return { data: { viewer_v2: { user_results: { id: "u", result: { __typename: "User", id: "u", bookmark_collections_slice: { items: state.folders.slice(from, from + 20).map(item), slice_info: more ? { next_cursor: String(from + 20) } : {} } } } } } };
  };
  fake.handle("bookmarks-folders", (request) => ({ unchecked: true, body: slice(variablesOf(request).cursor, ({ id, name }) => ({ id, name })) }));
  let shown: { saved: string[]; folders: BookmarksState["folders"] } | undefined;
  fake.handle("bookmarks-membership", (request) => {
    const v = variablesOf(request);
    const stale = state.lag > 0 && shown ? shown.folders : undefined;
    if (state.lag > 0 && shown) state.lag--;
    return { unchecked: true, body: slice(v.cursor, ({ id, name, posts }) => ({ id, name, contains_requested_tweet: (stale?.find((f) => f.id === id)?.posts ?? posts).includes(v.tweetId) })) };
  });
  fake.handle("bookmarks-post", (request) => {
    const id = String(variablesOf(request).restId);
    return { unchecked: true, body: { data: { tweet_result_by_rest_id: known(id) ? { result: opened(result(id)) } : {} } } };
  });

  const write = (id: string, act: (v: any) => { note: string; body: unknown }): void =>
    fake.handle(id, (request) => {
      shown = structuredClone({ saved: state.saved, folders: state.folders });
      const { note, body } = act(variablesOf(request));
      state.writes.push(note);
      return { body: { data: body } };
    });
  const at = (id: string): BookmarksState["folders"][number] => state.folders.find((f) => f.id === id) as BookmarksState["folders"][number];
  write("bookmarks-add", ({ tweetId }) => (state.saved.unshift(tweetId), { note: `add ${tweetId}`, body: { tweet_bookmark_put: "Done" } }));
  write("bookmarks-remove", ({ tweetId }) => {
    // X takes the post out of the folders with the bookmark.
    state.saved = state.saved.filter((id) => id !== tweetId);
    for (const f of state.folders) f.posts = f.posts.filter((id) => id !== tweetId);
    return { note: `remove ${tweetId}`, body: { tweet_bookmark_delete: "Done" } };
  });
  // Putting a post into a folder does not bookmark it.
  write("bookmarks-put", ({ folderId, tweetId }) => (at(folderId).posts.unshift(tweetId), { note: `put ${tweetId} ${at(folderId).name}`, body: { done: "Done" } }));
  write("bookmarks-take", ({ folderId, tweetId }) => {
    at(folderId).posts = at(folderId).posts.filter((id) => id !== tweetId);
    return { note: `take ${tweetId} ${at(folderId).name}`, body: { done: "Done" } };
  });
  write("bookmarks-folder-create", ({ name }) => {
    const made = folder(500 + state.writes.length, name);
    state.folders.unshift(made);
    return { note: `create ${name}`, body: { bookmark_collection_create: { id: made.id, name } } };
  });
  write("bookmarks-folder-rename", ({ bookmarkCollectionId, name }) => {
    at(bookmarkCollectionId).name = name;
    return { note: `rename ${name}`, body: { bookmark_collection_update: { id: bookmarkCollectionId, name } } };
  });
  write("bookmarks-folder-delete", ({ bookmarkCollectionId }) => {
    const { name } = at(bookmarkCollectionId);
    state.folders = state.folders.filter((f) => f.id !== bookmarkCollectionId);
    return { note: `delete ${name}`, body: { bookmark_collection_delete: "Done" } };
  });
  return state;
}

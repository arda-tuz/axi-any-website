import type { Fake } from "axi-site-kit/testing";
import { DAY, deskOf, KEEL, MINT, NOTE, SAGE, type Json, type Substack } from "../../../test/e2e/substack.ts";

/** Three posts arrived: one new, one half read, one archived. */
export interface InboxState {
  world: Substack;
  archived: Set<number>;
  /** The order Recent: by time, and only what was not seen yet. */
  recent: number[];
}
export default function install(fake: Fake): InboxState {
  const { world, read, write } = deskOf(fake);
  const state: InboxState = { world, archived: new Set([KEEL]), recent: [SAGE, MINT] };
  const item = (id: number): Json => {
    const post = world.post(id);
    const pub = world.pub(post.publication_id);
    return { content_key: `post:${id}`, type: "post", post_id: id, publication_id: pub.id, publisher_name: pub.name, authors: post.publishedBylines.map((one: Json) => one.name), title: post.title, subtitle: post.subtitle, audience: post.audience, postType: post.type, content_date: post.post_date, inbox_date: post.post_date, updated_at: post.post_date, seen_at: id === SAGE ? null : DAY(19), archived_at: state.archived.has(id) ? DAY(19) : null, saved_at: null, is_saved: world.saved.has(`p-${id}`), max_read_progress: id === MINT ? 0.5 : 0, duration_metadata: { word_count: post.wordcount } };
  };
  const page = (ids: number[], cursor: unknown): Json => {
    const from = Number(cursor ?? 0);
    const some = ids.slice(from, from + 1);
    return { inboxItems: some.map(item), posts: some.map((id) => world.post(id)), publications: some.map((id) => world.pub(world.posts[id].publication_id)), more: from + 1 < ids.length, cursor: from + 1 < ids.length ? String(from + 1) : null };
  };
  read("inbox-top", ({ query }) => page(query.inboxType === "media" ? [SAGE] : [MINT, SAGE, KEEL].filter((id) => !state.archived.has(id)), query.cursor));
  read("inbox-posts", ({ query }) => page(query.inboxType === "archived" ? [...state.archived] : query.inboxType === "seen" ? [MINT] : query.inboxType === "inbox" ? state.recent.filter((id) => !state.archived.has(id)) : [], query.cursor));
  read("inbox-saved", ({ query }) => {
    const all = [...(["all", "notes"].includes(String(query.filter)) ? [world.noteItem(NOTE)] : []), ...(["all", "posts"].includes(String(query.filter)) ? [world.postItem(MINT)] : [])];
    return { items: all, nextCursor: null };
  });
  const key = (body: unknown): number => Number(String((body as Json).contentKey).replace("post:", ""));
  write("inbox-archive", ({ body }) => void state.archived.add(key(body)));
  write("inbox-unarchive", ({ body }) => void state.archived.delete(key(body)));
  return state;
}

import type { Fake } from "axi-site-kit/testing";
import { ANN, BO, DAY, deskOf, HERBS, idIn, kept, ME, MINT, REMARK, SAGE, tree, type Json, type Substack } from "../../../test/e2e/substack.ts";

/** The comments of the post about mint, who liked and restacked it, and what a reader does with a post. */
export default function install(fake: Fake): Substack {
  const { world, read, write } = deskOf(fake);
  const comments = (sort: unknown): Json[] => {
    const all = Object.values(world.notes).filter((one) => one.post_id === MINT);
    const under = (path: string): Json[] => all.filter((one) => one.ancestor_path === path).map((one) => ({ ...world.note(one.id), children: under([path, one.id].filter(Boolean).join(".")) }));
    const roots = under("");
    const taken = (id: number, date: string): Json => ({ id, body: null, deleted: true, status: "deleted", date, children: [], reaction_count: 0 });
    // Each of the three orders is another one: a test sees which of them it got.
    const threads = [...roots, taken(720, DAY(9)), taken(721, DAY(12))];
    // The orders the page asks for. Any other word is taken without a complaint and gives the best first.
    const byTime = (a: Json, b: Json): number => (a.date < b.date ? -1 : 1);
    if (sort === "most_recent_first") return threads.sort(byTime).reverse();
    if (sort === "oldest_first") return threads.sort(byTime);
    return threads;
  };
  fake.allowAnonymous(["post-comments"]);
  read("post-comments", ({ path, query }) => (path.includes(`/${MINT}/`) ? { comments: comments(query.sort), automod_hidden_comments: [world.note(REMARK)] } : { comments: [], automod_hidden_comments: [] }));
  // A text in the reader's own language has none.
  read("post-translation", ({ path }) => (path.includes(`/${SAGE}/`) ? {} : { translation: { en: { title: "Mint, translated", subtitle: "", body_html: "<p>Keep the pot wet.</p>" } } }));
  const person = (id: number): Json => ({ id, name: world.people[id].name, is_following: world.following.has(id), is_subscribed: id === ANN, status: { leaderboard: null }, writes: "", primary_publication: { ...world.short(world.people[id].publication), user_id: id } });
  read("post-likers", () => [person(ANN), person(BO)]);
  read("post-restackers", () => [person(BO)]);
  write("post-comment", ({ body }) => {
    const { bodyJson, parent_id } = body as Json;
    const id = world.next++;
    world.notes[id] = { id, user_id: ME, body_json: { ...tree(""), ...kept(bodyJson) }, date: DAY(21), ancestor_path: parent_id ? String(parent_id) : "", post_id: MINT, publication_id: HERBS };
    return world.note(id);
  });
  const key = (request: Json): string => `p-${idIn(request, 1)}`;
  write("post-like", (request) => void world.liked.add(key(request)));
  write("post-unlike", (request) => void world.liked.delete(key(request)));
  write("post-save", ({ body }) => void world.saved.add(`p-${(body as Json).post_id}`));
  write("post-unsave", ({ body }) => void world.saved.delete(`p-${(body as Json).post_id}`));
  write("post-restack", ({ body }) => void world.restacked.add(`p-${(body as Json).postId}`));
  write("post-unrestack", ({ body }) => void world.restacked.delete(`p-${(body as Json).postId}`));
  return world;
}

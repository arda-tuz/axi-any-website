import type { Fake } from "axi-site-kit/testing";
import { ANN, BO, CEM, DAY, deskOf, HERBS, idIn, KEEL, MINT, NOTE, REPLY, SAGE, type Json, type Substack } from "../../../test/e2e/substack.ts";

/** Profiles: the tabs of Bo and Ann, whom the account follows, mutes and blocks. */
export interface PeopleState {
  world: Substack;
  muted: Set<number>;
  blocked: Set<number>;
}
export default function install(fake: Fake): PeopleState {
  const { world, read, write } = deskOf(fake);
  const state: PeopleState = { world, muted: new Set(), blocked: new Set([CEM]) };
  read("people-feed", (request) => {
    const { types, cursor } = request.query;
    if (idIn(request) !== BO) return { items: [], nextCursor: null };
    if (types === "replies") return { items: [world.noteItem(REPLY, { parentComments: [world.note(NOTE)] })], nextCursor: null };
    if (types === "like") return { items: [world.postItem(MINT)], nextCursor: null };
    if (types === "note") return { items: [world.noteItem(NOTE)], nextCursor: null };
    // Their latest post stands on top, whatever its date.
    return cursor ? { items: [world.postItem(KEEL)], nextCursor: null } : { items: [{ ...world.postItem(MINT), context: { type: "latest_post", timestamp: DAY(10), users: [] } }, world.noteItem(NOTE)], nextCursor: "p2" };
  });
  read("people-posts", ({ query }) => {
    if (query.profile_user_id !== String(ANN)) return { posts: [], nextCursor: null };
    return query.next_cursor ? { posts: [world.post(MINT)], publications: [world.pub(HERBS)] } : { posts: [world.post(SAGE)], publications: [world.pub(HERBS)], nextCursor: "q2" };
  });
  read("people-podcasts", (request) => ({ podcasts: idIn(request) === HERBS ? [{ pubId: HERBS, sectionId: null, sectionSlug: null, publicationName: "Herb Letter", publicationSubdomain: "herbs", shareUrl: "https://herbs.substack.com/podcast", title: "Herbs Aloud", description: "Read to you", artUrl: "https://files.example/art.png", paidEpisodeArtUrl: null, byline: "Ann Herb" }] : [], nextCursor: null }));
  read("people-search", ({ query }) => ({ items: query.query === "wood" ? [world.noteItem(NOTE)] : [], nextCursor: null }));
  read("people-reads", ({ query }) => ({ items: query.cursor ? [] : [{ publication: { ...world.short(HERBS), hero_text: "<p>One herb</p>", author: world.by(ANN) }, subscription: { membership_state: "subscribed" } }], total: 1, next_cursor: null }));
  read("people-suggested", () => ({ suggestions: [{ user: world.by(BO), publication: { ...world.short(502), user_id: BO }, mutualsContext: { type: "following", users: [world.by(ANN)] } }, { user: world.by(CEM) }], nextCursor: null }));
  const row = (id: number): Json => ({ user: world.by(id) });
  read("people-blocks", () => ({ blocks: [...state.blocked].map(row), mutes: [...state.muted].map(row) }));
  write("people-follow", (request) => void world.following.add(idIn(request, 1)));
  write("people-unfollow", (request) => void world.following.delete(idIn(request, 1)));
  write("people-block", (request) => {
    const id = idIn(request);
    const block = (request.body as Json).type === "block";
    (block ? state.blocked : state.muted).add(id);
    // A block ends following.
    if (block) world.following.delete(id);
    return row(id);
  });
  write("people-unblock", (request) => {
    state.blocked.delete(idIn(request));
    state.muted.delete(idIn(request));
  });
  return state;
}

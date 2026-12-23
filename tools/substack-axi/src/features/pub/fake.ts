import type { Fake } from "axi-site-kit/testing";
import { ANN, BO, DAY, deskOf, HERBS, KEEL, ME, NOTE, SHIPS, type Json, type Substack } from "../../../test/e2e/substack.ts";

/** The account reads Herb Letter for free. A free subscription whose e-mails are off is shown nowhere, as on the real site. */
export interface PubState {
  world: Substack;
  subscriptions: Json[];
  /** How many the list of the recommendations says it holds. */
  counted: number;
}
export default function install(fake: Fake): PubState {
  const { world, read, write } = deskOf(fake);
  const subscription = (publication_id: number, more: Json = {}): Json => ({ id: 60 + publication_id, user_id: ME, publication_id, expiry: null, email_disabled: false, membership_state: "free_signup", type: null, created_at: DAY(5), visibility: "public", ...more });
  const state: PubState = { world, subscriptions: [subscription(HERBS)], counted: 2 };
  const of = (id: number): Json => state.subscriptions.find((one) => one.publication_id === id);
  read("pub-mine", () => {
    const shown = state.subscriptions.filter((one) => !one.email_disabled);
    return { subscriptions: shown, publications: shown.map((one) => world.short(one.publication_id)), publicationUsers: [] };
  });
  fake.allowAnonymous(["pub-archive", "pub-people"]);
  read("pub-archive", ({ query, path }) => {
    const gone = world.elsewhere(path);
    if (gone) return gone;
    const all = world.archive(world.here).filter((one) => !query.search || String(one.title).toLowerCase().includes(String(query.search)));
    if (query.sort === "top") all.sort((a, b) => b.reaction_count - a.reaction_count);
    const from = Number(query.cursor ?? 0);
    const to = from + Math.min(Number(query.limit), 1);
    return { posts: all.slice(from, to), nextCursor: to < all.length ? String(to) : null };
  });
  // Herb Letter recommends two, one of them what the account subscribes to: `/recommendations/from` leaves that one out, the list 0 has it.
  const advice = (description: string, id: number): Json => ({ description, recommendedPublication: world.pub(id) });
  const recommended = [advice("Good about hulls", SHIPS), advice("Our sister", HERBS)];
  read("pub-recommends", ({ path }) => (path.endsWith(`/${HERBS}`) ? recommended.filter((one) => !of(one.recommendedPublication.id)) : []));
  const kept = (id: number, name: string, slug: string | null, count: number): Json => ({ id, publication_id: HERBS, name, description: `${name} of Ann`, slug, created_at: slug ? DAY(3) : null, item_count: count });
  read("pub-lists", ({ path }) => ({ lists: path.endsWith(`/${HERBS}`) ? [kept(0, "Recommendations", null, state.counted), kept(63, "Boats", "boats", 1)] : [] }));
  // As the real site: the number of a list only, and at most 20 of what is in it.
  read("pub-one-list", ({ path, query }) =>
    Number(query.sample_recommendation_count) > 20
      ? { status: 400, body: { errors: [{ location: "query", param: "sample_recommendation_count", msg: "Invalid value" }] } }
      : path.endsWith("/63")
        ? { ...kept(63, "Boats", "boats", 1), sample_recommendations: [advice("Good about hulls", SHIPS)] }
        : path.includes(`/${HERBS}/`)
          ? { ...kept(0, "Recommendations", null, state.counted), sample_recommendations: recommended }
          : { ...kept(0, "Recommendations", null, 0), sample_recommendations: [] },
  );
  read("pub-list-feed", ({ query }) => (query.cursor ? { items: [world.noteItem(NOTE)], nextCursor: null } : { items: [world.postItem(KEEL)], nextCursor: "more" }));
  read("pub-people", ({ path }) => world.elsewhere(path) ?? (world.here === HERBS ? [world.by(ANN)] : [world.by(BO)]));
  write("pub-subscribe", ({ body }) => {
    state.subscriptions.push(subscription((body as Json).publication_id, { created_at: DAY(21) }));
    return { user: { id: ME, name: "Sample Reader" }, email: (body as Json).email };
  });
  write("pub-unsubscribe", ({ body }) => {
    const gone = of((body as Json).publication_id);
    state.subscriptions = state.subscriptions.filter((one) => one !== gone);
    return gone;
  });
  write("pub-visibility", ({ path, body }) => void Object.assign(state.subscriptions.find((one) => String(one.id) === path.split("/").at(-2)), { visibility: (body as Json).visibility }));
  write("pub-emails", ({ body }) => void Object.assign(of((body as Json).publication_id), { email_disabled: (body as Json).email_disabled }));
  return state;
}

import type { Fake } from "axi-site-kit/testing";
import { ANN, BO, DAY, deskOf, HERBS, MINT, NOTE, SAGE, SHIPS, type Json, type Substack } from "../../../test/e2e/substack.ts";

/** "herb" finds something under every tab, everything else nothing. */
export default function install(fake: Fake): Substack {
  const { world, read } = deskOf(fake);
  const hit = (query: Json): boolean => String(query.query).toLowerCase() === "herb";
  const empty = { status: { leaderboard: null } };
  read("search-top", ({ query }) => ({ items: !hit(query) ? [] : query.cursor ? [world.noteItem(NOTE)] : [world.postItem(MINT), { type: "user", user: { ...world.by(ANN), ...empty } }, { type: "publication", publication: world.pub(HERBS) }], nextCursor: hit(query) && !query.cursor ? "t2" : null }));
  read("search-recent", ({ query }) => ({ items: hit(query) ? [world.noteItem(NOTE), world.postItem(SAGE)] : [], nextCursor: null }));
  read("search-posts", ({ query }) => {
    if (!hit(query)) return { results: [], publications: [], more: false };
    if (query.filter === "subscribed" || query.dateRange || query.language) return { results: [world.post(SAGE)], publications: [world.pub(HERBS)], more: false };
    return { results: [world.post(query.page === "0" ? MINT : SAGE)], publications: [world.pub(HERBS)], more: query.page === "0" };
  });
  read("search-people", ({ query }) => ({ results: hit(query) ? [world.person(ANN), world.person(BO)] : [], more: false }));
  read("search-pubs", ({ query }) => ({ results: !hit(query) ? [] : [world.pub(query.page === "0" ? HERBS : SHIPS)], more: hit(query) && query.page === "0" }));
  read("search-podcasts", ({ query }) => ({
    results: hit(query)
      ? [
          { type: "podcast", podcast: { pubId: HERBS, publicationName: "Herb Letter", title: "Herbs aloud", description: "Read by Ann", byline: "Ann Herb" }, publication: world.pub(HERBS), latest_episodes: [world.post(SAGE)] },
          { type: "episode", podcast: {}, post: world.post(SAGE), publication: world.pub(HERBS), latest_episodes: [] },
        ]
      : [],
    nextCursor: null,
  }));
  read("search-trending", () => ({ suggestedSearches: [{ query: "winter herbs", title: "Winter herbs", description: "short", long_description: "What still grows in December", category: "food", id: "1", firstTrendingAt: DAY(20) }] }));
  return world;
}

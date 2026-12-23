import type { Fake } from "axi-site-kit/testing";
import { ANN, deskOf, HERBS, SAGE, SHIPS, type Substack } from "../../../test/e2e/substack.ts";

/** One topic beside "For you"; its leaderboard has two pages. */
export default function install(fake: Fake): Substack {
  const { world, read } = deskOf(fake);
  read("explore-topics", () => [{ id: 14, name: "Food & Drink", slug: "food", active: true, rank: 1 }, { id: 15, name: "Travel", slug: "travel", active: true, rank: 2 }]);
  read("explore-leaders", ({ path, query }) => {
    if (path.includes("/15/")) return { items: [], more: false };
    const id = query.page === "0" ? HERBS : SHIPS;
    return { items: [{ publication: world.pub(id), ...(id === HERBS ? { user: world.by(ANN) } : { user: {} }) }], more: query.page === "0" };
  });
  read("explore-recommended", () => ({ items: [{ user: world.by(ANN), publication: world.pub(HERBS) }] }));
  read("explore-listen", () => ({ items: [{ type: "posts", title: "New episodes", posts: [{ post: world.post(SAGE), publication: world.pub(HERBS) }] }, { type: "shows", title: "Shows", shows: [{ type: "show", publication: world.pub(SHIPS), podcast: { pubId: SHIPS, publicationName: "Ship News", title: "Ship Talk", description: "Voices from below", byline: "Bo Sails" } }] }], nextCursor: null }));
  return world;
}

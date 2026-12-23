import type { Fake } from "axi-site-kit/testing";
import { ANN, connection, deskOf, NEWS, type Json, type Threads } from "../../../test/e2e/threads.ts";

export interface ExploreState {
  world: Threads;
  /** Empty in most countries. */
  trends: Json[];
}
export default function install(fake: Fake): ExploreState {
  const { world, read } = deskOf(fake);
  const state: ExploreState = { world, trends: [] };
  read("explore-trends", () => ({ trends: { header: "Trending now", edges: state.trends.map((node) => ({ node })) } }));
  read("explore-people", ({ after }) => ({ recommendedUsers: connection([ANN, NEWS].map((id) => world.person(id)), { after, size: 1 }) }));
  return state;
}

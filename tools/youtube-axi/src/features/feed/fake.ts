import type { Fake } from "axi-site-kit/testing";
import { deskOf, type YouTube } from "../../../test/e2e/youtube.ts";

/** The home page forgets what it was told not to show, until that is taken back. */
export default function install(fake: Fake): YouTube {
  const { world, write } = deskOf(fake);
  write("feedback", ({ feedbackTokens }) => world.feedback(feedbackTokens));
  return world;
}

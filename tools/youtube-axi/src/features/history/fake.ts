import type { Fake } from "axi-site-kit/testing";
import { deskOf, type YouTube } from "../../../test/e2e/youtube.ts";

/** The history loses a video, is no longer kept, or is kept again. */
export default function install(fake: Fake): YouTube {
  const { world, write } = deskOf(fake);
  write("history-change", ({ feedbackTokens }) => world.feedback(feedbackTokens));
  return world;
}

import type { Fake } from "axi-site-kit/testing";
import { deskOf, type Json, type YouTube } from "../../../test/e2e/youtube.ts";

/** Likes. YouTube names the new state, but after a dislike only what was done. */
export default function install(fake: Fake): YouTube {
  const { world, write } = deskOf(fake);
  const state = (likeStatus: string): Json => ({ frameworkUpdates: { entityBatchUpdate: { mutations: [{ entityKey: "like", payload: { likeStatusEntity: { key: "like", likeStatus } } }] } } });
  write("like", ({ target }) => ((world.likes[target.videoId] = "LIKE"), state("LIKE")));
  write("dislike", ({ target }) => ((world.likes[target.videoId] = "DISLIKE"), { actions: [{ runAttestationCommand: { ids: [{ encryptedVideoId: target.videoId }], engagementType: "ENGAGEMENT_TYPE_VIDEO_DISLIKE" } }] }));
  write("unlike", ({ target }) => (delete world.likes[target.videoId], state("INDIFFERENT")));
  return world;
}

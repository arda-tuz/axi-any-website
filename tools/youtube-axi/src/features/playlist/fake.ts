import type { Fake } from "axi-site-kit/testing";
import { accepted, deskOf, ME, refuses, type Json, type YouTube } from "../../../test/e2e/youtube.ts";

/** Playlists as YouTube changes them: each entry has a number of its own, and an edit is a list of acts. */
export default function install(fake: Fake): YouTube {
  const { world, write } = deskOf(fake);
  /** What a copy of YouTube's data that has not heard of the next change goes on to show. */
  const past = (): void => void (world.before = structuredClone(world.playlists));
  const wrong = refuses(400, "INVALID_ARGUMENT", "Sorry, something went wrong.");
  fake.handle("playlist-create", ({ body }) => {
    const { title, privacyStatus, videoIds } = body as Json;
    if (/[<>]/.test(title) || videoIds.some((id: string) => !world.videos[id])) return wrong;
    past();
    world.writes.push({ of: "playlist-create", sent: body as Json });
    const id = `PLmade${String(++world.next).padStart(10, "0")}`;
    world.playlists[id] = { title, by: ME, privacy: privacyStatus, videos: videoIds, description: "", order: 0 };
    return { body: accepted(world, { playlistId: id }) };
  });
  fake.handle("playlist-edit", ({ body }) => {
    const { playlistId, actions } = body as Json;
    const one = world.playlists[playlistId];
    if (!one || one.by !== ME) return refuses(403, "PERMISSION_DENIED", "The caller does not have permission");
    // All of it or nothing, and no word on which part was wrong.
    if (actions.some((act: Json) => (act.addedVideoId && !world.videos[act.addedVideoId]) || /[<>]/.test(`${act.playlistName ?? ""}${act.playlistDescription ?? ""}`) || (act.action === "ACTION_REMOVE_VIDEO" && !one.entries?.includes(act.setVideoId)))) return wrong;
    world.writes.push({ of: "playlist-edit", sent: body as Json });
    const added: Json[] = [];
    one.entries ??= one.videos.map(() => world.entry());
    past();
    const out = (at: number): void => void (at >= 0 && (one.videos.splice(at, 1), one.entries.splice(at, 1)));
    const acts: Record<string, (act: Json) => void> = {
      ACTION_ADD_VIDEO: ({ addedVideoId }) => {
        // Watch later holds a video once, and says nothing when it is there.
        if (playlistId === "WL" && one.videos.includes(addedVideoId)) return;
        const setVideoId = world.entry();
        one.videos.push(addedVideoId);
        one.entries.push(setVideoId);
        added.push({ playlistEditVideoAddedResultData: { videoId: addedVideoId, setVideoId } });
      },
      ACTION_REMOVE_VIDEO: ({ setVideoId }) => out(one.entries.indexOf(setVideoId)),
      ACTION_REMOVE_VIDEO_BY_VIDEO_ID: ({ removedVideoId }) => { while (one.videos.includes(removedVideoId)) out(one.videos.indexOf(removedVideoId)); },
      ACTION_MOVE_VIDEO_AFTER: ({ setVideoId, movedSetVideoIdPredecessor }) => {
        const at = one.entries.indexOf(setVideoId);
        const [video] = one.videos.splice(at, 1);
        one.entries.splice(at, 1);
        const to = movedSetVideoIdPredecessor ? one.entries.indexOf(movedSetVideoIdPredecessor) + 1 : 0;
        one.videos.splice(to, 0, video);
        one.entries.splice(to, 0, setVideoId);
      },
      ACTION_SET_PLAYLIST_NAME: ({ playlistName }) => void (one.title = playlistName),
      ACTION_SET_PLAYLIST_DESCRIPTION: ({ playlistDescription }) => void (one.description = playlistDescription),
      ACTION_SET_PLAYLIST_PRIVACY: ({ playlistPrivacy }) => void (one.privacy = playlistPrivacy),
      ACTION_SET_PLAYLIST_VIDEO_ORDER: ({ playlistVideoOrder }) => void (one.order = playlistVideoOrder),
    };
    for (const act of actions) acts[act.action]?.(act);
    return { body: accepted(world, { status: actions.every((act: Json) => act.action in acts) ? "STATUS_SUCCEEDED" : "STATUS_FAILED", ...(added.length ? { playlistEditResults: added } : {}) }) };
  });
  write("playlist-delete", ({ playlistId }) => {
    past();
    delete world.playlists[playlistId];
    return { command: { commandExecutorCommand: { commands: [{ removeFromGuideSectionAction: { guideEntryId: playlistId } }] } } };
  });
  write("playlist-save", ({ target }) => (world.saved.add(target.playlistId), { actions: [{ addToGuideSectionAction: { items: [] } }] }));
  write("playlist-unsave", ({ target }) => (world.saved.delete(target.playlistId), { actions: [{ removeFromGuideSectionAction: { guideEntryId: target.playlistId } }] }));
  return world;
}

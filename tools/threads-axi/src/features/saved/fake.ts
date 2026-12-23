import type { Fake } from "axi-site-kit/testing";
import { codeOf } from "../../format.ts";
import { connection, deskOf, KEPT, threadOf, type Json, type Threads } from "../../../test/e2e/threads.ts";

export interface SavedState {
  world: Threads;
  folders: Record<string, Json>;
}
/** The saved posts and their folders. Two folders have one name. */
export default function install(fake: Fake): SavedState {
  const { world, read, write } = deskOf(fake);
  const folders: Record<string, Json> = {
    "2100000000000001": { name: "Harbors", color: "BLUE", icon: "BOOK", posts: [KEPT] },
    "2100000000000002": { name: "To cook", color: "GREEN", icon: "FOOD", posts: [] },
    "2100000000000003": { name: "to cook", color: "GRAY", icon: "NONE", posts: [] },
  };
  // A saved thread is known by the number of its post.
  const list = (codes: string[], after: string | null): Json => connection(codes.map((code) => ({ ...threadOf(world.post(code)), id: world.post(code).pk })), { after, size: 1 });
  read("saved-all", ({ after }) => ({ xdt_text_app_viewer: { user: null, saved_media: list(world.codes((post) => post.saved), after) } }));
  read("saved-folders", () => ({ xth_save_folders: Object.entries(folders).map(([id, { posts, ...one }]) => ({ id, ...one, media_count: posts.length })) }));
  read("saved-folder", ({ folder_id, after }) => ({ xdt_text_app_viewer: null, folder: { id: folder_id, media: list(folders[folder_id].posts, after) } }));
  write("saved-add", ({ media_id }) => {
    world.posts[codeOf(media_id)].saved = true;
    return { data: { media: { id: media_id, has_viewer_saved: true } } };
  });
  write("saved-remove", ({ media_id }) => {
    const code = codeOf(media_id);
    world.posts[code].saved = false;
    for (const one of Object.values(folders)) one.posts = one.posts.filter((other: string) => other !== code);
    return { data: { media: { id: media_id, has_viewer_saved: null } } };
  });
  write("saved-file", ({ folder_id, media_id }) => void folders[folder_id].posts.push(codeOf(media_id)));
  write("saved-unfile", ({ folder_id, media_id }) => void (folders[folder_id].posts = folders[folder_id].posts.filter((one: string) => one !== codeOf(media_id))));
  write("saved-create", ({ name, color, icon, media_id }) => void (folders[world.number()] = { name, color, icon, posts: [codeOf(media_id)] }));
  write("saved-update", ({ folder_id, name, color, icon }) => void Object.assign(folders[folder_id], { name, color, icon }));
  write("saved-delete", ({ folder_id }) => void delete folders[folder_id]);
  return { world, folders };
}

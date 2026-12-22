import { dict, dicts, str, usage } from "axi-site-kit";
import { decode, when } from "../../format.ts";
import { variables } from "../../graphql.ts";
import { pick } from "../../names.ts";
import { findPost, type Found } from "../../one-post.ts";
import { api } from "./api.ts";

/** The folders: reading them, telling which hold a post, and choosing one by the name a person would say. */
export interface Folder {
  id: string;
  name: string;
  /** Only when a post was asked about. */
  holds?: boolean;
}

export const LIST = "x-axi bookmarks folders";

/** Every folder, in the order of the page; X sends 20 at a time. With a post id: also whether each holds that post. */
export async function readFolders(postId?: string): Promise<Folder[]> {
  const out: Folder[] = [];
  for (let cursor: string | null = null; ; ) {
    const answer = postId
      ? await api.call("bookmarks-membership", { body: variables("bookmarksAddToFolderQuery", { tweetId: postId, ...(cursor ? { cursor } : {}) }) })
      : await api.call("bookmarks-folders", { body: variables("bookmarkFolderPagesQuery", { cursor }) });
    const slice = dict(dict(dict(dict(dict(answer).viewer_v2).user_results).result).bookmark_collections_slice);
    for (const item of dicts(slice.items)) out.push({ id: str(item.id), name: decode(str(item.name)), ...(postId ? { holds: item.contains_requested_tweet === true } : {}) });
    const next = str(dict(slice.slice_info).next_cursor);
    if (!next || next === cursor) return out;
    cursor = next;
  }
}

/** `🌿 GARDENİNG` and `gardening` are the same to a person: letters and digits only, no case, no accents. */
const plain = (name: string): string => name.normalize("NFKD").replace(/ı/g, "i").replace(/[^\p{L}\p{N}]/gu, "").toLowerCase();

/** One folder by its id or name. The exact name wins; else the one folder whose letters are the same, unless `exact` asks for the name as it is. */
export function pickFolder(folders: Folder[], given: string, { exact: strict = false } = {}): Folder {
  const wanted = given.trim();
  const exact = folders.filter((folder) => folder.name === wanted || folder.id === wanted);
  if (exact.length === 1) return exact[0] as Folder;
  const alike = exact.length || !plain(wanted) ? [] : folders.filter((folder) => plain(folder.name) === plain(wanted));
  if (strict && alike.length) usage(`no folder is named exactly '${wanted}'; there is ${alike.map((folder) => `${folder.name} (id ${folder.id})`).join(", ")}`, ["A folder cannot be brought back: give its name exactly as it is, or its id"]);
  return alike.length === 1 ? (alike[0] as Folder) : pick(folders, wanted, "folder", LIST);
}

/** X's ids hold the time they were given out. */
export const createdAt = (id: string): string => (/^\d{15,}$/.test(id) ? when(Number((BigInt(id) >> 22n) + 1288834974657n)) : "-");

export const names = (folders: Folder[]): string => folders.map((folder) => folder.name).join(", ") || "-";

/** The post as X shows it now. */
export const lookUp = (postId: string): Promise<Found> => findPost((input) => api.call("bookmarks-post", input), postId);

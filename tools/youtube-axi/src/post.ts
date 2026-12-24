import { dict, fail, str, type Dict } from "axi-site-kit";
import { ask, browse } from "./api.ts";
import { notThere } from "./refs.ts";
import { site } from "./site.ts";

export const postPage = (id: string): string => `${site.origin}/post/${id}`;
/** The page of one post. Its address leads to a screen of its own, with the post and the way to its comments. */
export async function postScreen(id: string): Promise<Dict> {
  const none = (): never => fail("NOT_FOUND", `YouTube knows no post ${id}`, [`The posts of a channel: \`${site.bin} channel posts <channel>\``]);
  const { endpoint } = await ask("resolve", { url: postPage(id) }).catch(notThere(none));
  const { browseId, params } = dict(dict(endpoint).browseEndpoint);
  return str(browseId) ? browse({ browseId, params }).catch(notThere(none)) : none();
}

import { dict, fail, num, str, usage, type Dict, type PositionalSpec } from "axi-site-kit";
import { BIN, HOME, nodes } from "./format.ts";
import { ask as askShared } from "./api.ts";
import { ask } from "./features/communities/api.ts";

/** A community by the word that names it. It is a topic with members; its posts are the search for that topic. */
export const COMMUNITY: PositionalSpec = { name: "community", desc: "A community: its short name from the lists (`aithreads`), or its title", required: true, variadic: true };
export const communityPage = (one: Dict): string => `${HOME}/search?q=${encodeURIComponent(str(one.display_name) || str(one.name))}&serp_type=tags&tag_id=${str(one.id)}`;
export const row = (one: Dict, joined: Set<string>): Record<string, unknown> => ({ id: str(one.name) || str(one.display_name), title: str(one.tag_cluster_name) || "-", members: num(one.users_with_tag_count) || "-", ...(one.posts_with_tag_count === undefined ? {} : { new_posts: num(one.posts_with_tag_count) }), you: joined.has(str(one.id)) ? "member" : "-" });

export const ownIn = (answer: Dict): Dict[] => nodes(dict(dict(answer.viewer).user).profile_tags);
/** Those that match some words, best first; topics without members are left out. */
export const found = (answer: Dict): Dict[] => nodes(answer.xdt_text_app_tags_search).filter((one) => one.is_community).map((one) => ({ ...dict(one.tag_info), id: dict(one.entity).id, name: dict(one.entity).display_text }));

export async function loadCommunity(given: string[]): Promise<{ one: Dict; own: Dict[] }> {
  const text = given.join(" ").trim().replace(/^#/, "");
  if (!text) usage("the community is missing", [`\`${BIN} communities find "<words>"\` finds one`]);
  const direct = await askShared("communities-one", { tagName: text.toLowerCase().replace(/\s+/g, "") });
  let one = dict(direct.community);
  if (!one.id || !one.is_community) {
    const all = found(await ask("communities-find", { query: text }));
    const same = all.filter((other) => [str(other.name), str(other.tag_cluster_name)].some((name) => name.toLowerCase() === text.toLowerCase()));
    if (same.length !== 1) fail("NOT_FOUND", `no community is called "${text}"`, [all.length ? `Close: ${all.slice(0, 5).map((other) => `${str(other.name)} (${str(other.tag_cluster_name)})`).join(", ")}` : `\`${BIN} communities find "<words>"\` finds one`]);
    one = same[0] as Dict;
  }
  return { one, own: ownIn(direct) };
}

/** Two writings of one topic: `Claude Threads` and `claudethreads`. */
export const squeezed = (topic: string): string => topic.toLowerCase().replace(/[#\s]+/g, "");
/**
 * The word that names exactly this topic in a request. Threads shows `claudethreads` as `Claude Threads`, and takes the shown
 * words for another topic. Undefined: neither writing leads back to it.
 */
export async function topicWord({ shown, id }: { shown: string; id: string }): Promise<string | undefined> {
  const words = [...new Set([squeezed(shown), shown])];
  const ids = await Promise.all(words.map(async (tagName) => str(dict((await askShared("communities-one", { tagName })).community).id)));
  return words.find((_, i) => ids[i] === id);
}

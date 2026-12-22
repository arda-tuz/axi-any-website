import { cachePath, dict, dicts, readJson, str, writeJsonAtomic, type Action, type Dict } from "axi-site-kit";
import { authorOf, handle, repostedIn, shell } from "./format.ts";
import { site } from "./site.ts";
import type { Tab } from "./tabs.ts";

/**
 * What X's page shows around a view: its address, the tabs beside it, what a click on a row does, and what can be done
 * with the item that is open. Every group takes the words from here, so that the same place has one name everywhere.
 * Nothing here asks X: a view is never slower for saying where it is.
 */
const BIN = "x-axi";
export const X = "https://x.com";

/** What opens a row. */
export const OPEN_POST = `${BIN} post <id>`;
export const OPEN_PERSON = `${BIN} people <user>`;

/** The tabs beside a view, this one marked. A tab is its name in the page and the command that opens it. */
export const tabRow = (here: string, tabs: Array<[name: string, command: string]>): string => tabs.map(([name, command]) => (name === here ? `${name} (this one)` : `${name} \`${command}\``)).join(", ");

export const profileUrl = (name: string, tab = ""): string => `${X}/${name}${tab && `/${tab}`}`;
/** The tabs of a profile. Highlights and Articles stand there for some accounts only; the profile says which it has. */
export const profileTabs = (name: string, here: string): string =>
  tabRow(here, [
    ["Profile", `${BIN} people @${name}`],
    ["Posts", `${BIN} people posts @${name}`],
    ["Replies", `${BIN} people replies @${name}`],
    ["Reposts", `${BIN} people reposts @${name}`],
    ["Photos", `${BIN} people media @${name}`],
    ["Videos", `${BIN} people media @${name} --videos`],
    ["Articles", `${BIN} people articles @${name}`],
    ["Highlights", `${BIN} people highlights @${name}`],
  ]);
export const networkTabs = (name: string, here: string): string =>
  tabRow(here, [
    ["Followers", `${BIN} people followers @${name}`],
    ["Verified followers", `${BIN} people followers @${name} --verified`],
    ["Followers you know", `${BIN} people followers @${name} --known`],
    ["Following", `${BIN} people following @${name}`],
    ["Affiliates", `${BIN} people affiliates @${name}`],
  ]);

export const postPage = (id: string, tab = ""): string => `${X}/i/status/${id}${tab && `/${tab}`}`;
/** What stands around one post: the post itself, and the lists that belong to it. */
export const postTabs = (id: string, here: string): string =>
  tabRow(here, [
    ["Post", `${BIN} post ${id}`],
    ["Comments", `${BIN} comments ${id}`],
    ["Quotes", `${BIN} post quotes ${id}`],
    ["Reposts", `${BIN} post reposters ${id}`],
  ]);

const HOME_TABS = "home-tabs.json";
/** The pinned tabs as X said them last. Kept, so that reading Home never waits for a second answer. */
export const keepHomeTabs = (tabs: Array<{ name: string; id: string; kind?: Tab["kind"] }>): void => writeJsonAtomic(cachePath(site, HOME_TABS), tabs.map(({ name, id, kind }) => ({ name, id, kind })), 0o600);
export function homeTabs(here: string): string {
  const kept = readJson<Array<{ name: string; id: string; kind?: Tab["kind"] }>>(cachePath(site, HOME_TABS));
  const command = ({ name, id, kind }: { name: string; id: string; kind?: Tab["kind"] }): string => (kind === "list" ? `${BIN} lists read ${id}` : kind === "community" ? `${BIN} communities read ${id}` : `${BIN} feed --tab ${shell(name)}`);
  const known = kept ?? [{ name: "For you", id: "for-you" }, { name: "Following", id: "following" }];
  return `${tabRow(here, known.map((tab) => [tab.name, command(tab)]))}${kept ? "" : `, and the pinned ones: \`${BIN} feed tabs\``}`;
}

/** What can be done with a post in its present state, in the order of the buttons below it. */
export function postMoves(given: Dict, { own }: { own?: boolean } = {}): Action[] {
  const post = repostedIn(given) ?? given;
  const id = str(post.rest_id);
  const mine = dict(post.perspective);
  const by = handle(authorOf(post));
  const media = dicts(post.media_entities2).length > 0;
  return [
    ...(media ? [{ action: "look at its pictures and videos", command: `${BIN} post look ${id}` }] : []),
    { action: "comment", command: `${BIN} write comment ${id} --text '<text>'` },
    mine.retweeted === true ? { action: "take the repost back", command: `${BIN} react unrepost ${id}` } : { action: "repost", command: `${BIN} react repost ${id}` },
    { action: "quote", command: `${BIN} write quote ${id} --text '<text>'` },
    mine.favorited === true ? { action: "take the like back", command: `${BIN} react unlike ${id}` } : { action: "like", command: `${BIN} react like ${id}` },
    ...(mine.bookmarked === true
      ? [{ action: "put the bookmark into a folder", command: `${BIN} bookmarks add ${id} --folder '<folder>'` }, { action: "remove the bookmark", command: `${BIN} bookmarks remove ${id}` }]
      : [{ action: "bookmark, with --folder into a folder", command: `${BIN} bookmarks add ${id}` }]),
    ...(by.startsWith("@") ? [{ action: `open the profile of ${by}`, command: `${BIN} people ${by}` }] : []),
    ...(own ? [{ action: "delete", command: `${BIN} write delete ${id}` }] : by.startsWith("@") ? [{ action: `follow ${by}`, command: `${BIN} people follow ${by}` }] : []),
  ];
}

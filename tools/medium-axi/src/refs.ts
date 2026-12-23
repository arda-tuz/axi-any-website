import { usage } from "axi-site-kit";
import { api } from "./api.ts";
import { readFeed } from "./rss.ts";

/** From what a caller names (a link, `@name`, a short id) to the address of the page and of the feed. */
const ORIGIN = "https://medium.com";

export interface Feed {
  operation: "feed" | "feed-own";
  input: { path?: Record<string, string>; space?: string };
}
export interface StoryRef {
  id: string;
  /** The page. `/p/<id>` leads to the right address: on `medium.com`, or on the publication's own domain when the reference says which. */
  page: string;
  /** Where the story may stand as a feed, when the reference says whose it is. */
  feed?: Feed;
}

const address = (text: string): URL | undefined => {
  try {
    return new URL(/^https?:\/\//.test(text) ? text : `https://${text}`);
  } catch {
    return undefined;
  }
};
const feedOf = (owner: string): Feed => (owner.includes(".") && !owner.startsWith("@") ? { operation: "feed-own", input: { space: owner } } : { operation: "feed", input: { path: { name: owner } } });

/** `<owner>/<id>` as the lists print it, a link of the story, or its id alone. */
export function storyRef(text: string): StoryRef {
  const id = /(?:^|[-/])([0-9a-f]{8,12})\/?(?:[?#].*)?$/.exec(text)?.[1];
  if (!id) usage(`'${text}' names no story: its id is the 8 to 12 letters and digits at the end of its link`, ["Give the link of the story, or `<owner>/<id>` as the lists print it"]);
  // Opened on its own domain at once: a way there from medium.com ends the batch, because the site changes during it.
  const page = `${ORIGIN}/p/${id}`;
  const at = (owner: string): string => (feedOf(owner).operation === "feed-own" ? `https://${owner}/p/${id}` : page);
  if (text === id) return { id, page };
  const short = /^([^/\s]+)\/[0-9a-f]{8,12}$/.exec(text)?.[1];
  if (short && short !== "medium.com") return { id, page: at(short), feed: feedOf(short) };
  const url = address(text);
  if (!url) return { id, page };
  const first = url.pathname.split("/")[1] ?? "";
  if (url.hostname !== "medium.com") return { id, page: at(url.hostname), feed: feedOf(url.hostname) };
  return first === "p" || url.pathname.split("/").length < 3 ? { id, page } : { id, page, feed: feedOf(first) };
}

/** `@name`, or the link of the person. */
export function personRef(text: string): string {
  const name = /(?:^|medium\.com\/)@([\w.-]+)/.exec(text)?.[1] ?? /^([\w-]+)\.medium\.com/.exec(address(text)?.hostname ?? "")?.[1];
  if (!name) usage(`'${text}' names no writer`, ["Give `@name`, as it stands in the address of the profile", 'Search one: `medium-axi search "<name>" --in people`']);
  return `@${name}`;
}
export const personPage = (name: string, tab = ""): string => `${ORIGIN}/${name}${tab ? `/${tab}` : ""}`;

/** A publication: its short name in the address, or its own domain. */
export function pubRef(text: string): { name: string; page: string; feed: Feed } {
  const url = /[./]/.test(text) ? address(text) : undefined;
  const name = !url ? text : url.hostname === "medium.com" ? (url.pathname.split("/")[1] ?? "") : url.hostname;
  if (!name || /[\s@]/.test(name)) usage(`'${text}' names no publication`, ["Give the name in its address (`medium.com/<name>`) or its own domain", 'Search one: `medium-axi search "<name>" --in publications`']);
  return { name, page: name.includes(".") ? `https://${name}` : `${ORIGIN}/${name}`, feed: feedOf(name) };
}

/**
 * The same with its address as Medium has it now: a name that stands for a domain of its own leads there, and there only are its pages
 * (`medium.com/<name>/about` is a 404 then). The feed says which, and that there is no such publication.
 */
export async function pubAt(text: string): Promise<ReturnType<typeof pubRef>> {
  const pub = pubRef(text);
  if (pub.feed.operation === "feed-own") return pub;
  const { link } = readFeed(String(await api.call("feed", pub.feed.input)));
  const own = address(link)?.hostname;
  return own && own !== "medium.com" ? { ...pub, page: `https://${own}` } : pub;
}

/** A topic as its address spells it: `Machine Learning` is `machine-learning`. */
export const topicRef = (text: string): string => {
  const slug = (/\/tag\/([^/?#]+)/.exec(text)?.[1] ?? text).trim().toLowerCase().replace(/^#/, "").replace(/[\s_]+/g, "-");
  if (!slug || slug.includes("/")) usage(`'${text}' names no topic`, ["Give its name: `medium-axi topic posts machine-learning`"]);
  return slug;
};
/** The owner's list by its link. */
export function listRef(text: string): string {
  if (/^reading[ -]list$/i.test(text.trim())) return `${ORIGIN}/me/list/queue`;
  const url = address(text);
  if (!url || url.hostname !== "medium.com" || !/\/list\//.test(url.pathname)) usage(`'${text}' is not the link of a list`, ["Run `medium-axi library lists` for the owner's lists with their links"]);
  return `${ORIGIN}${url.pathname}`;
}

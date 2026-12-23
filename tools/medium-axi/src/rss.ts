import { decodeEntities, htmlText, type Output } from "axi-site-kit";

/** Medium's feeds as stories. */
export interface Story {
  id: string;
  title: string;
  link: string;
  author: string;
  topics: string[];
  published: string;
  updated: string;
  html: string;
  /** The feed holds the start only: a member story, or a feed that never gives the whole text. */
  partial: boolean;
}

const inner = (xml: string, tag: string): string => {
  const text = new RegExp(`<${tag}(?:\\s[^>]*)?>([\\s\\S]*?)</${tag}>`).exec(xml)?.[1]?.trim() ?? "";
  const cdata = /^<!\[CDATA\[([\s\S]*)\]\]>$/.exec(text)?.[1];
  return cdata ?? decodeEntities(text);
};
const when = (text: string): string => {
  const date = new Date(text);
  return Number.isNaN(date.getTime()) ? text : date.toISOString().slice(0, 16).replace("T", " ");
};

export function readFeed(xml: string): { title: string; link: string; stories: Story[] } {
  const stories = [...xml.matchAll(/<item>([\s\S]*?)<\/item>/g)].map(([, item = ""]): Story => {
    const full = inner(item, "content:encoded");
    const html = full || inner(item, "description");
    return {
      id: /([0-9a-f]{8,12})$/.exec(inner(item, "guid"))?.[1] ?? "",
      title: decodeEntities(inner(item, "title")),
      link: inner(item, "link").split("?")[0] as string,
      author: inner(item, "dc:creator"),
      topics: [...item.matchAll(/<category>([\s\S]*?)<\/category>/g)].map(([whole]) => inner(whole, "category")),
      published: when(inner(item, "pubDate")),
      updated: when(inner(item, "atom:updated")),
      html,
      partial: !full || /class="medium-feed-(?:item|link|snippet)"/.test(html),
    };
  });
  const top = xml.split("<item>")[0] as string;
  return { title: inner(top, "title").replace(/ (?:on|-) Medium$/, ""), link: inner(top, "link").split("?")[0] as string, stories };
}

/** The text without the feed's own pixel and its line of advertising for the page. */
export const storyText = (story: Story): string =>
  htmlText(
    story.html
      .replace(/<img[^>]+(?:stat\?event|\/_\/stat)[^>]*>/g, "")
      .replace(/<p class="medium-feed-link">[\s\S]*?<\/p>/g, "")
      .replace(/<hr>\s*<p><a href="[^"]*">[^<]*<\/a> was originally published in[\s\S]*$/, ""),
    { origin: "https://medium.com" },
  ).trim();

/** Whose feed a link belongs to: the part of a short id. */
const owner = (link: string): string => {
  const url = new URL(link);
  return url.hostname === "medium.com" ? (url.pathname.split("/")[1] ?? "") : url.hostname;
};
export const storyRow = (story: Story): Output => ({
  id: `${owner(story.link)}/${story.id}`,
  title: story.title,
  author: story.author,
  published: story.published,
  text: story.partial ? "start only" : `${storyText(story).split(/\s+/).length} words`,
  topics: story.topics.join(", "),
});

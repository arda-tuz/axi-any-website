import { flagInt, flagString, type Command, type Dict, type FlagSpec, type Parsed, walkPages } from "axi-site-kit";
import { ask as askShared } from "../../api.ts";
import { personTabs } from "../../around.ts";
import { BIN, idOf, nextOf, nodes, some, threadPosts } from "../../format.ts";
import { repeat } from "../../listing.ts";
import { definePosts } from "../../posts.ts";
import { ofPerson, PERSON } from "../../refs.ts";
import { site } from "../../site.ts";
import { save } from "../post/commands.ts";
import { ask } from "./api.ts";
import { pageOf } from "./profile.ts";

/** The tabs of a profile. All of them are the same list with another operation. */
interface Tab {
  ask: (variables: Dict) => Promise<Dict>;
  tab: "Threads" | "Replies" | "Media" | "Reposts";
  page: string;
  what: string;
}
const TABS = {
  posts: { ask: (variables) => askShared("people-posts", variables), tab: "Threads", page: "", what: "threads" },
  replies: { ask: (variables) => askShared("people-replies", variables), tab: "Replies", page: "/replies", what: "replies, each with the post it answers," },
  media: { ask: (variables) => ask("people-media", variables), tab: "Media", page: "/media", what: "posts with pictures and videos" },
  reposts: { ask: (variables) => ask("people-reposts", variables), tab: "Reposts", page: "/reposts", what: "reposts" },
} satisfies Record<string, Tab>;

/** One part of a tab. The first one goes out with the number that was found before for this name. */
const part = async (given: string, tab: Tab, cursor: string | null, first: number): Promise<{ id: string; name: string; answer: Dict }> =>
  ofPerson(given, (userID) => tab.ask({ after: cursor, allow_page_info_for_lox_user: false, before: null, first, last: null, userID }));

const tabList = (key: keyof typeof TABS, summary: string): Command => {
  const tab: Tab = TABS[key];
  return definePosts({ path: `people ${key}`, summary, per: "about 10 threads", positionals: [PERSON], examples: [`${BIN} people ${key} @openai`, `${BIN} people ${key} @openai --limit 50 --full`] }, async (parsed) => {
    const given = parsed.positionals[0] ?? "";
    const { id, name } = await ofPerson(given, async () => undefined);
    return {
      list: `people ${key} ${id}`,
      view: `${tab.what} of @${name}, newest first`,
      ask: async (cursor) => (await part(given, tab, cursor, 10)).answer,
      from: (answer) => answer.mediaData,
      page: pageOf(name, tab.page),
      tabs: personTabs(name, tab.tab),
      command: `${BIN} people ${key} @${name}${repeat(parsed, [])}`,
      emptyScope: "that this account can see here",
    };
  });
};
export const posts = tabList("posts", "The threads a person wrote (the tab Threads)");
export const replies = tabList("replies", "What a person answered to others, with the post above each answer");
export const media = tabList("media", "The posts of a person that have pictures or videos");
export const reposts = tabList("reposts", "What a person reposted");

const LAST: FlagSpec = { name: "last", type: "int", value: "<n>", desc: "How many of the newest posts with files (default 20)" };
export const download: Command = {
  spec: {
    path: "people download",
    screen: { none: "it saves files; the posts they belong to are `people media`" },
    summary: "Save the pictures and videos of a person's newest posts",
    positionals: [PERSON],
    flags: [LAST, { name: "out", type: "string", value: "<folder>", desc: "Folder to save into (default: the current folder)" }],
    notes: ["A file that is there is kept, so the same command later fetches only what is new"],
    examples: [`${BIN} people download @openai --last 50 --out ./openai`],
  },
  run: async (parsed: Parsed) => {
    const given = parsed.positionals[0] ?? "";
    const { id, name } = await ofPerson(given, async () => undefined);
    const wanted = flagInt(parsed, "last") ?? 20;
    const seen = new Map<string, Dict>();
    await walkPages<Dict, Dict>(site, {
      list: `people download ${id}`,
      limit: wanted,
      after: undefined,
      all: false,
      ask: async (cursor) => (await part(given, TABS.media, cursor, 25)).answer,
      rows: (answer) => nodes(answer.mediaData).flatMap(threadPosts).filter((post) => !seen.has(idOf(post)) && seen.size < wanted && Boolean(seen.set(idOf(post), post))),
      id: idOf,
      next: (answer) => nextOf(answer.mediaData),
    });
    return { from: `the ${some(seen.size, "newest post")} of @${name} that have files`, ...(await save([...seen.values()], flagString(parsed, "out"))) };
  },
};

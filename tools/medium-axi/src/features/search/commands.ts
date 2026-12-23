import { flagString, usage } from "axi-site-kit";
import { ADDRESS, LIST, NAMED, shows, STORIES, type Rows } from "../../by-page.ts";

const WHERE: Record<string, [string, string, Rows]> = {
  stories: ["posts", "<id> | where and by whom | date | Gift story or Member only, when it is | title | subtitle | claps and responses beside their icons", STORIES],
  people: ["users", "<@name> | name | what the profile says | Follow or Following", { rows: NAMED, around: true, id: ADDRESS }],
  publications: ["publications", "<name for `pub`> | name | what it says of itself | Follow or Following", { rows: NAMED, around: true, id: ADDRESS }],
  topics: ["tags", "<topic> | name", { rows: "a", around: true, id: /\/tag\/([^/]+)$/ }],
  lists: ["lists", "<address of the list> | whose | name | number of stories", { rows: "a", around: true, id: LIST }],
};

export default shows({
  path: "search",
  summary: "Search stories, people, publications, topics or lists",
  positionals: [{ name: "words", desc: "What to look for", required: true }],
  flags: [{ name: "in", type: "string", choices: Object.keys(WHERE), desc: "Where", default: "stories" }],
  examples: ['medium-axi search "agent harness"', "medium-axi search karpathy --in people"],
  limit: 20,
  plan: (parsed) => {
    if (!parsed.positionals[0]?.trim()) usage("nothing to look for: the words are empty");
    const [path, holds, rows] = WHERE[flagString(parsed, "in") ?? "stories"] as [string, string, Rows];
    return { page: `https://medium.com/search/${path}?q=${encodeURIComponent(parsed.positionals[0] as string)}`, holds, rows: { ...rows, more: /^Show more$/ } };
  },
});

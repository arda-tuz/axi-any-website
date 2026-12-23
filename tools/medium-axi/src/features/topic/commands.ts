import { flagString, usage, type Command, type Group, type PositionalSpec } from "axi-site-kit";
import { pair, RELATION, shows, STORIES } from "../../by-page.ts";
import { FEED_FLAGS, feedList } from "../../listing.ts";
import { topicRef } from "../../refs.ts";

const TOPIC: PositionalSpec = { name: "topic", desc: "Its name: `machine-learning` or \"Machine Learning\"", required: true };
const page = (positionals: string[]): string => `https://medium.com/tag/${topicRef(positionals[0] as string)}`;
/** The topic's own buttons stand beside its name; the ones of its neighbours are called 'Follow <name>'. */
const both = (on: string, off: string, names: [string, string], what: [string, string]): [Command, Command] =>
  pair({
    on: { path: `topic ${on}`, summary: what[0], positionals: [TOPIC], examples: [`medium-axi topic ${on} machine-learning`] },
    off: { path: `topic ${off}`, summary: what[1], positionals: [TOPIC], examples: [`medium-axi topic ${off} machine-learning`] },
    names,
    within: "main",
    plan: ({ positionals }) => ({ target: `the topic ${topicRef(positionals[0] as string)}`, page: page(positionals), readBack: `medium-axi topic view ${topicRef(positionals[0] as string)}` }),
  });
const [follow, unfollow] = both("follow", "unfollow", ["Follow", "Following"], ["Follow a topic", "Stop following a topic"]);
const [mute, unmute] = both("mute", "unmute", ["Mute", "Unmute"], ["See a topic less", "Take a muted topic back"]);

const posts: Command = {
  spec: { path: "topic posts", summary: "The newest stories on a topic", positionals: [TOPIC], flags: FEED_FLAGS, examples: ["medium-axi topic posts machine-learning", 'medium-axi topic posts "Artificial Intelligence" --limit 5'], screen: "list" },
  run: (parsed) => {
    const tag = topicRef(parsed.positionals[0] as string);
    return feedList(parsed, { operation: "feed-topic", input: { path: { tag } }, what: `stories on ${tag}`, page: page(parsed.positionals), tabs: `Newest (this one), Recommended: \`medium-axi topic stories ${tag}\`, Archive: \`medium-axi topic stories ${tag} --year <year>\`, About: \`medium-axi topic view ${tag}\``, older: `medium-axi topic stories ${tag} --year latest`, none: `Medium answers any word like this: perhaps there is no topic ${tag}. See which there are: \`medium-axi search "${tag.replace(/-/g, " ")}" --in topics\`` });
  },
};

export default {
  name: "topic",
  summary: "Topics: their stories, numbers, neighbours; follow and mute them",
  kind: "read",
  subcommands: {
    posts,
    stories: shows({
      path: "topic stories", summary: "The recommended stories of a topic, or its archive by time", positionals: [TOPIC],
      flags: [{ name: "year", type: "string", value: "<latest|2025|2025/06>", desc: "The archive instead: the latest, a year, or a month of it" }],
      examples: ["medium-axi topic stories machine-learning", "medium-axi topic stories machine-learning --year 2025"], limit: 20,
      plan: (parsed) => {
        const year = flagString(parsed, "year");
        // By the calendar alone: the first stories of Medium are of 2012.
        const [, wanted = "", month = "01"] = /^(\d{4})(?:\/(\d\d))?$/.exec(year ?? "") ?? [];
        if (year !== undefined && year !== "latest" && (wanted < "2012" || month < "01" || month > "12" || `${wanted}-${month}` > new Date().toISOString().slice(0, 7))) usage(`'${year}' has no archive`, ["Give `latest`, a year since 2012, or a month of it as `2025/06`"]);
        return { page: `${page(parsed.positionals)}/${!year ? "recommended" : year === "latest" ? "archive" : `archive/${year}`}`, holds: "<id> | where and by whom | date | Gift story or Member only, when it is | title | subtitle | claps and responses beside their icons", rows: STORIES };
      },
    }),
    view: shows({ path: "topic view", summary: "A topic: followers, stories, writers, its neighbours, whether the owner follows it", positionals: [TOPIC], examples: ["medium-axi topic view machine-learning"], plan: ({ positionals }) => ({ page: page(positionals), first: [{ there: RELATION, within: "main" }], holds: "neighbouring topics, the name, Follow or Following, Mute or Unmute, followers, stories, writers, recommended stories" }) }),
    explore: shows({ path: "topic explore", summary: "All topics as Medium groups them", examples: ["medium-axi topic explore"], limit: 200, plan: () => ({ page: "https://medium.com/explore-topics", holds: "<topic> | name", rows: { rows: "a", around: true, id: /\/tag\/([^/]+)$/ } }) }),
    follow, unfollow, mute, unmute,
  },
} satisfies Group;

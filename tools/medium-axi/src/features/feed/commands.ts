import { flagBool, flagString, usage, type Group } from "axi-site-kit";
import { ADDRESS, NAMED, shows, STORIES } from "../../by-page.ts";
import { topicRef } from "../../refs.ts";

const HOLDS = "<id> | where and by whom | date | Gift story or Member only, when it is | title | subtitle | claps and responses beside their icons";
const TUNING: Record<string, [string, string]> = {
  following: ["following", "<address> | name | what it says of itself | Following: up to five writers, publications and topics each. 'See all (n)' in the last line: there are n of them, `--all <kind>` reads them"],
  muted: ["settings/mute", "<address> | name; `0 rows` when nothing is muted"],
  suggestions: ["following/suggestions", "<address> | name | what it says of itself | Follow"],
};

/** The page has a heading and a box for each kind, in this order; the box ends with 'See all (n)' when it holds more than five. */
const KINDS: Record<string, string> = { writers: "div:has(>div>h2)>:nth-child(2)", publications: "div:has(>div>h2)>:nth-child(4)", topics: "div:has(>div>h2)>:last-child" };
const WINDOW = "[role=dialog][aria-modal=true]";

export default {
  name: "feed",
  summary: "The owner's home page: recommended stories, what the followed ones wrote, and what steers it",
  kind: "read",
  fallback: "home",
  subcommands: {
    home: shows({
      path: "feed home", summary: "The home page: For you, or Activity", flags: [{ name: "activity", type: "boolean", desc: "The tab Activity: what the followed writers clapped for, answered and reposted" }], examples: ["medium-axi feed home", "medium-axi feed home --activity"], limit: 15,
      plan: (parsed) => ({ page: `https://medium.com/${flagBool(parsed, "activity") ? "?feed=social" : ""}`, holds: HOLDS, rows: { ...STORIES, drawn: 5 }, help: ["Open one: `medium-axi story view <id>`"] }),
    }),
    following: shows({ path: "feed following", summary: "The newest stories of the writers, publications and topics the owner follows", flags: [{ name: "topic", type: "string", value: "<topic>", desc: "Only one topic the owner follows" }], examples: ["medium-axi feed following", "medium-axi feed following --topic deep-learning"], limit: 15, plan: (parsed) => ({ page: `https://medium.com/me/following-feed/${flagString(parsed, "topic") ? `topics/${topicRef(flagString(parsed, "topic") as string)}` : "all"}`, holds: HOLDS, rows: STORIES }) }),
    tuning: shows({
      path: "feed tuning", summary: "What steers the home page: whom and what the owner follows, what is muted, what Medium suggests", flags: [{ name: "show", type: "string", choices: Object.keys(TUNING), desc: "Which list", default: "following" }, { name: "all", type: "string", choices: Object.keys(KINDS), desc: "Everything of one kind that the owner follows, 100 at least: the page itself shows five" }], examples: ["medium-axi feed tuning", "medium-axi feed tuning --all writers", "medium-axi feed tuning --show muted"], limit: 20,
      plan: (parsed) => {
        const [show, all] = [flagString(parsed, "show") ?? "following", flagString(parsed, "all")];
        const [path, holds] = TUNING[show] as [string, string];
        const page = `https://medium.com/me/${path}`;
        if (!all) return { page, holds, rows: { rows: NAMED, around: "div>h2", id: ADDRESS, rest: /^See all/ } };
        if (show !== "following") usage("--all is for what the owner follows, not for --show muted or suggestions");
        return {
          page, holds: "<address> | name | what it says of itself | Following", steps: [`Press 'See all' below the ${all}. It is not there for five or fewer: \`medium-axi feed tuning\` shows them all then`],
          first: [{ press: /^See all/, within: KINDS[all] as string, why: `Opens all ${all}` }, { shows: all, within: `${WINDOW} h1` }], rows: { rows: `${WINDOW} ${NAMED}`, around: true, id: ADDRESS }, least: 100,
        };
      },
    }),
  },
} satisfies Group;

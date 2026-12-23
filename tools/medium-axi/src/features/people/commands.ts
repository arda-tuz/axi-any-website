import { type Command, type Group, type PositionalSpec } from "axi-site-kit";
import { does, LIST, PROFILE, RELATION, shows, STORIES } from "../../by-page.ts";
import { FEED_FLAGS, feedList } from "../../listing.ts";
import { personPage, personRef } from "../../refs.ts";

const WHO: PositionalSpec = { name: "@name", desc: "The writer: `@name` or the link of the profile", required: true };
const who = (positionals: string[]): string => personRef(positionals[0] as string);
/** Everybody but the one whose page it is, who stands above the list. */
const others = (name: string): RegExp => new RegExp(`/(@(?!${name.slice(1).replace(/[.]/g, "\\.")}$)[^/]+)$`);

const posts: Command = {
  spec: { path: "people posts", summary: "The newest stories of a writer", positionals: [WHO], flags: FEED_FLAGS, examples: ["medium-axi people posts @Medium", "medium-axi people posts @Medium --since 2026-12-01"], screen: "list" },
  run: (parsed) => {
    const name = who(parsed.positionals);
    return feedList(parsed, { operation: "feed", input: { path: { name } }, what: `stories of ${name}`, page: personPage(name), tabs: `Home (this one), Reposts: \`medium-axi people reposts ${name}\`, Activity: \`medium-axi people activity ${name}\`, Lists: \`medium-axi people lists ${name}\`, About: \`medium-axi people view ${name}\``, older: `medium-axi people stories ${name} --limit 50` });
  },
};
const story = (path: string, summary: string, tab: string, holds: string): Command =>
  shows({ path, summary, positionals: [WHO], examples: [`medium-axi ${path} @Medium --limit 20`], limit: 20, plan: ({ positionals }) => ({ page: personPage(who(positionals), tab), holds, rows: STORIES }) });
const people = (path: string, summary: string, tab: string): Command =>
  shows({
    path, summary, positionals: [WHO], examples: [`medium-axi ${path} @Medium --limit 30`], limit: 30,
    plan: ({ positionals }) => ({ page: personPage(who(positionals), tab), holds: "<@name> | name | what the profile says | Follow or Following (the owner's own relation)", rows: { rows: "a", around: true, id: others(who(positionals)) } }),
  });

const relation = ({ positionals }: { positionals: string[] }): { target: string; page: string; readBack: string } => ({ target: `the writer ${who(positionals)}`, page: personPage(who(positionals), "about"), readBack: `medium-axi people view ${who(positionals)}` });
const follow = does({
  path: "people follow", summary: "Follow a writer", positionals: [WHO], examples: ["medium-axi people follow @Medium"],
  plan: (parsed) => ({ ...relation(parsed), steps: ["Press 'Follow' beside the name. When it says 'Following', it is done"], recipe: [{ press: "Follow", unless: "Following", within: PROFILE, why: "Follows the writer" }] }),
});
const unfollow = does({
  path: "people unfollow", summary: "Stop following a writer", positionals: [WHO], examples: ["medium-axi people unfollow @Medium"],
  plan: (parsed) => ({ ...relation(parsed), steps: ["Press 'Following' beside the name, then 'Unfollow' in the menu. When it says 'Follow', it is done"], recipe: [{ press: "Following", within: PROFILE, why: "Opens the menu" }, { press: "Unfollow", why: "Stops following" }, { there: "Follow", within: PROFILE }] }),
});
const menu = (path: string, summary: string, item: string, back: string, confirm?: string): Command =>
  does({
    path, summary, positionals: [WHO], examples: [`medium-axi ${path} @Medium`],
    plan: ({ positionals }) => ({
      target: `the writer ${who(positionals)}`,
      page: personPage(who(positionals), "about"),
      steps: ["Press the three dots beside the name ('Publisher Menu')", `Press '${item}'`, ...(confirm ? [`Confirm with '${confirm}'`] : [])],
      recipe: [
        { press: "Publisher Menu", why: "Opens the menu of the profile" },
        { press: item, why: summary },
        ...(confirm ? [{ press: confirm, within: "[role=dialog]", why: `Confirms: ${summary}` } as const] : []),
      ],
      readBack: "medium-axi feed tuning --show muted",
      help: [`Take it back: \`medium-axi ${back} ${who(positionals)}\``],
    }),
  });

export default {
  name: "people",
  summary: "Writers: their stories, profile, lists, followers; follow and mute them",
  kind: "read",
  subcommands: {
    posts,
    stories: story("people stories", "All stories of a writer, older ones too, with claps and responses", "", "<id> | date | Member only, when it is | title | subtitle | claps and responses beside their icons"),
    view: shows({ path: "people view", summary: "The profile: about, followers, following, the owner's own relation", positionals: [WHO], examples: ["medium-axi people view @Medium"], plan: ({ positionals }) => ({ page: personPage(who(positionals), "about"), first: [{ there: RELATION, within: PROFILE }], from: ":has(main):has(aside)", holds: "name, followers, what the writer says of themself, and Follow or Following: the owner's own relation. In a wide window a second 'Following' stands above some names: the heading of whom the writer follows" }) }),
    reposts: story("people reposts", "What a writer reposted", "reposts", "<id> | who wrote it and where | date | title | subtitle"),
    activity: shows({ path: "people activity", summary: "What a writer clapped for, answered and highlighted", positionals: [WHO], examples: ["medium-axi people activity @Medium"], plan: ({ positionals }) => ({ page: personPage(who(positionals), "activity"), holds: "what the page lists, newest first" }) }),
    lists: shows({ path: "people lists", summary: "The public lists of a writer", positionals: [WHO], examples: ["medium-axi people lists @Medium"], limit: 20, plan: ({ positionals }) => ({ page: personPage(who(positionals), "lists"), holds: "<address of the list> | writer | name | number of stories", rows: { rows: "a", around: true, id: LIST }, help: ["Open one: `medium-axi library list https://medium.com/<address of the list>`"] }) }),
    followers: people("people followers", "Who follows a writer", "followers"),
    following: people("people following", "Whom a writer follows", "following"),
    follow, unfollow,
    mute: menu("people mute", "See no stories of a writer any more", "Mute author", "people unmute"),
    unmute: menu("people unmute", "See the stories of a muted writer again", "Unmute author", "people mute"),
    block: menu("people block", "Block a writer: no responses to the owner any more", "Block this author", "people unblock", "Block"),
    unblock: menu("people unblock", "Take a block back", "Unblock this author", "people block"),
  },
} satisfies Group;

import { flagString, type Command, type Group, type PositionalSpec } from "axi-site-kit";
import { pair, RELATION, shows, STORIES } from "../../by-page.ts";
import { FEED_FLAGS, feedList } from "../../listing.ts";
import { pubAt, pubRef, topicRef } from "../../refs.ts";

const PUB: PositionalSpec = { name: "publication", desc: "Its name in the address (`better-programming`), its own domain (`uxplanet.org`) or its link", required: true };
const TAG = { name: "tag", type: "string", value: "<topic>", desc: "Only what stands under this topic of the publication" } as const;

const posts: Command = {
  spec: { path: "pub posts", summary: "The newest stories of a publication", positionals: [PUB], flags: [TAG, ...FEED_FLAGS], examples: ["medium-axi pub posts data-science-collective", "medium-axi pub posts uxplanet.org --limit 5", "medium-axi pub posts data-science-collective --tag ai"], screen: "list" },
  run: (parsed) => {
    const pub = pubRef(parsed.positionals[0] as string);
    const tag = flagString(parsed, "tag");
    const common = { page: tag ? `${pub.page}/all?topic=${topicRef(tag)}` : pub.page, tabs: `Newest (this one), All: \`medium-axi pub stories ${pub.name}\`, About: \`medium-axi pub view ${pub.name}\``, older: `medium-axi pub stories ${pub.name} --limit 50` };
    if (tag && pub.feed.operation === "feed") return feedList(parsed, { ...common, operation: "feed-tagged", input: { path: { name: pub.name, tag: topicRef(tag) } }, what: `stories of ${pub.name} under '${tag}'` });
    return feedList(parsed, { ...common, ...pub.feed, what: `stories of ${pub.name}`, ...(tag ? { only: topicRef(tag) } : {}) });
  },
};
/** The page of a publication without the menu of the site. Its own button comes first there; each editor has one of the same name, which opens a menu. */
const BODY = ":has(>script[type='application/ld+json'])";
const OWN = "button:not([aria-controls])";
const [follow, unfollow] = pair({
  on: { path: "pub follow", summary: "Follow a publication", positionals: [PUB], examples: ["medium-axi pub follow data-science-collective"] },
  off: { path: "pub unfollow", summary: "Stop following a publication", positionals: [PUB], examples: ["medium-axi pub unfollow data-science-collective"] },
  names: ["Follow", "Following"], within: BODY, only: OWN,
  plan: async ({ positionals }) => {
    const pub = await pubAt(positionals[0] as string);
    return { target: `the publication ${pub.name}`, page: `${pub.page}/about`, readBack: `medium-axi pub view ${pub.name}` };
  },
});

export default {
  name: "pub",
  summary: "Publications: their stories, editors, topics; follow them",
  kind: "read",
  subcommands: {
    posts,
    stories: shows({
      path: "pub stories", summary: "All stories of a publication, older ones too", positionals: [PUB], flags: [TAG], examples: ["medium-axi pub stories data-science-collective --limit 30"], limit: 20,
      plan: async (parsed) => ({ page: `${(await pubAt(parsed.positionals[0] as string)).page}/all${flagString(parsed, "tag") ? `?topic=${topicRef(flagString(parsed, "tag") as string)}` : ""}`, holds: "<id> | writer | date | title | subtitle | claps and responses beside their icons", rows: STORIES }),
    }),
    view: shows({ path: "pub view", summary: "What a publication is: about, editors, topics, followers, the owner's own relation", positionals: [PUB], examples: ["medium-axi pub view data-science-collective"], plan: async ({ positionals }) => ({ page: `${(await pubAt(positionals[0] as string)).page}/about`, first: [{ there: RELATION, within: BODY, only: OWN }], from: BODY, holds: "name, what it says of itself, Follow or Following (the first one: the owner's own relation; the later ones belong to the editors), topics, editors, writers" }) }),
    follow, unfollow,
  },
} satisfies Group;

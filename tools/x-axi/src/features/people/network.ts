import { cursorView, dict, flagBool, pageFlags, pagePaging, str, usage, view, type Command, type Dict } from "axi-site-kit";
import { networkTabs, OPEN_PERSON, profileUrl, X } from "../../around.ts";
import { variables } from "../../graphql.ts";
import { notShown, peopleIn, personLines, type PersonRow } from "../../people-list.ts";
import { handleOf, myself, PERSON, readUser } from "../../person.ts";
import { ALL } from "../../post-list.ts";
import { limitAgain } from "../../place.ts";
import { reading, walk, type Walked } from "../../walk.ts";
import { api, type OperationId } from "./api.ts";
import { follows } from "./profile.ts";

/** Lists of people: who follows whom, and the owner's own lists of muted, blocked and asking accounts. */
const BIN = "x-axi";
const MAX = 1000;
type QueryName = Parameters<typeof variables>[0];
const LIMIT = "50 requests in 15 minutes for each of these lists";

const rowsOf = (read: Walked<PersonRow>, all: boolean) => ({ rows: personLines(read.rows), next: read.next, extra: { ...notShown(read.rows), ...reading(read, all) } });

interface Choice {
  operation: OperationId;
  name: QueryName;
  what: string;
  flag: string;
  more?: Dict;
}
/** The tab in the page's words, and its address below the profile's. */
const PLACE: Record<string, [name: string, path: string]> = { "people-followers": ["Followers", "followers"], "people-verified-followers": ["Verified followers", "verified_followers"], "people-known-followers": ["Followers you know", "followers_you_follow"], "people-affiliates": ["Affiliates", "affiliates"], "people-following": ["Following", "following"] };
const FOLLOWERS: Choice = { operation: "people-followers", name: "followersQuery", what: "accounts that follow", flag: "" };
const VERIFIED: Choice = { operation: "people-verified-followers", name: "verifiedFollowersQuery", what: "verified accounts that follow", flag: " --verified" };
const KNOWN: Choice = { operation: "people-known-followers", name: "followersYouFollowQuery", what: "accounts you follow that follow", flag: " --known" };
// The page sends this team name for everybody; X refuses the request without one.
const AFFILIATES: Choice = { operation: "people-affiliates", name: "affiliatesQuery", what: "accounts that belong to", flag: "", more: { teamName: "NotAssigned" } };
const FOLLOWING: Choice = { operation: "people-following", name: "followingQuery", what: "accounts followed by", flag: "" };

async function network(path: "followers" | "following" | "affiliates", choice: Choice, parsed: Parameters<Command["run"]>[0]) {
  const { limit, after } = pagePaging(parsed, MAX);
  const all = flagBool(parsed, "all");
  const name = await handleOf(parsed.positionals[0] ?? "");
  const read = await walk({ list: `${choice.operation} ${name.toLowerCase()}`, limit, after, all, items: peopleIn, ask: (cursor) => api.call(choice.operation, { body: variables(choice.name, { screenName: name, ...choice.more, count: 20, cursor }) }) });
  // An empty list has three reasons: nobody is in it, the account does not exist, or it shows the list to approved followers only.
  let closed = false;
  if (!read.rows.length && after === undefined) {
    const user = await readUser(name);
    closed = dict(user.privacy).protected === true && follows(user) !== "yes" && str(user.rest_id) !== (await myself()).id;
  }
  const { rows, next, extra } = rowsOf(read, all);
  const [tab, address] = PLACE[choice.operation] as [string, string];
  return cursorView({
    page: profileUrl(name, address),
    tabs: networkTabs(name, tab),
    open: OPEN_PERSON,
    name: "accounts",
    noun: "account",
    view: view(`${choice.what} @${name}`, "in the order of the page (X's choice)"),
    rows,
    after,
    next,
    emptyScope: closed ? `shown: the posts of @${name} are protected, so X shows this list to approved followers only` : choice === FOLLOWING ? `are followed by @${name}` : choice === AFFILIATES ? `belong to @${name}: only a verified organisation has such accounts` : `of this kind follow @${name}`,
    moreCommand: `${BIN} people ${path} @${name}${choice.flag}${limitAgain(limit, all)}`,
    extra,
    help: [`Run \`${BIN} people @${name}\` for the whole number, on the profile`],
  });
}

const NOTES = ["The first page of X has about 70 people, later ones 50", `--all of an account with many followers does not end in one run: ${LIMIT}. It then prints what it has and how to go on`, "This list of X has no numbers of followers"];

export const followers: Command = {
  spec: {
    path: "people followers",
    screen: "list",
    summary: "List who follows a person: everybody, the verified ones, or those you follow yourself",
    positionals: [PERSON],
    flags: [{ name: "verified", type: "boolean", desc: "Only verified accounts" }, { name: "known", type: "boolean", desc: "Only accounts that you follow" }, ALL, ...pageFlags("about 70 people")],
    notes: NOTES,
    examples: [`${BIN} people followers @sample_agency --known`, `${BIN} people followers me --limit 200`],
  },
  run: async (parsed) => {
    const [verified, known] = [flagBool(parsed, "verified"), flagBool(parsed, "known")];
    if (verified && known) usage("--verified and --known are two lists of X: take one of them");
    return network("followers", verified ? VERIFIED : known ? KNOWN : FOLLOWERS, parsed);
  },
};
export const following: Command = {
  spec: { path: "people following", screen: "list", summary: "List whom a person follows", positionals: [PERSON], flags: [ALL, ...pageFlags("about 70 people")], notes: NOTES, examples: [`${BIN} people following @sample_agency`, `${BIN} people following me --all`] },
  run: (parsed) => network("following", FOLLOWING, parsed),
};

export const affiliates: Command = {
  spec: { path: "people affiliates", screen: "list", summary: "List the accounts that belong to a verified organisation (the tab Affiliates of its profile)", positionals: [PERSON], flags: [ALL, ...pageFlags("about 20 people")], notes: ["`people <person>` says in `affiliates` how many there are"], examples: [`${BIN} people affiliates @sample_agency`] },
  run: (parsed) => network("affiliates", AFFILIATES, parsed),
};

const OWN_PAGE = { muted: "settings/muted/all", blocked: "settings/blocked/all", requests: "follower_requests" };
/** A list that only the owner has. */
function own(path: "muted" | "blocked" | "requests", operation: OperationId, query: QueryName, summary: string, title: string, emptyScope: () => Promise<string>, help: string[], notes: string[] = []): Command {
  return {
    spec: { path: `people ${path}`, screen: "list", summary, flags: [ALL, ...pageFlags("about 70 people")], notes, examples: [`${BIN} people ${path}`] },
    run: async (parsed) => {
      const { limit, after } = pagePaging(parsed, MAX);
      const all = flagBool(parsed, "all");
      const read = await walk({ list: operation, limit, after, all, items: peopleIn, ask: ownPage(operation, query) });
      const { rows, next, extra } = rowsOf(read, all);
      return cursorView({ page: `${X}/${OWN_PAGE[path]}`, open: OPEN_PERSON, name: "accounts", noun: "account", view: view(title, "in the order of the page"), rows, after, next, emptyScope: read.rows.length || after !== undefined ? "" : await emptyScope(), moreCommand: `${BIN} people ${path}${limitAgain(limit, all)}`, extra, help });
    },
  };
}
const ownPage = (operation: OperationId, query: QueryName) => (cursor: string | null): Promise<unknown> => api.call(operation, { body: variables(query, { count: 20, cursor }) });

export const muted = own("muted", "people-muted", "mutedAccountsQuery", "List the accounts you muted", "accounts you muted", async () => "are muted", [`Undo one: \`${BIN} people unmute <@name>\``]);
export const blocked = own("blocked", "people-blocked", "blockedAccountsQuery", "List the accounts you blocked", "accounts you blocked", async () => "are blocked", [`Undo one: \`${BIN} people unblock <@name>\``]);
export const requests = own(
  "requests",
  "people-requests",
  "followerRequestsQuery",
  "List who asks to follow you",
  "people who ask to follow you",
  async () => (dict((await readUser((await myself()).name)).privacy).protected === true ? "ask to follow you" : "ask to follow you: your posts are public, so everybody follows without asking"),
  [`Answer one: \`${BIN} people accept <@name>\` or \`${BIN} people refuse <@name>\``],
  ["Only an account with protected posts gets requests"],
);

/** The request of this person, when it is waiting. */
export async function asking(id: string): Promise<Dict | undefined> {
  const { rows } = await walk({ list: "people-requests", limit: undefined, after: undefined, all: true, toTheEnd: true, items: peopleIn, ask: ownPage("people-requests", "followerRequestsQuery") });
  return rows.find((row) => row.id === id)?.user;
}

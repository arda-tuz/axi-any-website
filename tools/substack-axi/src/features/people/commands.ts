import { defineHandOver, dict, dicts, flagString, head, htmlText, isDict, moves, num, place, str, usage, view, type Action, type Command, type Dict, type Group, type Output } from "axi-site-kit";
import { defineSwitch, type Subject } from "../../change.ts";
import { BIN, feedRow, handleOf, HOME, OPEN_ITEM, personRow, postRow, pubKey, pubUrl, short, who } from "../../format.ts";
import { defineList, repeat, tabRow } from "../../listing.ts";
import { handleRef, loadPerson, PERSON, personId } from "../../refs.ts";
import { site } from "../../site.ts";
import { api } from "./api.ts";

/** A person's page (`/@handle`) with its tabs, and what the account does about them. */
const tabs = (handle: string, current: string, chat = ""): string =>
  tabRow(current, [["Profile", `people view @${handle}`], ["Activity", `people notes @${handle}`], ["Posts", `people posts @${handle}`], ["Podcast", `people podcasts @${handle}`], ...(chat ? ([["Chat", `chat list ${chat}`]] as Array<[string, string]>) : []), ["Replies", `people replies @${handle}`], ["Likes", `people likes @${handle}`], ["Reads", `people reads @${handle}`]]);
const pageOf = (handle: string, tab = ""): string => `${HOME}/@${handle}${tab}`;

const read: Command = {
  spec: {
    path: "people view",
    screen: "item",
    summary: "A person: who they are, what they write, their numbers, and what is between you and them",
    positionals: [{ ...PERSON, required: false }],
    notes: [`Without a name: yourself. Lists of people who liked something print \`<number>-<name>\`: that works here too`],
    examples: [`${BIN} people @importai`, `${BIN} people view me`],
  },
  run: async (parsed) => {
    const person = await loadPerson(parsed.positionals[0] ?? "me");
    const handle = str(person.handle);
    const me = str(person.id) === api.client().user?.id;
    const own = dict(person.primaryPublication);
    const writes = dicts(person.publicationUsers).map((row) => ({ ...dict(row.publication), role: str(row.role) }) as Dict);
    const mutual = dict(person.mutualsContext);
    const actions: Action[] = me
      ? [{ action: "change your bio or name", command: `${BIN} settings profile --bio "<text>"` }]
      : [
          person.isFollowing ? { action: "stop following", command: `${BIN} people unfollow @${handle}` } : { action: "follow", command: `${BIN} people follow @${handle}` },
          ...(own.id ? [person.isSubscribed ? { action: "end the subscription", command: `${BIN} pub unsubscribe ${pubKey(own)}` } : { action: "subscribe to their publication for free", command: `${BIN} pub subscribe ${pubKey(own)}` }] : []),
          ...(person.can_dm ? [{ action: "write a message", command: `${BIN} messages send @${handle} --text "<text>"` }] : []),
          { action: "mute", command: `${BIN} people mute @${handle}` },
          { action: "block", command: `${BIN} people block @${handle}` },
        ];
    return {
      ...head(view(`@${handle}${me ? ", yourself" : ""}`), { page: pageOf(handle), tabs: tabs(handle, "Profile", own.id ? pubKey(own) : "") }),
      person: {
        id: `@${handle}`,
        name: str(person.name),
        bio: str(person.bio) || "-",
        writes: writes.length ? writes.map((one) => `${pubKey(one)} "${str(one.name)}" (${str(one.role)}) ${pubUrl(one)}`) : "no publication",
        subscribers: (/\d/.test(str(person.subscriberCountString)) ? str(person.subscriberCountString) : "") || (person.subscriberCount ? String(num(person.subscriberCount)) : "-"),
        followers: typeof person.followerCount === "number" ? person.followerCount : "-",
        ...(dicts(person.userLinks).length ? { links: dicts(person.userLinks).map((link) => `${str(link.label)} ${str(link.value ?? link.url)}`.trim()) } : {}),
        ...(isDict(person.leaderboardRanking) ? { ranking: `number ${str(person.leaderboardRanking.rank)} in ${str(person.leaderboardRanking.category_name)} (${str(person.leaderboardRanking.ranking)})` } : {}),
        reads: dicts(person.subscriptions).length ? `${dicts(person.subscriptions).length}${person.subscriptionsTruncated ? " or more" : ""} ${dicts(person.subscriptions).length === 1 ? "publication" : "publications"}: \`${BIN} people reads @${handle}\`` : "-",
        ...(me ? {} : { you: [person.isFollowing ? "you follow" : "you do not follow", person.isSubscribed ? "you subscribe" : "", person.followsViewer ? "follows you" : "", person.can_dm ? "takes messages" : "takes no messages from you"].filter(Boolean).join(", ") }),
        ...(dicts(mutual.users).length ? { known_through: `${str(mutual.type)}: ${dicts(mutual.users).map((one) => handleOf(one) || str(one.name)).join(", ")}${num(mutual.total) > dicts(mutual.users).length ? ` and ${num(mutual.total) - dicts(mutual.users).length} more` : ""}` } : {}),
      },
      ...place(site, `@${handle}`),
      ...moves(actions, me || person.can_dm ? [] : ["write a message: this person takes none from you"]),
    } as Output;
  },
};

const TABS = {
  notes: { summary: "What a person published and restacked: notes and posts, as on the front of the profile", types: undefined, tab: "Activity", page: "", what: "activity" },
  replies: { summary: "What a person answered", types: "replies", tab: "Replies", page: "/replies", what: "replies" },
  likes: { summary: "What a person liked", types: "like", tab: "Likes", page: "/likes", what: "likes" },
} as const;
const columns = ["by", "at", "text", "has", "likes", "replies", "restacks", "you", "why"];
const profileList = (key: keyof typeof TABS): Command => {
  const about = TABS[key];
  return defineList(
    {
      path: `people ${key}`,
      summary: about.summary,
      name: "items",
      noun: "item",
      per: "about 12 items",
      columns,
      positionals: [PERSON],
      ...(key === "notes" ? { flags: [{ name: "only", type: "string" as const, value: "<kind>", desc: "notes: without the posts", choices: ["notes"] }] } : {}),
      examples: [`${BIN} people ${key} @importai`, `${BIN} people ${key} me --limit 5`],
    },
    async (parsed, full) => {
      const handle = await handleRef(parsed.positionals[0]);
      const types = key === "notes" && flagString(parsed, "only") === "notes" ? "note" : about.types;
      const ask = (id: string, cursor?: string | null): Promise<unknown> => api.call("people-feed", { path: { id }, query: { ...(types ? { types } : {}), ...(cursor ? { cursor } : {}) } });
      const { id, answer } = parsed.flags.after ? { id: (await personId(handle, async () => undefined)).id, answer: undefined } : await personId(handle, (one) => ask(one));
      return {
        list: `people ${key} ${id} ${types ?? ""}`,
        view: view(`${about.what} of @${handle}`, key === "notes" && !types ? "newest first, below their latest post" : "newest first"),
        ask: async (cursor) => (cursor === null && answer !== undefined ? answer : ask(id, cursor)),
        rows: (page) => dicts(page.items).map((item) => feedRow(item, full)),
        next: (page) => str(page.nextCursor),
        page: pageOf(handle, about.page),
        tabs: tabs(handle, about.tab),
        open: OPEN_ITEM,
        command: `${BIN} people ${key} @${handle}${repeat(parsed, ["only"])}`,
      };
    },
  );
};

const posts = defineList(
  { path: "people posts", summary: "The posts a person wrote, in every publication they write for", name: "posts", noun: "post", per: "20 posts", columns: ["in", "at", "title", "subtitle", "for", "words", "likes", "comments", "you"], more: ["by", "kind", "restacks"], positionals: [PERSON], examples: [`${BIN} people posts @importai`] },
  async (parsed, full) => {
    const handle = await handleRef(parsed.positionals[0]);
    const { id } = await personId(handle, async () => undefined);
    return {
      list: `people posts ${id}`,
      view: view(`posts by @${handle}`, "newest first"),
      ask: (cursor, missing) => api.call("people-posts", { query: { profile_user_id: id, limit: String(Math.min(missing ?? 20, 20)), ...(cursor ? { next_cursor: cursor } : {}) } }),
      rows: (page) => dicts(page.posts).map((post) => postRow(post, dict(post.publication ?? dicts(page.publications).find((one) => one.id === post.publication_id)), full)),
      next: (page) => str(page.nextCursor ?? page.next_cursor),
      page: pageOf(handle, "/posts"),
      tabs: tabs(handle, "Posts"),
      open: `${BIN} post view <id>`,
      command: `${BIN} people posts @${handle}`,
    };
  },
);

const podcasts = defineList(
  { path: "people podcasts", summary: "The podcasts of a person's publication (the tab Podcast)", name: "podcasts", noun: "podcast", per: "all of them", columns: ["title", "by", "about", "link"], positionals: [PERSON], examples: [`${BIN} people podcasts @natolambert`] },
  async (parsed, full) => {
    const person = await loadPerson(parsed.positionals[0]);
    const handle = str(person.handle);
    const own = dict(person.primaryPublication);
    return {
      list: `people podcasts ${str(person.id)}`,
      view: view(`podcasts of @${handle}`, "as the profile orders them"),
      ask: async () => (own.id ? api.call("people-podcasts", { path: { id: str(own.id) } }) : { podcasts: [] }),
      rows: (page) => dicts(page.podcasts).map((show) => ({ id: str(show.publicationSubdomain) || str(show.pubId), title: str(show.title), by: str(show.byline) || str(show.publicationName, "-"), about: short(show.description, full), link: str(show.shareUrl, "-") })),
      ...(own.id ? { extra: (page) => (page.nextCursor ? { not_shown: "Substack has more shows than these: the page loads them as it is scrolled" } : {}) } : {}),
      page: pageOf(handle, "/podcasts"),
      tabs: tabs(handle, "Podcast", own.id ? pubKey(own) : ""),
      open: `${BIN} pub view <id>`,
      command: `${BIN} people podcasts @${handle}`,
      help: [`Run \`${BIN} pub posts <id> --fields title,kind\` for the episodes: their kind is podcast`],
    };
  },
);

const search = defineList(
  { path: "people search", summary: "Search in what a person wrote", name: "items", noun: "hit", per: "about 10 hits", columns, positionals: [PERSON, { name: "words", desc: "What to look for", required: true, variadic: true }], examples: [`${BIN} people search @importai "robots"`] },
  async (parsed, full) => {
    const handle = await handleRef(parsed.positionals[0]);
    const words = parsed.positionals.slice(1).join(" ").trim();
    if (!words) usage("the search words are missing");
    const { id } = await personId(handle, async () => undefined);
    return {
      list: `people search ${id} ${words}`,
      view: view(`what @${handle} wrote about "${words}"`, "best first"),
      ask: (cursor) => api.call("people-search", { path: { id }, query: { query: words, ...(cursor ? { cursor } : {}) } }),
      rows: (page) => dicts(page.items).map((item) => feedRow(item, full)),
      next: (page) => str(page.nextCursor),
      page: pageOf(handle),
      tabs: tabs(handle, "Search"),
      open: OPEN_ITEM,
      command: `${BIN} people search @${handle} ${JSON.stringify(words)}`,
      emptyScope: `for "${words}" from @${handle}`,
    };
  },
);

const reads = defineList(
  { path: "people reads", summary: "The publications a person reads, as far as they show them", name: "publications", noun: "publication", per: "all of them", columns: ["name", "by", "about", "membership", "address"], positionals: [PERSON], examples: [`${BIN} people reads @importai`] },
  async (parsed, full) => {
    const handle = await handleRef(parsed.positionals[0]);
    const { id, answer } = await personId(handle, (one) => api.call("people-reads", { path: { id: one } }));
    return {
      list: `people reads ${id}`,
      view: view(`publications @${handle} reads`, "as the profile orders them"),
      ask: async (cursor) => (cursor === null ? answer : api.call("people-reads", { path: { id }, query: { cursor } })),
      rows: (page) =>
        dicts(page.items).map((item) => {
          const publication = dict(item.publication);
          return { id: pubKey(publication), name: str(publication.name), by: who(dict(publication.author ?? publication.primaryUser)), about: htmlText(str(publication.hero_text)).slice(0, full ? undefined : 160) || "-", membership: str(dict(item.subscription).membership_state, "-"), address: pubUrl(publication) };
        }),
      next: (page) => str(page.next_cursor),
      total: (page) => (typeof page.total === "number" ? page.total : undefined),
      page: pageOf(handle, "/reads"),
      tabs: tabs(handle, "Reads"),
      open: `${BIN} pub view <id>`,
      command: `${BIN} people reads @${handle}`,
    };
  },
);

const suggested = defineList(
  { path: "people suggested", summary: "People Substack suggests you to follow", name: "people", noun: "person", nouns: "people", per: "about 20 people", columns: ["name", "writes", "bio", "why"], examples: [`${BIN} people suggested`] },
  async () => ({
    list: "people suggested",
    view: view("people Substack suggests to you", "as the page orders them"),
    ask: (cursor) => api.call("people-suggested", cursor ? { query: { cursor } } : {}),
    rows: (page) =>
      dicts(page.suggestions).map((one) => {
        const known = dicts(dict(one.mutualsContext).users).map((user) => handleOf(user) || str(user.name));
        return { ...personRow({ ...dict(one.user), primaryPublication: one.publication }), why: known.length ? `followed by ${known.join(", ")}` : "-" };
      }),
    next: (page) => str(page.nextCursor),
    page: `${HOME}/home`,
    open: `${BIN} people view <id>`,
    command: `${BIN} people suggested`,
    help: [`Run \`${BIN} people follow <id>\` to follow one`],
  }),
);

const blocked = defineList(
  { path: "people blocked", summary: "Whom you block and whom you mute", name: "people", noun: "blocked or muted person", nouns: "blocked or muted people", per: "all of them", columns: ["name", "state"], examples: [`${BIN} people blocked`] },
  async () => ({
    list: "people blocked",
    view: view("people you block or mute", "blocked first"),
    ask: () => api.call("people-blocks"),
    rows: (page) => (["blocks", "mutes"] as const).flatMap((key) => dicts(page[key]).map((one) => ({ id: handleOf(dict(one.user)) || str(dict(one.user).id), name: str(dict(one.user).name), state: key === "blocks" ? "blocked" : "muted" }))),
    page: `${HOME}/settings`,
    open: `${BIN} people view <id>`,
    command: `${BIN} people blocked`,
    help: [`Run \`${BIN} people unblock <id>\` or \`${BIN} people unmute <id>\` to undo one`],
  }),
);

const followers = defineHandOver({
  spec: {
    path: "people followers",
    summary: "Who follows a person, or whom they follow",
    kind: "read",
    positionals: [PERSON],
    flags: [{ name: "following", type: "boolean", desc: "Whom they follow, instead of who follows them" }],
    notes: ["Substack puts a check against programs before these two lists, so they are read in the browser", `How many followers somebody has: \`${BIN} people view\``],
    examples: [`${BIN} people followers @importai`, `${BIN} people followers me --following`],
  },
  plan: async (parsed) => {
    const handle = await handleRef(parsed.positionals[0]);
    const which = parsed.flags.following ? "following" : "followers";
    return {
      target: `@${handle}`,
      because: `not read: Substack answers a program with a check for a browser when it asks for this list (${which} of @${handle})`,
      page: pageOf(handle, `/${which}`),
      steps: [`Open ${pageOf(handle, `/${which}`)} in a browser that is signed in`, "A window opens with the tabs Subscribers, Followers and Following: read its text, and scroll inside it for more"],
    };
  },
});

const between = (on: string, off: string, state: string, summaries: [string, string], operations: [keyof typeof api.operations & string, keyof typeof api.operations & string], read: (person: Dict) => Promise<boolean>, body: (on: boolean) => Dict | undefined, check: (handle: string) => string, notes: string[] = []): [Command, Command] =>
  defineSwitch(api, {
    on,
    off,
    state,
    summaries,
    positional: PERSON,
    example: "@importai",
    notes,
    operations: operations as [never, never],
    read: async (given, turnOn): Promise<Subject> => {
      const person = await loadPerson(given);
      const handle = str(person.handle);
      if (str(person.id) === api.client().user?.id) usage("that is yourself");
      const sent = body(turnOn);
      return { target: who(person), now: await read(person), ref: `@${handle}`, check: check(handle), input: { path: { id: str(person.id) }, ...(sent ? { body: sent } : {}) }, again: async () => read(await loadPerson(`@${handle}`)) };
    },
  });
const listed = async (key: "blocks" | "mutes", person: Dict): Promise<boolean> => dicts(dict(await api.call("people-blocks"))[key]).some((one) => str(dict(one.user).id) === str(person.id));
const [follow, unfollow] = between("people follow", "people unfollow", "following", ["Follow somebody: their notes come into your feed", "Stop following somebody"], ["people-follow", "people-unfollow"], async (person) => Boolean(person.isFollowing), () => ({ surface: "profile" }), (handle) => `${BIN} people view @${handle}`, ["The person is told that you follow", "Following is not subscribing: `pub subscribe` brings the posts by e-mail"]);
const [mute, unmute] = between("people mute", "people unmute", "muted", ["Mute somebody: you no longer see what they write", "Take a mute back"], ["people-block", "people-unblock"], (person) => listed("mutes", person), (on) => (on ? { type: "mute", surface: "profile" } : undefined), () => `${BIN} people blocked`, ["The person is not told"]);
const [block, unblock] = between("people block", "people unblock", "blocked", ["Block somebody: neither sees the other", "Take a block back"], ["people-block", "people-unblock"], (person) => listed("blocks", person), (on) => (on ? { type: "block", surface: "profile" } : undefined), () => `${BIN} people blocked`, ["A block ends following in both directions; taking it back does not bring that back"]);

const people: Group = {
  name: "people",
  summary: "People: profile, activity, posts, likes, reads; follow, mute, block",
  subcommands: { view: read, notes: profileList("notes"), posts, podcasts, replies: profileList("replies"), likes: profileList("likes"), search, reads, suggested, blocked, followers, follow, unfollow, mute, unmute, block, unblock },
  fallback: "view",
};
export default people;

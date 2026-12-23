import { dict, dicts, flagBool, flagString, head, pageFlags, pagePaging, usage, view, type Command, type Group } from "axi-site-kit";
import { homeTabs, keepHomeTabs, OPEN_POST, X } from "../../around.ts";
import { variables } from "../../graphql.ts";
import { looked } from "../../look.ts";
import { pick } from "../../names.ts";
import { limitAgain } from "../../place.ts";
import { chosen, LINK_NOTE, postLines, postsView, shapeFlags, shapeOf } from "../../post-list.ts";
import { tabOf, type Tab } from "../../tabs.ts";
import { postsIn, timeline } from "../../timeline.ts";
import { reading, walk } from "../../walk.ts";
import { api } from "./api.ts";
import { keepFeedback, notInterested } from "./feedback.ts";

/** Home: the tabs and the posts of one tab. The first group written: it shows how a list of posts is read here. */
const BIN = "x-axi";
const PAGE = 20;

type HomeTab = Omit<Tab, "kind"> & { kind?: Tab["kind"] };

/** For you and Following are fixed; the rest is what the owner pinned, read from the site. */
async function pinned(): Promise<HomeTab[]> {
  const answer = dict(await api.call("pinned-tabs", { body: variables("pinnedTimelinesQuery") }));
  const all: HomeTab[] = [{ id: "for-you", name: "For you", topic: "posts X picks for you" }, { id: "following", name: "Following", topic: "posts of the accounts you follow" }, ...dicts(dict(answer.pinned_timelines).pinned_timelines).map(tabOf)];
  keepHomeTabs(all);
  return all;
}

const tabs: Command = {
  spec: { path: "feed tabs", screen: "list", summary: "List the tabs of Home in the order of the page", examples: [`${BIN} feed tabs`] },
  run: async () => {
    const rows = await pinned();
    return { ...head(view("tabs of Home", "in the order of the page"), { page: `${X}/home` }), count: `${rows.length} tabs`, open: `\`${BIN} feed --tab "<name>"\`; a list \`${BIN} lists read <id>\`; a community \`${BIN} communities read <id>\``, tabs: rows.map(({ id, name, topic }) => ({ id, name, topic })) };
  },
};

const asked = (cursor: string | null) => ({ count: PAGE, cursor, requestContext: cursor ? null : "launch", seenTweetIds: [] });
/** X sometimes answers a first page of Following with cursors and no post, so an empty one is asked for once more. See docs/api-notes.md. */
export async function readFollowing(cursor: string | null, ranked: boolean): Promise<unknown> {
  const ask = (): Promise<unknown> => api.call("home-following", { body: variables("HomeLatestTimelineQuery", { ...asked(cursor), enableRanking: ranked }) });
  const answer = await ask();
  return cursor || postsIn(timeline(answer)).length ? answer : ask();
}

const read: Command = {
  spec: {
    path: "feed list",
    screen: "list",
    summary: "Read a tab of Home: For you, Following or a pinned tab. Every run without --after is a refresh and brings new posts",
    flags: [
      { name: "tab", type: "string", value: "<name>", desc: "For you (default), Following, or the name or id of a pinned tab" },
      { name: "ranked", type: "boolean", desc: "Following only: X's own ranking instead of newest first" },
      ...shapeFlags(),
      ...pageFlags("20 to 35 posts"),
    ],
    notes: [
      "Advertising is left out; its number is printed. Times are UTC",
      "X makes a page of For you and of the topic tabs anew on each request. What --limit leaves out of a page is kept here for a day, so --after goes on with the very next post",
      "`at` is when a post was written. Following sorts a repost by the time of the repost, which `context` gives",
      LINK_NOTE,
      "Home has no end: X always has more below, so there is no --all",
    ],
    examples: [`${BIN} feed`, `${BIN} feed --tab Following`, `${BIN} feed --tab AI --limit 40`],
  },
  run: async (parsed) => {
    const { limit, after } = pagePaging(parsed, 200);
    const wanted = flagString(parsed, "tab") ?? "For you";
    const plain = wanted.trim().toLowerCase().replace(/[\s_-]+/g, " ");
    const ranked = flagBool(parsed, "ranked");
    const following = plain === "following";
    if (ranked && !following) usage("--ranked is for --tab Following; every other tab is ranked by X already");
    const tab = following || plain === "for you" ? undefined : pick(await pinned(), wanted, "tab", `${BIN} feed tabs`);
    // A pinned list or community is no topic of the home timeline: it is read in its own place.
    if (tab?.kind === "list") usage(`the tab ${tab.name} is a list`, [`Read it with \`${BIN} lists read ${tab.id}\``]);
    if (tab?.kind === "community") usage(`the tab ${tab.name} is a community`, [`Read it with \`${BIN} communities read ${tab.id}\``]);
    const name = tab?.name ?? (following ? "Following" : "For you");
    const { full, fields, again: shape } = shapeOf(parsed);
    const read = await walk({
      list: `feed ${tab?.id ?? (following ? "following" : "for-you")}${ranked ? " ranked" : ""}`,
      limit,
      after,
      items: postsIn,
      ask: async (cursor) => {
        const answer = await (following ? readFollowing(cursor, ranked) : api.call("home-timeline", { body: variables("HomeTimeline", { ...asked(cursor), tag: tab?.id ?? null, topicIds: null, deviceStatus: null }) }));
        keepFeedback(answer);
        return answer;
      },
    });
    const again = `${BIN} feed${name === "For you" ? "" : ` --tab ${JSON.stringify(name)}`}${ranked ? " --ranked" : ""}${shape}${limitAgain(limit)}`;
    return postsView({
      name: "posts",
      noun: "post",
      view: view(`Home, tab ${name}`, following && !ranked ? "newest first, a reply below the post it answers" : "in the order X chose for this moment"),
      rows: chosen(await postLines(read.rows, full), fields),
      after,
      next: read.next,
      emptyScope: `in the tab ${name}`,
      page: `${X}/home`,
      tabs: homeTabs(name),
      open: OPEN_POST,
      moreCommand: again,
      extra: { ...reading(read), ...(await looked(parsed, read.rows)) },
      help: [`Run \`${again}\` again to refresh${following ? "" : ": X sends new posts each time"}`, `Run \`${BIN} feed not-interested <id>\` when the user wants fewer posts like one of them`],
    });
  },
};

const feed: Group = { name: "feed", summary: "Read and refresh the tabs of Home: For you, Following and every pinned tab", subcommands: { list: read, tabs, "not-interested": notInterested }, fallback: "list" };
export default feed;

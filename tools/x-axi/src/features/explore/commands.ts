import { cursorView, dict, dicts, fail, flagBool, flagString, head, pageFlags, pagePaging, str, usage, view, type Command, type Dict, type Group, type Output, type Parsed, type Surroundings } from "axi-site-kit";
import { OPEN_POST, tabRow, X } from "../../around.ts";
import { authorOf, decode, handle, shell, tally, when } from "../../format.ts";
import { variables } from "../../graphql.ts";
import { looked } from "../../look.ts";
import { pick } from "../../names.ts";
import { limitAgain } from "../../place.ts";
import { chosen, LINK_NOTE, postLines, postsView, shapeFlags, shapeOf } from "../../post-list.ts";
import { brief } from "../../post.ts";
import { entriesIn, postsIn, promotedIn, timeline, unwrapPost, type Entry } from "../../timeline.ts";
import { site } from "../../site.ts";
import { reading, walk } from "../../walk.ts";
import { api } from "./api.ts";

/** Explore: the trends of each tab, the posts below them, the news stories and one story with its text and posts. */
const BIN = "x-axi";
const MAX = 1000;

interface Tab {
  id: string;
  name: string;
  timelineId: string;
}
/** The tabs as X lists them today, and the content of the first, which comes with them. */
async function tabsOf(): Promise<{ tabs: Tab[]; first: unknown }> {
  const body = dict(dict(dict(await api.call("explore-page", { body: variables("explorePageQuery") })).explore_page).page_body);
  return { tabs: dicts(body.timelines).map((tab) => ({ id: str(dict(tab.scribe_config).section), name: str(tab.label_text), timelineId: str(dict(tab.timeline).id) })), first: body.initial_timeline };
}
const readTab = (timelineId: string, cursor: string | null): Promise<unknown> => api.call("explore-tab", { body: variables("genericTimelineQuery", { timelineId, count: 20, cursor }) });
const TAB = { name: "tab", type: "string", value: "<name>", desc: "A tab of Explore; without it the first one. Today: Explore, Trending, News, Sports; the output names those X has now" } as const;
async function chosenTab(parsed: Parsed): Promise<{ tab: Tab; tabs: Tab[]; first?: unknown }> {
  const { tabs, first } = await tabsOf();
  const given = flagString(parsed, "tab");
  const tab = given === undefined ? tabs[0] : pick(tabs, given, "tab of Explore", `${BIN} explore`);
  if (!tab) return fail(site.errorCode, "X's Explore page names no tabs any more", [`Run \`${BIN} discover\``]);
  return { tab, tabs, ...(tab === tabs[0] ? { first } : {}) };
}

const around = (tabs: Tab[], here: Tab): Surroundings => ({ page: `${X}/explore/tabs/${here.id.replaceAll("-", "_")}`, tabs: tabRow(here.name, tabs.map((tab) => [tab.name, `${BIN} explore --tab ${shell(tab.name)}`])) });

/** `5,594 posts`: the number alone. */
const counted = (text: string): string => text.replace(/\s*posts?$/i, "") || "-";
const storyId = (entry: Entry): string => /trending\/(\d+)/.exec(str(dict(entry.content.url).url))?.[1] ?? "";
/** The words that X searches for when the trend is clicked. */
function searched(url: unknown, name: string): string {
  const query = /[?&]query=([^&]*)/.exec(str(dict(url).url))?.[1];
  return query === undefined ? name : new URLSearchParams(`q=${query}`).get("q") || name;
}
const beside = ({ content }: Entry): string => dicts(content.grouped_trends).map((one) => decode(str(one.name))).join(", ");
function trendRow({ content }: Entry): Dict {
  const name = decode(str(content.name));
  const meta = dict(content.trend_metadata);
  return { trend: name, about: str(meta.domain_context) || "-", posts: counted(str(meta.meta_description)), search: searched(content.url, name) };
}

const trends: Command = {
  spec: {
    path: "explore trends",
    screen: "list",
    summary: "Show what people on X talk about now: the trends of a tab of Explore, and the news stories on it",
    flags: [TAB],
    notes: ["`search` is what X searches for when the trend is clicked; `posts` is X's own rounded number, \"-\" where it gives none", "The trends are those of the place in the settings of the account"],
    examples: [`${BIN} explore`, `${BIN} explore --tab Trending`],
  },
  run: async (parsed) => {
    const { tab, tabs, first } = await chosenTab(parsed);
    const page = timeline(first ?? (await readTab(tab.timelineId, null)));
    const entries = entriesIn(page).map(({ entry }) => entry);
    const found = entries.filter((entry) => entry.type === "TimelineTrend" && !entry.promoted);
    const stories = found.filter((entry) => storyId(entry));
    const plain = found.filter((entry) => !storyId(entry));
    // X puts a few trends below another one that they belong to: only then there is a column for them.
    const grouped = plain.some(beside);
    const rows = plain.map((entry): Output => ({ ...trendRow(entry), ...(grouped ? { with: beside(entry) || "-" } : {}) }) as Output);
    const [posts, promoted] = [postsIn(page).length, promotedIn(page)];
    return {
      ...head(view(`Explore, tab ${tab.name}`, "in the order of the page"), around(tabs, tab)),
      ...(promoted ? { advertising_left_out: promoted } : {}),
      // X draws the results of matches on its server and sends the drawing.
      ...(entries.some((entry) => entry.type === "TimelineFrame") ? { not_shown: "a strip of match results, which X sends as a drawing: see x.com/explore" } : {}),
      ...(rows.length || stories.length ? { open: [...(rows.length ? [`a trend \`${BIN} search posts "<search>"\``] : []), ...(stories.length ? [`a story \`${BIN} explore story <id>\``] : [])].join(", ") } : {}),
      trends: rows.length ? rows : `0 trends in the tab ${tab.name}`,
      ...(stories.length ? { stories: stories.map((entry) => ({ id: storyId(entry), title: decode(str(entry.content.name)), about: str(dict(entry.content.social_context).text) || "-" })) } : {}),
      help: [
        ...(posts ? [`Run \`${BIN} explore posts${tab === tabs[0] ? "" : ` --tab ${shell(tab.name)}`}\` for the posts below the trends`] : []),
        `Run \`${BIN} explore news\` for the news stories of today`,
      ],
    };
  },
};

const posts: Command = {
  spec: { path: "explore posts", screen: "list", summary: "Read the posts that X puts below the trends of a tab of Explore", flags: [TAB, ...shapeFlags(), ...pageFlags("5 to 20 posts")], notes: ["Only some tabs have posts", LINK_NOTE], examples: [`${BIN} explore posts --limit 20`] },
  run: async (parsed) => {
    const { limit, after } = pagePaging(parsed, MAX);
    const { full, fields, again } = shapeOf(parsed);
    const { tab, tabs } = await chosenTab(parsed);
    const read = await walk({ list: `explore ${tab.id}`, limit, after, items: postsIn, ask: (cursor) => readTab(tab.timelineId, cursor) });
    return postsView({ ...around(tabs, tab), open: OPEN_POST, name: "posts", noun: "post", view: view(`posts in Explore, tab ${tab.name}`, "in the order X chose for this moment"), rows: chosen(await postLines(read.rows, full), fields), after, next: read.next, emptyScope: `in the tab ${tab.name}`, moreCommand: `${BIN} explore posts${tab === tabs[0] ? "" : ` --tab ${shell(tab.name)}`}${again}${limitAgain(limit)}`, extra: { ...reading(read), ...(await looked(parsed, read.rows)) }, help: read.rows.length ? [] : [`Run \`${BIN} explore --tab ${shell(tab.name)}\` for the trends of this tab`] });
  },
};

const news: Command = {
  spec: { path: "explore news", screen: "list", summary: "List the news stories of today that X's Grok wrote from posts", flags: [{ name: "limit", type: "int", desc: "Only the first so many (without it: all 20)" }], notes: ["X gives 20 and nothing below them"], examples: [`${BIN} explore news`, `${BIN} explore news --limit 5`] },
  run: async (parsed) => {
    const { limit } = pagePaging(parsed, 20);
    // The two values are constants of X's own page.
    const answer = dict(await api.call("explore-news", { body: variables("ExploreNewsFeed", { restId: "Top Stories", limit: 20 }) }));
    const stories = dicts(dict(dict(answer.story_topic).stories).items).map((item) => dict(dict(item.trend_results).result)).filter((story) => str(story.rest_id));
    const rows = stories.map((story) => ({ id: str(story.rest_id), title: decode(str(dict(story.core).name)), category: str(dict(story.core).category) || "-", began: when(dict(story.core).created_at_ms) }));
    return cursorView({ page: `${X}/explore/tabs/news`, open: `${BIN} explore story <id>`, name: "stories", noun: "news item", view: view("news stories of today", "in X's own order"), rows: rows.slice(0, limit), total: rows.length, ...(limit !== undefined && limit < rows.length ? { extra: { showing: `rows 1 to ${limit} of ${rows.length}: --limit cut the rest` } } : {}), emptyScope: "on X's news page" });
  },
};

/** A post inside the text of a story. */
function inText(holder: unknown): string {
  const results = dict(dict(holder).post_results);
  const post = unwrapPost(results.result);
  return post ? `[post ${str(post.rest_id)} by ${handle(authorOf(post))}: ${brief(post, 200)}]` : `[post ${str(results.rest_id) || "?"}, which X does not show]`;
}
const partOf = (section: Dict): string[] => {
  const content = dict(section.content);
  if (content.__typename === "TextBlock") return [decode(str(content.textContent))];
  return [...(content.postContent ? [content.postContent] : []), ...dicts(content.carouselContent)].map(inText);
};

const STORY = { name: "story", desc: "The story's id, as `explore` and `explore news` print it, or its link", required: true };
const story: Command = {
  spec: {
    path: "explore story",
    screen: "list",
    summary: "Read a news story: summary, whole text, related stories, and the posts about it",
    positionals: [STORY],
    flags: [{ name: "latest", type: "boolean", desc: "The newest posts about it instead of X's choice" }, ...shapeFlags(), ...pageFlags("20 posts")],
    notes: ["The text is written by Grok, X's AI, from posts: check it against the posts before you rely on it", LINK_NOTE],
    examples: [`${BIN} explore story 1000000000000000501`, `${BIN} explore story 1000000000000000501 --latest --limit 40`],
  },
  run: async (parsed) => {
    const given = (parsed.positionals[0] ?? "").trim();
    const id = /^(?:.*\/trending\/)?(\d{5,25})(?:$|[/?#])/.exec(given)?.[1] ?? usage(`'${given}' is not a story: give its id`, [`Run \`${BIN} explore news\` for the stories of today`]);
    const { limit, after } = pagePaging(parsed, MAX);
    const { full, fields, again } = shapeOf(parsed);
    const label = flagBool(parsed, "latest") ? "Latest" : "Top";
    const [about, article] = await Promise.all([api.call("explore-story", { body: variables("AiTrendById", { trendId: id }) }), after === undefined ? api.call("explore-article", { body: variables("AiTrendByRestId", { id }) }) : undefined]);
    const trend = dict(dict(dict(about).ai_trend_by_rest_id).result);
    const core = dict(trend.core);
    if (!str(core.name)) return fail("NOT_FOUND", `X has no story ${id}`, [`Run \`${BIN} explore news\` for the stories of today`]);
    const page = dict(trend.page);
    const holder = dict(dicts(page.post_timelines).find((one) => one.label === label)?.post_timeline);
    // The first page of posts comes with the story; the pages below are asked for by the id of its timeline.
    const read = await walk({ list: `story ${id} ${label}`, limit, after, items: postsIn, ask: async (cursor) => (cursor === null ? holder : readTab(str(holder.id), cursor)) });
    const long = dict(dict(dict(dict(article).ai_trend_by_rest_id).result).deepsearch_news_articles);
    const text = dicts(long.sections).flatMap(partOf).filter(Boolean).join("\n\n");
    const related = dicts(trend.related_stories).map((one) => dict(dict(one.trend_results).result)).filter((one) => str(one.rest_id) && str(one.rest_id) !== id);
    return postsView({
      name: "posts",
      noun: "post",
      view: view(`posts about the story ${id}, tab ${label}`, label === "Latest" ? "newest first" : "in X's own order"),
      rows: chosen(await postLines(read.rows, full), fields),
      after,
      next: read.next,
      emptyScope: "about it",
      page: `${X}/i/trending/${id}`,
      tabs: tabRow(label, [["Top", `${BIN} explore story ${id}`], ["Latest", `${BIN} explore story ${id} --latest`]]),
      open: OPEN_POST,
      moreCommand: `${BIN} explore story ${id}${label === "Latest" ? " --latest" : ""}${again}${limitAgain(limit)}`,
      extra: {
        // Below the first page the reader has the text already.
        ...(after === undefined
          ? {
              story: {
                id,
                title: decode(str(core.name)),
                url: `https://x.com/i/trending/${id}`,
                category: str(core.category) || "-",
                began: when(core.created_at_ms),
                updated: when(page.last_updated_at_ms),
                posts_about_it: tally(trend.post_count),
                written_by: `Grok, X's AI. ${str(page.disclaimer)}`.trim(),
                summary: decode(str(core.summary)) || "-",
                text: text || "X has no longer text for this story",
                ...(related.length ? { related: related.map((one) => ({ id: str(one.rest_id), title: decode(str(dict(one.core).name)), posts: tally(one.post_count) })) } : {}),
              },
            }
          : {}),
        ...reading(read),
        ...(await looked(parsed, read.rows)),
      },
      help: [...(related.length ? [`Run \`${BIN} explore story <id>\` for a related story`] : [])],
    });
  },
};

const explore: Group = { name: "explore", summary: "See the trends and news stories of X, with their posts", subcommands: { trends, posts, news, story }, fallback: "trends" };
export default explore;

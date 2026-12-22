import {
  defineWrite,
  dict,
  dicts,
  expectRequires,
  fail,
  flagString,
  head,
  listView,
  moves,
  num,
  paging,
  pagingFlags,
  plural,
  preview,
  str,
  strings,
  usage,
  view,
  type Command,
  type Dict,
  type Group,
  type Output,
  type Parsed,
  type State,
} from "axi-site-kit";
import { api as siteApi } from "../../api.ts";
import { classFolders, folderWords } from "../../folders.ts";
import { classTabs, classUrl, marked, opensPost } from "../../around.ts";
import { toWords } from "../../audience.ts";
import { inClass, readClassPage } from "../../class-page.ts";
import { draftAudience, draftSummary, draftType, isScheduled, savedDrafts, toGroup } from "../../drafts.ts";
import { inSpan, SPAN_FLAGS, spanArgs, spanOf, spanWords } from "../../dates.ts";
import { FEED_PAGE, isPost, readFeed, shownRows, sortLabel, sortName, SORTS, wholeFeed, type FeedRead } from "../../feed.ts";
import { ACTIVITY, dates, headingOf, marks, startOf, viewerFor, type Viewer } from "../../feed-item.ts";
import { factsOf, keptSort } from "../../known.ts";
import { BIN, CLASS_FLAG, classOf, htmlText, postRef, when } from "../../piazza.ts";
import { labelOf } from "../../post.ts";
import { site } from "../../site.ts";
import { api } from "./api.ts";

/**
 * The class feed (the left column of Q&A) and the class landing ("Class at a Glance").
 *
 * - Reading the feed, a filter, a folder or a search changes nothing on the site: no request of
 *   this group opens a post (opening one is `content.get`, which marks it read: the post-read group).
 * - The page orders and groups the feed by the account's saved sort (`USER.config.feed.sort` of
 *   any of its pages; the site itself neither applies nor tells it, seen live). `feed list` takes it
 *   from what the last page said (src/known.ts) unless `--sort` is given; `feed sort` saves another. The two activity orders are sorted by the page itself, by the number of
 *   entries in each post's log, over the whole feed (the site answers them in date order).
 * - Headings are the site's `bucket_name` as the page prints it ("Last week" is shown "Last Week").
 */

// ---------------------------------------------------------------------------------------------
// Words of the page

/**
 * What narrows the feed: flag value (the page's words), the heading the page shows, and what the page sends.
 * The entries of its Filters menu (each compared with the live page, 2026-12-22), and `unanswered`, which is
 * no entry of the menu but the card "unanswered questions" of the class landing. The landing's card
 * "unanswered followups" opens the menu's Unresolved.
 */
const FILTERS: Record<string, { label: string; params: Dict }> = {
  unread: { label: "Unread Posts", params: { unread: 1, hidden: "both" } },
  updated: { label: "Updated Posts", params: { updated: 1 } },
  unanswered: { label: "Unanswered Questions", params: { unanswered: 1, hidden: "both" } },
  unresolved: { label: "Unresolved Followups", params: { unresolved: 1 } },
  "due-for-answer": { label: "Posts due for answer", params: { due: 1, hidden: "both" } },
  following: { label: "Posts I Follow", params: { following: 1 } },
  archived: { label: "Posts I Archived", params: { hidden: 1 } },
  "reading-list": { label: "Reading List", params: { "must-reads": 1 } },
  "my-public-posts": { label: "My Public Posts", params: { my_posts: 1 } },
  "instructor-posts": { label: "Instructor Posts", params: { instructors: 1 } },
  "hide-group-posts": { label: "Hide Group Posts", params: { hide_group_posts: 1 } },
};

const SORT_FLAG = { name: "sort", type: "string" as const, value: "<order>", choices: Object.keys(SORTS), desc: "Order for this read only: newest (Date - Newest), oldest, updated (Last Updated), most-activity, least-activity; default: the account's saved order (`feed sort` saves one)" };

// ---------------------------------------------------------------------------------------------
// The account's feed preferences

interface Prefs {
  sort: string;
  descriptions: boolean;
  helperIcons: boolean;
  followupCount: boolean;
  tooltips: boolean;
}

/** The feed options as the page reads them from `USER.config` (a stat with a dot is nested: `feed.icons` is `config.feed.icons`). */
function prefsOf(config: Dict): Prefs {
  const feed = dict(config.feed);
  return {
    sort: str(feed.sort) || "date_desc",
    descriptions: str(config.feed_details, "yes") !== "no",
    helperIcons: feed.icons === undefined || num(feed.icons) !== 0,
    followupCount: num(feed.followup_count) === 1,
    tooltips: !config.no_tips,
  };
}

const prefs = async (nid: string): Promise<Prefs> => prefsOf(dict((await readClassPage(nid)).user.config));

// ---------------------------------------------------------------------------------------------
// Feed items

/** The snippet as the page shows it: a search highlight (bold as **...**) or the start of the post, on one line. */
function snippet(item: Dict): string {
  const highlighted = str(item.highlighted_snipet);
  // A word that is bold in the post and matched by the search is bold once.
  return highlighted ? preview(htmlText(highlighted.replace(/___bold_start___/g, "**").replace(/___bold_end___/g, "**").replace(/\*{4}/g, "**")), 160) : startOf(item);
}

/** The label the page puts on the class's "Search for Teammates!" post: how many requests are open (the feed's own count). */
const teammates = (item: Dict, open: number): string => (open > 0 && str(item.subject).includes("Search for Teammates!") ? (open === 1 ? "1 Open Teammate Search" : `${open} Open Teammate Searches`) : "");

function row(item: Dict, viewer: Viewer, heading: string, openSearches = 0): Output {
  return {
    id: `@${num(item.nr)}`,
    heading,
    type: str(item.type),
    subject: preview(htmlText(str(item.subject)), 120),
    marks: [marks(item, viewer), teammates(item, openSearches)].filter((one) => one && one !== "-").join("; ") || "-",
    ...dates(item),
    snippet: snippet(item),
  };
}

// ---------------------------------------------------------------------------------------------
// What stands beside the feed on the page

/** How many folders `tabs` names before it leaves the rest to `feed folders`. */
const FOLDERS_NAMED = 25;

/** The Filters menu, the folder bar and the search box: `beside` for a view that is none of them (search results, the Drafts bin), `folders` when the answer brought them (the first page of the feed does). */
function feedTabs(parsed: Parsed, here: { filter?: string | undefined; folder?: string | undefined; beside?: boolean }, folders: string[] = []): string {
  const c = inClass(parsed);
  const names = folders.map((name) => folderWords([name]));
  const bar = names.length
    ? `folders ${marked(names.slice(0, FOLDERS_NAMED), here.folder)}${names.length > FOLDERS_NAMED ? ` and ${names.length - FOLDERS_NAMED} more (\`${BIN} feed folders${c}\`)` : ""}: \`${BIN} feed --folder <folder>${c}\``
    : `folders${here.folder ? ` ${here.folder} (this one)` : ""}: \`${BIN} feed folders${c}\``;
  const whole = here.filter || here.folder || here.beside ? `All Posts: \`${BIN} feed${c}\`` : "All Posts (this one)";
  const q = `${BIN} feed${c}`;
  return [
    classTabs(parsed, "Q&A", (factsOf(classOf(parsed).value)?.role ?? 0) > 0),
    `other classes: \`${BIN} account classes\``,
    `every file of the class: \`${BIN} files${c}\``,
    whole,
    `by time: \`${q} --since <date or age> --until <date or age>\``,
    `orders ${Object.keys(SORTS).join(", ")}: \`${q} --sort <order>\``,
    `filters ${marked(Object.keys(FILTERS), here.filter)}: \`${BIN} feed --filter <filter>${c}\``,
    bar,
    `search: \`${BIN} feed search <text>${c}\``,
  ].join("; ");
}

// ---------------------------------------------------------------------------------------------
// Reads

/** The order of this read: `--sort`, else the one the account saved, as a page of the last day said it (`--fresh` asks). */
async function sortFor(parsed: Parsed, nid: string): Promise<string> {
  const given = flagString(parsed, "sort");
  if (given) return (SORTS[given] as { val: string }).val;
  return keptSort() ?? (await readClassPage(nid)).sort;
}

/** The folder a reader names, as the site writes it. A group's posts stand under a folder named after the group, which the class's own list leaves out. */
const feedFolder = async (nid: string, text: string): Promise<string> => (await classFolders(nid, [text], undefined, (page) => page.groups.map((one) => one.name)))[0] as string;

/** The time a list is by: the last change in Last Updated, else the post's own date. */
const timeOf = (item: Dict, sort: string): number => (sort === "updated_desc" && num(item.m) ? num(item.m) : Date.parse(str(item.updated)));

/** The feed's rows for this read. The site gives the saved order's rows at once when it is the usual one; it is asked again only when it is another. */
async function feedFor(parsed: Parsed, nid: string, atLeast: number, enough: (rows: Dict[], sort: string) => boolean): Promise<FeedRead> {
  const read = (order: string): Promise<FeedRead> => (ACTIVITY[order] ? wholeFeed(nid, order) : readFeed(nid, order, atLeast, (rows) => enough(rows, order)));
  const known = flagString(parsed, "sort") ?? keptSort();
  if (known !== undefined) return read(await sortFor(parsed, nid));
  const first = read("date_desc");
  // Its failure is reported where it is awaited, not while the saved order is still being read.
  first.catch(() => undefined);
  const sort = await sortFor(parsed, nid);
  return sort === "date_desc" ? first : read(sort);
}

const list: Command = {
  spec: {
    path: "feed list",
    screen: "list",
    summary: "The class feed as the page shows it: posts under their headings (Pinned, Today, Last Week, Week m/d - m/d), with unread, private, Instr, answer and followup marks; one filter or one folder, a span of time, or the posts around one post",
    flags: [
      CLASS_FLAG,
      { name: "filter", type: "string", value: "<name>", choices: Object.keys(FILTERS), desc: "One filter of the page: unread, updated, unanswered (the landing's card), unresolved, due-for-answer, following, archived, reading-list, my-public-posts, instructor-posts, hide-group-posts" },
      { name: "folder", type: "string", value: "<folder>", desc: "Only the posts of this folder (`feed folders` lists them; a subfolder is parent/child)" },
      ...SPAN_FLAGS,
      { name: "around", type: "string", value: "<post>", desc: "The posts around this one (@59, 59, its id), as the feed lists them: --limit rows, half above and half below it (default 11)" },
      SORT_FLAG,
      ...pagingFlags(30),
    ],
    examples: [`${BIN} feed`, `${BIN} feed --filter unread --since 2d`, `${BIN} feed --folder exam --sort oldest`, `${BIN} feed --since 2026-12-01 --until 2026-12-07`, `${BIN} feed --around 59`],
    notes: [
      "Reading the feed marks nothing read",
      "Without --sort the order is the one the account saved in the page (`feed options` shows it), as a page of the last day said it; --fresh asks again",
      "--since and --until go by the date the page lists a post under; in the order Last Updated by its last change",
    ],
  },
  run: async (parsed) => {
    const nid = classOf(parsed).value;
    const { limit: rowsAsked, offset: offsetAsked } = paging(parsed, 500);
    const filterName = flagString(parsed, "filter");
    const wanted = flagString(parsed, "folder")?.trim();
    const aroundText = flagString(parsed, "around");
    const around = aroundText === undefined ? undefined : postRef(aroundText);
    const span = spanOf(parsed);
    if (filterName && wanted) usage("the page applies one filter or one folder, not both", [`Run \`${BIN} feed --filter ${filterName}\` or \`${BIN} feed --folder ${wanted}\``]);
    if (wanted === "") usage("--folder is empty: name the folder", [`Run \`${BIN} feed folders${inClass(parsed)}\` for the folders`]);
    if (around !== undefined && (filterName || wanted || span || offsetAsked)) usage("--around shows the neighbours in the whole feed: it takes no filter, folder, span or offset", [`Run \`${BIN} feed --around ${around}${inClass(parsed)}\``]);
    const limit = around !== undefined && rowsAsked === 30 ? 11 : rowsAsked;
    const folder = wanted === undefined ? undefined : await feedFolder(nid, wanted);
    const folderName = folder === undefined ? "" : folderWords([folder]);
    const filter = filterName ? FILTERS[filterName] : undefined;
    const given = flagString(parsed, "sort");
    const base = `${BIN} feed${filterName ? ` --filter ${filterName}` : ""}${folder ? ` --folder ${JSON.stringify(folderName)}` : ""}${spanArgs(parsed)}${given ? ` --sort ${given}` : ""}${limit === 30 || around !== undefined ? "" : ` --limit ${limit}`}${inClass(parsed)}`;

    let feed: FeedRead;
    if (filter || folder) {
      const sort = await sortFor(parsed, nid);
      const params: Dict = filter ? { ...filter.params } : { folder: 1, filter_folder: folder };
      const answer = dict(await siteApi.call("posts-filter", { body: { nid, sort, ...params } }));
      feed = { sort, rows: dicts(answer.feed), more: answer.more === true, answer };
    } else {
      feed = await feedFor(parsed, nid, offsetAsked + limit, (rows, sort) => {
        if (around !== undefined) return rows.slice(0, -limit).some((item) => isPost(item, around));
        const last = rows.at(-1);
        // Newest first, the posts below one from before the span are from before it too; any other order needs them all.
        return !span || (last !== undefined && span.since !== undefined && (sort === "date_desc" || sort === "updated_desc") && timeOf(last, sort) < span.since);
      });
    }
    const { sort } = feed;
    const all = (await shownRows(feed, nid)).filter(({ item }) => inSpan(timeOf(item, sort), span));
    let offset = offsetAsked;
    if (around !== undefined) {
      const at = all.findIndex(({ item }) => isPost(item, around));
      if (at < 0) fail("NOT_FOUND", `${labelOf(around)} is not in the feed of class ${nid}: it is archived, merged, deleted, or was never there`, [`Run \`${BIN} feed --filter archived${inClass(parsed)}\` for the posts this account archived`]);
      offset = Math.max(0, Math.min(at - Math.floor((limit - 1) / 2), all.length - limit));
    }
    // A span that ended inside what was read holds all its posts, although the feed goes on below it.
    const complete = !feed.more || (span !== undefined && !filter && !folder);
    const total = complete ? all.length : undefined;
    const shown = all.slice(offset, offset + limit);
    const viewer = await viewerFor(shown.map(({ item }) => item), nid);
    const searches = num(feed.answer.no_open_teammate_search);
    const what = `${filter ? filter.label : folder ? `folder ${folderName}` : "All Posts"} of class ${nid}${span ? `, ${spanWords(span)}` : ""}${around === undefined ? "" : `, around ${labelOf(around)}`}`;
    const saved = filter || folder ? [] : Object.values(dict(feed.answer.drafts)).map(dict);
    const scheduled = saved.filter(isScheduled).length;
    const extra: Output = {};
    if (saved.length > scheduled) extra.drafts = `${plural(saved.length - scheduled, "saved draft")} above the feed: run \`${BIN} feed drafts${inClass(parsed)}\``;
    if (scheduled) extra.scheduled = `${plural(scheduled, "scheduled post")} above the feed: run \`${BIN} instr-posting scheduled${inClass(parsed)}\``;
    const out = listView({
      name: "posts",
      noun: "post",
      view: view(what, sortLabel(sort)),
      rows: shown.map(({ item, heading }) => row(item, viewer, heading, searches)),
      total,
      offset,
      limit: around === undefined ? limit : 30,
      emptyScope: `${filter ? `in ${filter.label}` : folder ? `in folder ${folderName}` : "in the feed"} of class ${nid}${span ? `, ${spanWords(span)}` : ""}`,
      page: classUrl(nid),
      tabs: feedTabs(parsed, { filter: filterName, folder: folder && folderName }, strings(dict(feed.answer.tags).instructor)),
      open: opensPost(parsed),
      moreCommand: base,
      extra,
    });
    // The site gives no total; it says only that posts follow the ones it sent.
    if (total === undefined && shown.length) out.count = `${shown.length} of more than ${all.length} posts (the site sends ${FEED_PAGE} at a time and gives no total)`;
    return out;
  },
};

const search: Command = {
  spec: {
    path: "feed search",
    screen: "list",
    summary: "Search the posts of the class by text, as the page's Search posts box does: the results under their headings, with the matching words in **bold**",
    positionals: [{ name: "text", desc: "What to search for (several words are one search)", required: true, variadic: true }],
    flags: [CLASS_FLAG, ...SPAN_FLAGS, ...pagingFlags(30)],
    examples: [`${BIN} feed search quiz`, `${BIN} feed search "final exam" --since 2w --limit 10`],
    notes: ["Searching marks nothing read", "The site orders the results by itself: it answers every order the page can send with the same list"],
    renamed: { "--sort": "the site gives search results in one order of its own, whatever order is asked for" },
  },
  run: async (parsed) => {
    const nid = classOf(parsed).value;
    const query = parsed.positionals.join(" ").trim();
    if (!query) usage("`feed search` needs the text to search for", [`Run \`${BIN} feed search <text>\``]);
    const { limit, offset } = paging(parsed, 500);
    const span = spanOf(parsed);
    const answer = dicts(await api.call("feed-search", { body: { nid, sort: "date_desc", query } }));
    const found = answer.filter((item) => inSpan(timeOf(item, ""), span));
    const shown = found.slice(offset, offset + limit);
    const viewer = await viewerFor(shown, nid);
    return listView({
      name: "posts",
      noun: "post",
      view: view(`search of class ${nid} for '${query}'${span ? `, ${spanWords(span)}` : ""}`, "in the order of the site"),
      rows: shown.map((item) => row(item, viewer, headingOf(item, "", viewer))),
      total: found.length,
      offset,
      limit,
      emptyScope: `match '${query}' in class ${nid}${span ? `, ${spanWords(span)}` : ""}`,
      moreCommand: `${BIN} feed search ${JSON.stringify(query)}${spanArgs(parsed)}${limit === 30 ? "" : ` --limit ${limit}`}${inClass(parsed)}`,
      page: classUrl(nid),
      tabs: feedTabs(parsed, { beside: true }),
      open: opensPost(parsed),
      extra: { results: span ? `${plural(answer.length, "result")}, ${found.length} of them in this span` : plural(found.length, "result") },
    });
  },
};

const folders: Command = {
  spec: {
    path: "feed folders",
    screen: "list",
    summary: "The folder bar of the class: every folder in the page's order, with how many unread posts it holds (the number the page puts on a folder)",
    flags: [CLASS_FLAG],
    examples: [`${BIN} feed folders`, `${BIN} feed folders --class <id>`],
  },
  run: async (parsed) => {
    const nid = classOf(parsed).value;
    // The folders come with the first page of the feed; one row of the feed is the cheapest answer that carries them.
    const answer = dict(await siteApi.call("feed-rows", { body: { nid, sort: "date_desc", offset: 0, limit: 1 } }));
    expectRequires(site, "feed-rows: the folders of the first page", answer, ["tags.instructor[]:string"]);
    const tags = dict(answer.tags);
    const unread = dict(tags.instructor_count);
    const names = strings(tags.instructor);
    return listView({
      name: "folders",
      noun: "folder",
      view: view(`folders of class ${nid}`, "in the order of the folder bar"),
      page: classUrl(nid),
      open: `${BIN} feed --folder <id>${inClass(parsed)}`,
      rows: names.map((name) => ({ id: folderWords([name]), unread: num(unread[name]) })),
      total: names.length,
      offset: 0,
      emptyScope: `in class ${nid}`,
    });
  },
};

const drafts: Command = {
  spec: {
    path: "feed drafts",
    screen: "list",
    summary: "The Drafts bucket at the top of the feed: the account's saved post drafts in this class",
    flags: [CLASS_FLAG, { name: "full", type: "boolean", desc: "Print the drafts' texts whole instead of their first 120 characters" }],
    examples: [`${BIN} feed drafts`, `${BIN} feed drafts --class <id> --full`],
  },
  run: async (parsed) => {
    const nid = classOf(parsed).value;
    const full = parsed.flags.full === true;
    const all = await savedDrafts(nid);
    const saved = all.filter(({ draft }) => !isScheduled(draft));
    const scheduled = all.length - saved.length;
    // A draft holds its group's id; the name is on the class page.
    const groups = saved.some(({ draft }) => toGroup(draft)) ? (await readClassPage(nid)).groups : [];
    const rows = saved.map(({ id, draft }) => ({
      id,
      type: draftType(draft),
      summary: preview(draftSummary(draft), 120),
      to: toWords(draftAudience(draft, nid, groups)),
      folders: folderWords(draft.folders) || "-",
      details: full ? htmlText(draft.content) : preview(htmlText(draft.content), 120),
      saved: when(draft.created_at),
    }));
    return listView({
      name: "drafts",
      noun: "draft",
      view: view(`saved drafts in class ${nid}`, "newest first"),
      rows,
      total: rows.length,
      offset: 0,
      emptyScope: `saved in class ${nid} (the page shows no Drafts bucket)`,
      page: classUrl(nid),
      tabs: feedTabs(parsed, { beside: true }),
      open: `nothing: the page opens a draft in its New Post form, to post it (\`${BIN} post-write create --draft <id>${inClass(parsed)}\`) or to delete it (\`${BIN} post-write draft-delete <id>${inClass(parsed)}\`); --full prints its text here`,
      help: [
        ...(scheduled ? [`Run \`${BIN} instr-posting scheduled${inClass(parsed)}\` for the ${plural(scheduled, "scheduled post")} of the Scheduled bin`] : []),
      ],
    });
  },
};

const options: Command = {
  spec: {
    path: "feed options",
    screen: "item",
    summary: "The feed's saved view options (Show Descriptions, Show Helper Icons, Show Followup Count, Show Tooltips) and the saved sort order; they hold for every class of the account",
    flags: [CLASS_FLAG],
    examples: [`${BIN} feed options`],
  },
  run: async (parsed) => {
    const nid = classOf(parsed).value;
    const saved = await prefs(nid);
    const onOff = (value: boolean): string => (value ? "on" : "off");
    const c = inClass(parsed);
    return {
      ...head(view("feed options of the account", "as the Feed options menu lists them"), { page: classUrl(nid) }),
      sort: `${sortLabel(saved.sort)} (${sortName(saved.sort)})`,
      options: [
        { option: "descriptions", page: "Show Descriptions", state: onOff(saved.descriptions) },
        { option: "helper-icons", page: "Show Helper Icons", state: onOff(saved.helperIcons) },
        { option: "followup-count", page: "Show Followup Count", state: onOff(saved.followupCount) },
        { option: "tooltips", page: "Show Tooltips", state: onOff(saved.tooltips) },
      ],
      ...moves([
        { action: `Sort options: save another order (${marked(Object.keys(SORTS), sortName(saved.sort))})`, command: `${BIN} feed sort <order>${c}` },
        ...[
          { name: "descriptions", on: saved.descriptions },
          { name: "helper-icons", on: saved.helperIcons },
          { name: "followup-count", on: saved.followupCount },
          { name: "tooltips", on: saved.tooltips },
        ].map(({ name, on }) => ({ action: `turn ${name} ${on ? "off" : "on"}`, command: `${BIN} feed set-option ${name} ${on ? "off" : "on"}${c}` })),
        { action: "Mark All Read (there is no undo)", command: `${BIN} feed mark-all-read${c}` },
      ]),
    };
  },
};

// ---------------------------------------------------------------------------------------------
// Class at a Glance

/** "Avg. Response" as the page writes it. */
function responseTime(secs: unknown): string {
  if (secs === null || secs === undefined || secs === "") return "N/A";
  const s = num(secs);
  if (s === 0) return "1 sec";
  if (s < 60) return `${s} sec`;
  if (s < 3600) return `${Math.round(s / 60)} min`;
  if (s < 432e3) return `${Math.round(s / 3600)} hr`;
  return `${Math.round(s / 86400)} days`;
}

/** "License Status" as the page words it, from the class's `licensing`. */
function licence(network: Dict): string {
  const l = dict(network.licensing);
  const how = dict(l.how);
  if (how.old_class || l.hide_contribution) return "license not needed";
  if (l.type === "k12" || how.is_k12) return "K-12/Waived";
  if (l.type === "non_class" || how.invalid_term) return "non-class";
  if (l.licensed_by_instructor) return how.school_license && how.school_license_last ? `active instructor license until the end of ${str(how.school_license_last)}` : "active instructor license";
  if (l.type === "donation") return "contribution-supported";
  if (how.small_class) return "not needed (25 students or less)";
  if (l.license_expired) return "contribution-supported";
  if (l.license_required) return `pending instructor license (${num(l.days_to_expire)} day${num(l.days_to_expire) > 1 ? "s" : ""} left)`;
  return "license not required";
}

const glance: Command = {
  spec: {
    path: "feed glance",
    screen: "item",
    summary: "Class at a Glance, the class landing: what needs attention (unread posts, unanswered questions and followups), total posts and contributions, students enrolled, license status, instructor and student responses, people online",
    flags: [CLASS_FLAG],
    examples: [`${BIN} feed glance`, `${BIN} feed glance --class <id>`],
    notes: ["Reading it marks nothing read"],
  },
  run: async (parsed) => {
    const nid = classOf(parsed).value;
    // The feed's answer carries the people online and, in a class of up to 170 posts, every unread one; the page counts them there too.
    const [page, stats, feed] = await Promise.all([readClassPage(nid), api.call("feed-class-stats", { body: { nid } }).then(dict), readFeed(nid, "date_desc")]);
    const unread = feed.more ? dicts(dict(await siteApi.call("posts-filter", { body: { nid, sort: "date_desc", unread: 1, hidden: "both" } })).feed) : feed.rows;
    const { network, config, instructor } = page;
    const unreadCount = unread.filter((item) => item.is_new === true).length;
    // The page's cards: the count and a fixed text ("1 unanswered followups" too), "No <text>" when there is none.
    const card = (n: number, text: string): Output => (n === 0 ? { state: "All caught up", what: `No ${text}` } : { state: "Needs Attention", what: `${n} ${text}` });
    const attention = [card(unreadCount, "unread posts"), card(num(stats.unanswered_questions), "unanswered questions")];
    if (!config.disable_followup_resolve) attention.push(card(num(stats.unanswered_followups), "unanswered followups"));
    const enrolled = Math.max(0, num(network.user_count) - Object.keys(dict(network.prof_hash)).length);
    const out: Output = {
      ...head(view(`Class at a Glance of class ${nid}`), { page: classUrl(nid), tabs: classTabs(parsed, "Class at a Glance", instructor) }),
      class: `${str(network.course_number)}: ${str(network.name)}, ${str(network.term)}`.replace(/\s+/g, " "),
    };
    if (str(network.status) === "inactive") out.notice = config.inactive_private ? "This class has been made inactive. Only private posts to instructors will be allowed until an instructor reactivates the class." : "This class has been made inactive. No posts will be allowed until an instructor reactivates the class.";
    out.attention = attention;
    out.total_posts = num(stats.total_posts);
    out.total_contributions = num(stats.total_contributions);
    if (instructor) out.avg_response = responseTime(stats.response_time);
    out.students_enrolled = enrolled;
    out.license_status = licence(network);
    out.instructor_engagement = plural(num(stats.instructors_response), "instructor response");
    out.student_participation = plural(num(stats.students_response), "student response");
    out.online_now = typeof feed.answer.users === "number" ? plural(feed.answer.users, "person", "people") : "the site did not say";
    if (dict(network.licensing).show_contribution === true) out.contribution_prompt = "the page asks for a voluntary contribution to Piazza (the school has no Piazza license); nothing is paid by reading";
    if (config.summarize_folders) out.folder_summary = "offered for folders with more than 5 posts";
    const c = inClass(parsed);
    return {
      ...out,
      ...moves([
        ...(unreadCount ? [{ action: "open the unread posts", command: `${BIN} feed --filter unread${c}` }] : []),
        ...(num(stats.unanswered_questions) ? [{ action: "open the unanswered questions", command: `${BIN} feed --filter unanswered${c}` }] : []),
        ...(num(stats.unanswered_followups) ? [{ action: "open the unresolved followups", command: `${BIN} feed --filter unresolved${c}` }] : []),
        ...(config.summarize_folders ? [{ action: "read the Folder Summary of one folder", command: `${BIN} feed folder-summary <folder>${c}` }] : []),
        { action: "New Post", command: `${BIN} post-write create --type <question|note> --summary <text> --body <text> --folders <a,b>${c}` },
      ]),
    };
  },
};

const folderSummary: Command = {
  spec: {
    path: "feed folder-summary",
    screen: "item",
    summary: "The written summary of one folder's posts (Folder Summary on the class landing; offered only when the class has it on, for folders with more than 5 posts)",
    positionals: [{ name: "folder", desc: "The folder, as `feed folders` lists it", required: true }],
    flags: [CLASS_FLAG],
    examples: [`${BIN} feed folder-summary exam`],
  },
  run: async (parsed) => {
    const nid = classOf(parsed).value;
    const wanted = (parsed.positionals[0] as string).trim();
    // The class (does it offer summaries, which folders it has) and the page's own post count of each folder (it offers a summary above 5), at the same time.
    const [page, first] = await Promise.all([readClassPage(nid), siteApi.call("feed-rows", { body: { nid, sort: "date_desc", offset: 0, limit: 1 } }).then(dict)]);
    const { config } = page;
    const folder = (await classFolders(nid, [wanted]))[0] as string;
    const folderName = folderWords([folder]);
    const postCount = num(dict(dict(first.folder_data)[folder]).post_count);
    if (!config.summarize_folders) fail("FORBIDDEN", `class ${nid} does not offer folder summaries (the class landing shows no Folder Summary)`, [`Run \`${BIN} feed glance${inClass(parsed)}\` to see the class landing`]);
    if (postCount <= 5) fail("FORBIDDEN", `folder '${folderName}' has ${plural(postCount, "post")}; the page offers a summary only for folders with more than 5 posts`, [`Run \`${BIN} feed folders${inClass(parsed)}\` for the post counts`]);
    const summary = dict(await api.call("feed-folder-summary", { body: { nid, folder } }));
    const out: Output = { ...head(view(`Folder Summary of folder ${folderName} in class ${nid}`), { page: classUrl(nid) }), folder: folderName, posts: postCount, summary: htmlText(summary.text) || "(empty)" };
    if (summary.when !== undefined && summary.when !== null) out.summarized = when(summary.when);
    if (summary.stale === true) out.note = "Folder has changed since it was last summarized";
    return { ...out, ...moves([{ action: "open the folder's posts", command: `${BIN} feed --folder ${JSON.stringify(folderName)}${inClass(parsed)}` }]) };
  },
};

// ---------------------------------------------------------------------------------------------
// Writes

const sortCmd = defineWrite(api, {
  spec: {
    path: "feed sort",
    summary: "Save the order of the feed (the page's Sort options): newest, oldest, updated, most-activity or least-activity; it holds for every class of the account",
    positionals: [{ name: "order", desc: "newest (Date - Newest), oldest (Date - Oldest), updated (Last Updated), most-activity, least-activity", required: true }],
    flags: [CLASS_FLAG],
    examples: [`${BIN} feed sort oldest --dry-run`, `${BIN} feed sort newest`],
  },
  plan: async (parsed) => {
    const name = parsed.positionals[0] as string;
    const chosen = SORTS[name];
    if (!chosen) usage(`'${name}' is not a sort order of the page`, [`Use one of: ${Object.keys(SORTS).join(", ")}`]);
    const nid = classOf(parsed).value;
    return {
      target: "the saved feed order of the signed-in account (all classes)",
      effect: `the feed is ordered ${chosen.label}`,
      operation: "feed-pref-set",
      input: { body: { stat: "feed.sort", val: chosen.val } },
      done: `saved the feed order ${chosen.label}`,
      sets: { sort: chosen.label },
      read: async () => ({ sort: sortLabel((await prefs(nid)).sort) }),
      check: `${BIN} feed options`,
      help: [`Run \`${BIN} feed${inClass(parsed)}\` to see the feed in this order`],
    };
  },
});

const OPTIONS: Record<string, { page: string; on: { operation: "feed-pref-set" | "feed-pref-unset"; body: Dict }; off: { operation: "feed-pref-set" | "feed-pref-unset"; body: Dict }; state: (p: Prefs) => boolean }> = {
  descriptions: { page: "Show Descriptions", on: { operation: "feed-pref-set", body: { stat: "feed_details", val: "yes" } }, off: { operation: "feed-pref-set", body: { stat: "feed_details", val: "no" } }, state: (p) => p.descriptions },
  "helper-icons": { page: "Show Helper Icons", on: { operation: "feed-pref-set", body: { stat: "feed.icons", val: 1 } }, off: { operation: "feed-pref-set", body: { stat: "feed.icons", val: 0 } }, state: (p) => p.helperIcons },
  "followup-count": { page: "Show Followup Count", on: { operation: "feed-pref-set", body: { stat: "feed.followup_count", val: 1 } }, off: { operation: "feed-pref-set", body: { stat: "feed.followup_count", val: 0 } }, state: (p) => p.followupCount },
  tooltips: { page: "Show Tooltips", on: { operation: "feed-pref-unset", body: { stat: "no_tips" } }, off: { operation: "feed-pref-set", body: { stat: "no_tips", val: 1 } }, state: (p) => p.tooltips },
};

const setOption = defineWrite(api, {
  spec: {
    path: "feed set-option",
    summary: "Turn one feed view option on or off (the page's Feed options menu): descriptions, helper-icons, followup-count, tooltips; it holds for every class of the account",
    positionals: [
      { name: "option", desc: "descriptions (Show Descriptions), helper-icons (Show Helper Icons), followup-count (Show Followup Count), tooltips (Show Tooltips)", required: true },
      { name: "state", desc: "on or off", required: true },
    ],
    flags: [CLASS_FLAG],
    examples: [`${BIN} feed set-option descriptions off --dry-run`, `${BIN} feed set-option tooltips on`],
  },
  plan: async (parsed) => {
    const [name, state] = parsed.positionals as [string, string];
    const option = OPTIONS[name];
    if (!option) usage(`'${name}' is not a feed option of the page`, [`Use one of: ${Object.keys(OPTIONS).join(", ")}`]);
    if (state !== "on" && state !== "off") usage(`the state is on or off, not '${state}'`, [`Run \`${BIN} feed set-option ${name} on\``]);
    const nid = classOf(parsed).value;
    const send = state === "on" ? option.on : option.off;
    return {
      target: "the feed options of the signed-in account (all classes)",
      effect: `${option.page} is turned ${state}`,
      operation: send.operation,
      input: { body: send.body },
      done: `turned ${option.page} ${state}`,
      sets: { [name]: state },
      read: async (): Promise<State> => ({ [name]: option.state(await prefs(nid)) ? "on" : "off" }),
      check: `${BIN} feed options`,
    };
  },
});

const markAllRead = defineWrite(api, {
  spec: {
    path: "feed mark-all-read",
    summary: "Mark every post of the class read for this account (the page's Feed options, Mark All Read; the page asks \"Mark all posts as read?\" first). There is no undo",
    flags: [CLASS_FLAG],
    examples: [`${BIN} feed mark-all-read --class <id> --dry-run`, `${BIN} feed mark-all-read --class <id>`],
    notes: ["There is no way back: posts marked read this way can only be marked unread one by one"],
  },
  plan: async (parsed) => {
    const nid = classOf(parsed).value;
    const unreadNow = async (): Promise<State> => {
      const answer = dict(await siteApi.call("posts-filter", { body: { nid, sort: "date_desc", unread: 1, hidden: "both" } }));
      return { unread: plural(dicts(answer.feed).filter((item) => item.is_new === true).length, "unread post") };
    };
    return {
      target: `every post of class ${nid}, for the signed-in account`,
      effect: `every post of class ${nid} is marked read`,
      operation: "feed-mark-all",
      input: { body: { nid, read: "read" } },
      done: `marked every post of class ${nid} read`,
      sets: { unread: "0 unread posts" },
      read: unreadNow,
      check: `${BIN} feed --filter unread --class ${nid}`,
      help: [`Run \`${BIN} feed glance --class ${nid}\` for the class landing`],
    };
  },
});

const feed: Group = {
  name: "feed",
  summary: "The class feed and its landing: posts under their headings, filters, folders, search, paging, drafts, Class at a Glance; the feed's saved sort and view options; Mark All Read",
  subcommands: { list, search, folders, drafts, glance, options, "folder-summary": folderSummary, sort: sortCmd, "set-option": setOption, "mark-all-read": markAllRead },
  fallback: "list",
};

export default feed;

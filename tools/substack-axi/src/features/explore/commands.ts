import { dict, dicts, flagString, str, usage, view, type Dict, type Group } from "axi-site-kit";
import { BIN, HOME, postRow, pubKey, pubRow, short, who } from "../../format.ts";
import { defineList, repeat, tabRow } from "../../listing.ts";
import { api } from "./api.ts";

/** The leaderboards (`/leaderboard/<topic>/<ranking>`), and the publications and episodes Substack puts forward. */
const topics = async (): Promise<Dict[]> => dicts(await api.call("explore-topics"));
/** The page's words, and what the request calls them. */
const RANKINGS: Record<string, string> = { paid: "paid", rising: "trending", all: "all" };

const listTopics = defineList(
  { path: "explore topics", summary: "The topics that have a leaderboard", name: "topics", noun: "topic", per: "all of them", columns: ["name"], examples: [`${BIN} explore topics`] },
  async () => ({ list: "topics", view: view("topics with a leaderboard", "as the page orders them"), ask: async () => ({ rows: await topics() }), rows: (page) => dicts(page.rows).map((topic) => ({ id: str(topic.slug), name: str(topic.name) })), page: `${HOME}/leaderboard`, open: `${BIN} explore leaders --topic <id>`, command: `${BIN} explore topics` }),
);

const leaders = defineList(
  {
    path: "explore leaders",
    summary: "The leaderboard of a topic: the publications with the most paying readers, the rising ones, or all",
    name: "publications",
    noun: "publication",
    per: "25 publications",
    columns: ["rank", "name", "by", "about", "subscribers", "address"],
    flags: [
      { name: "topic", type: "string", value: "<topic>", desc: "A topic as `explore topics` names it (default: for-you)" },
      { name: "ranking", type: "string", value: "<ranking>", desc: "paid (default), rising or all", choices: Object.keys(RANKINGS) },
    ],
    examples: [`${BIN} explore`, `${BIN} explore leaders --topic technology --ranking rising`],
  },
  async (parsed, full) => {
    const given = (flagString(parsed, "topic") ?? "for-you").toLowerCase();
    const ranking = flagString(parsed, "ranking") ?? "paid";
    const all = given === "for-you" ? [] : await topics();
    const topic = given === "for-you" ? { id: "for-you", slug: "for-you", name: "For You" } : (all.find((one) => [str(one.slug), str(one.name).toLowerCase(), str(one.id)].includes(given)) ?? usage(`Substack has no topic '${given}'`, [`Topics: ${all.map((one) => str(one.slug)).join(", ")}`]));
    return {
      list: `leaders ${str(topic.id)} ${ranking}`,
      view: view(`leaderboard of ${str(topic.name)}, ${ranking}`, "first place first"),
      ask: async (page) => ({ ...dict(await api.call("explore-leaders", { path: { id: str(topic.id), ranking: RANKINGS[ranking] as string }, query: { page: page ?? "0" } })), at: Number(page ?? 0) }),
      rows: (page) => dicts(page.items).map((item, i) => ({ rank: Number(page.at) * 25 + i + 1, ...pubRow({ author: item.user, ...dict(item.publication) }, full), by: dict(item.user).id ? who(dict(item.user)) : pubRow(dict(item.publication)).by })),
      next: (page) => (page.more ? String(Number(page.at) + 1) : undefined),
      page: `${HOME}/leaderboard/${str(topic.slug)}/${ranking}`,
      tabs: tabRow(ranking, Object.keys(RANKINGS).map((name) => [name, `explore leaders --topic ${str(topic.slug)} --ranking ${name}`])),
      open: `${BIN} pub view <id>`,
      command: `${BIN} explore leaders${repeat(parsed, ["topic", "ranking"])}`,
    };
  },
);

const recommended = defineList(
  { path: "explore recommended", summary: "Publications Substack recommends to you", name: "publications", noun: "publication", per: "all of them", columns: ["name", "by", "about", "address"], examples: [`${BIN} explore recommended`] },
  async (_parsed, full) => ({
    list: "recommended",
    view: view("publications Substack recommends to you", "as the page orders them"),
    ask: async () => {
      const answer = await api.call("explore-recommended");
      return Array.isArray(answer) ? { rows: answer } : { rows: Object.values(dict(answer)).find(Array.isArray) ?? [] };
    },
    rows: (page) => dicts(page.rows).map((one) => pubRow(dict(one.publication ?? one.recommendedPublication ?? one), full)),
    page: `${HOME}/explore`,
    open: `${BIN} pub view <id>`,
    command: `${BIN} explore recommended`,
  }),
);

const listen = defineList(
  { path: "explore listen", summary: "Episodes, films and shows Substack puts forward", name: "episodes", noun: "episode", per: "all of them", columns: ["shelf", "in", "by", "at", "title", "kind", "for"], examples: [`${BIN} explore listen`] },
  async (_parsed, full) => ({
    list: "listen",
    view: view("what there is to listen to and to watch", "by the page's shelves"),
    ask: () => api.call("explore-listen"),
    rows: (page) =>
      dicts(page.items).flatMap((item) => [
        ...dicts(item.posts ?? item.items).map((one) => {
          const post = dict(one.post ?? one);
          const publication = dict(one.publication ?? post.publication ?? dicts(item.publications).find((pub) => pub.id === post.publication_id));
          return post.id ? { shelf: str(item.title, "-"), ...postRow(post, publication, full), in: pubKey(publication) } : undefined;
        }),
        // A shelf of whole shows: a row opens the publication.
        ...dicts(item.shows).map((one) => {
          const show = dict(one.podcast);
          const publication = dict(one.publication);
          return { id: pubKey(publication), shelf: str(item.title, "-"), in: pubKey(publication), by: str(show.byline) || str(show.publicationName), at: "-", title: short(`${str(show.title)}: ${str(show.description)}`, full), kind: "show", for: "-" };
        }),
      ]),
    page: `${HOME}/inbox/podcasts`,
    open: `\`${BIN} post view <id>\` for p-..., \`${BIN} pub view <id>\` for a show`,
    command: `${BIN} explore listen`,
  }),
);

const explore: Group = { name: "explore", summary: "Leaderboards by topic, and what Substack recommends", subcommands: { leaders, topics: listTopics, recommended, listen }, fallback: "leaders" };
export default explore;

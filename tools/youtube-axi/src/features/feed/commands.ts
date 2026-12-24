import { fail, flagString, str, usage, view, type Command, type Dict, type Group } from "axi-site-kit";
import { browse, screen } from "../../api.ts";
import { defineChange } from "../../change.ts";
import { byToken } from "../../feedback.ts";
import { BIN, OPEN_ANY } from "../../format.ts";
import { all, first, said } from "../../items.ts";
import { kept, quoted } from "../../kept.ts";
import { repeat } from "../../listing.ts";
import { videoRef, VIDEO } from "../../refs.ts";
import { bar, defineScreen } from "../../screens.ts";
import { site } from "../../site.ts";
import { api } from "./api.ts";

/** The words above the home page, each a home page of its own. */
const topicsOf = (answer: Dict): Array<[name: string, token: string]> =>
  [...all(answer, "chipCloudChipRenderer")].flatMap((chip) => {
    const token = str(first(chip.navigationEndpoint, "continuationCommand")?.token);
    return token ? [[said(chip.text), token] as [string, string]] : [];
  });

const home = defineScreen(
  {
    path: "feed home",
    summary: "The home page: what YouTube picks for you",
    noun: "video",
    per: "about 30 to 40 videos",
    columns: ["kind", "title", "by", "channel", "length", "views", "when", "watched"],
    more: ["note", "section"],
    flags: [{ name: "topic", type: "string", value: "<name>", desc: "One of the topics above the page, as `topics` lists them" }],
    notes: ["YouTube makes this page anew each time: the same video may not come again"],
    examples: [`${BIN} feed`, `${BIN} feed home --topic Music --limit 60`],
  },
  async (parsed) => {
    const topic = flagString(parsed, "topic");
    let top: Dict | undefined;
    return {
      list: `feed home ${topic ?? ""}`,
      view: view(topic ? `home page, topic ${topic}` : "home page", "as YouTube picks"),
      ask: async (cursor) => {
        const answer = await screen({ browseId: "FEwhat_to_watch" }, cursor);
        if (cursor) return answer;
        top = answer;
        if (!topic) return answer;
        const topics = topicsOf(answer);
        const token = topics.find(([name]) => name.toLowerCase() === topic.toLowerCase())?.[1];
        return token ? browse({ continuation: token }) : usage(`the home page has no topic '${topic}' now`, [`Topics: ${topics.map(([name]) => name).join(", ")}`]);
      },
      page: `${site.origin}/`,
      tabs: bar("Home"),
      open: OPEN_ANY,
      command: `${BIN} feed home${repeat(parsed, ["topic"])}`,
      shelf: "feed",
      extra: () => (top ? { topics: topicsOf(top).map(([name]) => name).join(", ") || "none" } : {}),
      help: [`Not for you: \`${BIN} feed not-interested <id>\` or \`${BIN} feed hide-channel <id>\``],
    };
  },
);
const subscriptions = defineScreen(
  {
    path: "feed subscriptions",
    summary: "New videos of the channels you follow, newest first",
    per: "about 100 videos",
    columns: ["kind", "title", "by", "channel", "length", "views", "when", "watched"],
    more: ["note", "section"],
    examples: [`${BIN} feed subscriptions --limit 30`],
  },
  async () => ({
    list: "feed subscriptions",
    view: view("videos of the channels you follow", "newest first, Shorts in a row of their own"),
    ask: (cursor) => screen({ browseId: "FEsubscriptions" }, cursor),
    page: `${site.origin}/feed/subscriptions`,
    tabs: bar("Subscriptions"),
    open: OPEN_ANY,
    command: `${BIN} feed subscriptions`,
    shelf: "feed",
  }),
);

/** The menu of a row on the home page. YouTube gives what it needs only with the row, so the row has to be printed before. */
const choice = (path: string, label: string, summary: string, says: string): Command =>
  defineChange(api, {
    spec: { path: `feed ${path}`, summary, positionals: [VIDEO], notes: [`The video has to come from \`${BIN} feed\` of the last day: YouTube gives the choice only together with the row`], examples: [`${BIN} feed ${path} dQw4w9WgXcQ`] },
    noDiff: "YouTube shows nowhere what it was told; its answer says whether it took it",
    plan: async (parsed) => {
      const id = videoRef(parsed.positionals[0]);
      const token = kept("feed", id)[label] ?? fail("NOT_FOUND", `video ${id} was in no home page printed here within the last day, or its menu does not offer '${label}'`, [`Run \`${BIN} feed\` and take an \`id\` from there`]);
      return { target: `video ${quoted(id)} on your home page`, effect: says, ...byToken("feedback", [token], { [path]: "yes" }), done: says, help: [`Undo: \`${BIN} feed undo ${id}\``] };
    },
  });
const undo = defineChange(api, {
  spec: { path: "feed undo", summary: "Take back `not-interested` and `hide-channel` for a video", positionals: [VIDEO], examples: [`${BIN} feed undo dQw4w9WgXcQ`] },
  noDiff: "YouTube shows nowhere what it was told; its answer says whether it took it",
  plan: async (parsed) => {
    const id = videoRef(parsed.positionals[0]);
    const tokens = Object.entries(kept("feed", id)).filter(([label]) => label.startsWith("undo ")).map(([, token]) => token);
    if (!tokens.length) fail("NOT_FOUND", `nothing to take back for video ${id}: its row was not printed here within the last day`, [`On the page: https://myactivity.google.com/`]);
    return { target: `video ${quoted(id)} on your home page`, effect: "YouTube forgets what it was told about it", ...byToken("feedback", tokens, { taken_back: "yes" }), done: "taken back" };
  },
});

const feed: Group = {
  name: "feed",
  summary: "The home page and the new videos of the channels you follow",
  subcommands: {
    home,
    subscriptions,
    "not-interested": choice("not-interested", "Not interested", "Tell YouTube that a video of the home page does not interest you", "YouTube shows less like this video"),
    "hide-channel": choice("hide-channel", "Don't recommend channel", "Tell YouTube to recommend nothing more of a video's channel", "YouTube recommends nothing more of its channel"),
    undo,
  },
  fallback: "home",
};
export default feed;

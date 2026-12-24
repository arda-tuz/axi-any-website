import { fail, str, view, type Command, type Dict, type Group } from "axi-site-kit";
import { screen } from "../../api.ts";
import { defineChange } from "../../change.ts";
import { byToken } from "../../feedback.ts";
import { BIN, OPEN_ANY } from "../../format.ts";
import { all, first, itemsIn, said } from "../../items.ts";
import { keep, kept, tokensOf, quoted, remember } from "../../kept.ts";
import { word } from "../../listing.ts";
import { VIDEO, videoRef } from "../../refs.ts";
import { bar, defineScreen } from "../../screens.ts";
import { site } from "../../site.ts";
import { api } from "./api.ts";

const REMOVE = "Remove from watch history";
const columns = ["kind", "title", "by", "channel", "length", "views", "watched", "section"];
const list = defineScreen(
  {
    path: "history list",
    summary: "What you watched, newest first",
    per: "about 100 to 200 videos",
    columns,
    more: ["note", "text"],
    notes: ["`section` is the day, `watched` how far you got. Reading a video here does not enter it into the history"],
    examples: [`${BIN} history`, `${BIN} history list --limit 500`],
  },
  async () => ({
    list: "history",
    view: view("your watch history", "newest first; Shorts of a day stand together"),
    ask: (cursor) => screen({ browseId: "FEhistory" }, cursor),
    page: `${site.origin}/feed/history`,
    tabs: bar("History"),
    open: OPEN_ANY,
    command: `${BIN} history list`,
    shelf: "history",
    help: [`Search it: \`${BIN} history search "<words>"\`; take one out: \`${BIN} history remove <id>\``],
  }),
);
const search = defineScreen(
  { path: "history search", summary: "Search what you watched", per: "all that YouTube finds", columns, more: ["note", "text"], positionals: [{ name: "words", desc: "Words of the title or the channel", required: true }], notes: ["YouTube finds by meaning too, so a row need not hold the words"], examples: [`${BIN} history search "rust async"`] },
  async (parsed) => {
    const words = parsed.positionals[0] as string;
    return {
      list: `history search ${words}`,
      view: view(`your watch history, search for '${words}'`, "newest first"),
      ask: (cursor) => screen({ browseId: "FEhistory", query: words }, cursor),
      page: `${site.origin}/feed/history?query=${encodeURIComponent(words)}`,
      tabs: bar("History"),
      open: OPEN_ANY,
      command: `${BIN} history search ${word(words)}`,
      shelf: "history",
      emptyScope: `in your watch history for '${words}'`,
    };
  },
);

const PARTS = 5;
/** The token that takes a video out: from the last list that was printed here, else from the first parts of the history. */
async function tokenOf(id: string): Promise<string> {
  const known = kept("history", id)[REMOVE];
  if (known) return known;
  let cursor: string | undefined;
  for (let part = 0; part < PARTS; part++) {
    const { items, next } = itemsIn(await screen({ browseId: "FEhistory" }, cursor));
    keep("history", items);
    remember(items);
    const token = tokensOf(items.find((item) => item.id === id)?.menu ?? {})[REMOVE];
    if (token) return token;
    if (!next) break;
    cursor = next;
  }
  return fail("NOT_FOUND", `video ${id} is not among the newest of your history`, [`Look for it by its title: \`${BIN} history search "<words>"\`, then run this again`]);
}
const remove = defineChange(api, {
  spec: { path: "history remove", summary: "Take a video out of the watch history", positionals: [VIDEO], notes: ["YouTube gives no way back for it but watching again"], examples: [`${BIN} history remove dQw4w9WgXcQ`] },
  noDiff: `YouTube shows the change a moment later; look with \`${BIN} history search\``,
  plan: async (parsed) => {
    const id = videoRef(parsed.positionals[0]);
    const token = await tokenOf(id);
    return { target: `video ${quoted(id)} in your watch history`, effect: "it is taken out", ...byToken("history-change", [token], { in_history: "no" }), done: "taken out of the history", check: `${BIN} history list --limit 20` };
  },
});

const SETTLED = 4000;
/** The buttons beside the history: YouTube shows only the one that changes something. */
const button = (path: string, label: string, summary: string, state: [name: string, value: string], notes: string[] = []): Command =>
  defineChange(api, {
    spec: { path: `history ${path}`, summary, notes, examples: [`${BIN} history ${path}`] },
    noDiff: "YouTube's answer says whether it took it; the history's page shows the button for the opposite then",
    plan: async () => {
      const look = async (): Promise<{ token: string; other: boolean }> => {
        const buttons = [...all(await screen({ browseId: "FEhistory" }, undefined), "buttonRenderer")];
        const one = buttons.find((each) => said(each.text) === label && first(each, "feedbackEndpoint"));
        return { token: str(first(one, "feedbackEndpoint")?.feedbackToken), other: buttons.some((each: Dict) => /^(Pause|Turn on) watch history$/.test(said(each.text))) };
      };
      let { token, other } = await look();
      if (!token && other && path !== "clear") {
        // For some seconds after a change the page still shows the state before it: "it is so already" needs a second look.
        await new Promise((done) => setTimeout(done, SETTLED));
        ({ token, other } = await look());
      }
      if (!token && (path === "clear" || !other)) fail("NOT_FOUND", `the history's page has no button '${label}' now`);
      return {
        target: "the watch history of your account",
        effect: summary,
        ...byToken("history-change", [token], { [state[0]]: state[1] }),
        first: { [state[0]]: token ? (path === "clear" ? "no" : state[1] === "yes" ? "no" : "yes") : state[1] },
        noop: () => (token ? undefined : `${state[0]} already: ${state[1]}`),
        done: `${state[0]}: ${state[1]}`,
        ...(path === "clear" ? {} : { help: [`Undo: \`${BIN} history ${path === "pause" ? "resume" : "pause"}\``] }),
      };
    },
  });

const history: Group = {
  name: "history",
  summary: "What you watched: read, search, take out, pause",
  subcommands: {
    list,
    search,
    remove,
    pause: button("pause", "Pause watch history", "Stop keeping what you watch", ["kept", "no"]),
    resume: button("resume", "Turn on watch history", "Keep again what you watch", ["kept", "yes"]),
    clear: button("clear", "Clear all watch history", "Delete the whole watch history of the account", ["videos in the history", "0"], ["There is no way back"]),
  },
  fallback: "list",
};
export default history;

import { defineApi, page, rest, type Dict } from "axi-site-kit";
import { tokenJars } from "./kept.ts";
import { site } from "./site.ts";

/** What the page says about itself with every request. Texts come in English, whatever the account's language, because counts and times are read from them. */
export const CONTEXT = {
  // The days of the history ("Today") are cut by the clock of this computer, as in the page: without it they are cut in California.
  client: { clientName: "WEB", clientVersion: "2.20261222.00.00", hl: "en", gl: "TR", timeZone: Intl.DateTimeFormat().resolvedOptions().timeZone, utcOffsetMinutes: -new Date().getTimezoneOffset() },
  /** After a change: only a copy of YouTube's data that knows it may answer (`heed` in `kept.ts`). */
  get request() {
    const consistencyTokenJars = tokenJars();
    return consistencyTokenJars && { consistencyTokenJars };
  },
};
/** YouTube has one kind of request: a name, and what it is about in the body. Reads are POST too. */
export const tube = (name: string, options: Parameters<typeof rest>[2] = {}) =>
  rest("POST", `/youtubei/v1/${name}`, { write: false, ...options, fixed: { query: { prettyPrint: "false" }, body: { context: CONTEXT } } });

/** The requests several groups share. */
export const operations = {
  "account-menu": tube("account/account_menu", { summary: "who is signed in" }),
  "page-home": page("/", { summary: "the start page: which account of the browser it shows" }),
  browse: tube("browse", { summary: "a screen by its id (`browseId`), or its next part (`continuation`)" }),
  next: tube("next", { summary: "what stands around a video, or the next part of its comments" }),
  player: tube("player", { requires: ["playabilityStatus.status:string"], summary: "a video's facts, subtitles and preview pictures" }),
  panel: tube("get_panel", { summary: "a window of the page: `PAadd_to_playlist` (which playlists hold a video), `PAmodern_transcript_view` (its words)" }),
  // The name of a channel almost never goes to another channel.
  resolve: tube("navigation/resolve_url", { cache: 86_400, summary: "what an address of the page leads to" }),
};
export const api = defineApi(site, operations);

type Id = keyof typeof operations;
export const ask = async (id: Id, body: Dict): Promise<Dict> => (await api.call(id, { body })) as Dict;
export const browse = (body: Dict): Promise<Dict> => ask("browse", body);
/** The first part of a screen, or the part behind a cursor. */
export const screen = (body: Dict, cursor: string | null | undefined): Promise<Dict> => browse(cursor ? { continuation: cursor } : body);

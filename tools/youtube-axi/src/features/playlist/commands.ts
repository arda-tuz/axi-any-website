import { dict, dicts, fail, flagList, flagString, isDict, list as listOf, mapLimit, plural, str, usage, view, type Command, type Dict, type Group } from "axi-site-kit";
import { ask, screen } from "../../api.ts";
import { defineChange, type ChangePlan } from "../../change.ts";
import { BIN, listPage, OPEN_VIDEO, watchPage, type Row } from "../../format.ts";
import { all, first, itemsIn, messagesIn, said, type Item } from "../../items.ts";
import { nameOf as titleOf, quoted, remember } from "../../kept.ts";
import { defineList } from "../../listing.ts";
import { savedIn } from "../../packed.ts";
import { notThere, PLAYLIST, playlistRef, VIDEO, videoRef } from "../../refs.ts";
import { bar, defineScreen } from "../../screens.ts";
import { site } from "../../site.ts";
import { facts, named } from "../../video.ts";
import { api } from "./api.ts";

const OPEN = `\`${BIN} playlist view <id>\``;
const PRIVACY = { private: "PRIVATE", unlisted: "UNLISTED", public: "PUBLIC" } as const;
const WHO = { name: "privacy", type: "string" as const, value: "private|unlisted|public", desc: "Who can see it" };
const privacyOf = (given: string | undefined): string | undefined => (given === undefined ? undefined : (PRIVACY[given as keyof typeof PRIVACY] ?? usage(`--privacy is private, unlisted or public, not '${given}'`)));

const list = defineScreen(
  {
    path: "playlist list",
    summary: "Your playlists and the ones you keep, watch later and liked videos among them",
    name: "playlists",
    noun: "playlist",
    per: "all of them",
    columns: ["title", "by", "when", "note"],
    more: ["channel", "kind"],
    examples: [`${BIN} playlist`, `${BIN} playlist list --all`],
  },
  async () => ({
    list: "playlists",
    view: view("your playlists", "the last changed first"),
    ask: (cursor) => screen({ browseId: "FEplaylist_aggregation" }, cursor),
    page: `${site.origin}/feed/playlists`,
    tabs: bar("Playlists"),
    open: OPEN,
    command: `${BIN} playlist list`,
    help: [`Make one: \`${BIN} playlist create "<title>"\`; which hold a video: \`${BIN} playlist with <video>\``],
  }),
);

/** What stands above the videos of a playlist, in either of the two forms YouTube uses. */
export function headOf(answer: Dict): { title: string; by: string; about: string; facts: string; videos: number | undefined; own: boolean } {
  const old = dict(dict(answer.header).playlistHeaderRenderer);
  const page = dict(dict(answer.header).pageHeaderRenderer);
  const meta = dict(dict(answer.metadata).playlistMetadataRenderer);
  const parts = [...all(page.content, "contentMetadataViewModel")].flatMap((one) => listOf(one.metadataRows)).flatMap((row) => listOf(dict(row).metadataParts)).map((part) => said(dict(part).text) || said(first(part, "avatarStackViewModel")?.text));
  const facts = (parts.length ? parts : [said(old.numVideosText), said(old.viewCountText), str(old.privacy).toLowerCase(), ...listOf(old.briefStats).map(said)]).filter(Boolean);
  const count = /^([\d,]+|no) (videos?|episodes?|lessons?)$/i;
  const number = facts.map((one) => count.exec(one)?.[1]).find(Boolean);
  return {
    title: said(old.title) || str(page.pageTitle) || str(meta.title),
    by: said(old.ownerText) || (facts.find((one) => one.startsWith("by ")) ?? "").slice(3),
    about: str(meta.description) || said(old.descriptionText),
    facts: [...new Set(facts.filter((one) => !one.startsWith("by ") && one !== "Playlist"))].join(", "),
    videos: number === undefined ? undefined : /no/i.test(number) ? 0 : Number(number.replace(/,/g, "")),
    own: old.isEditable === true || [...all(answer, "playlistEditEndpoint")].some((one) => listOf(one.actions).some((act) => dict(act).action === "ACTION_SET_PLAYLIST_NAME")),
  };
}
const nameOf = (id: string): string => ({ WL: "watch-later", LL: "liked" })[id] ?? id;
/** For a change: the name a person knows it by, when a list or an earlier command printed it. */
const inWords = (id: string): string => (nameOf(id) === id ? `playlist ${quoted(id)}` : `playlist ${nameOf(id)}`);
/** The first part of a playlist's page. */
const pageOf = async (id: string): Promise<Dict> => {
  const none = (): never => fail("NOT_FOUND", `there is no playlist ${id}, or it is private and not yours`, [`Yours: \`${BIN} playlist list\``, `Look for one: \`${BIN} search all "<words>" --type playlist\``]);
  const answer = await screen({ browseId: `VL${id}` }, undefined).catch(notThere(none));
  const about = headOf(answer);
  if (!about.title && messagesIn(answer).error) none();
  if (about.title) remember([{ id, title: about.title }]);
  return answer;
};
/** YouTube has two playlists for every account that are never edited or deleted, and other people have theirs. */
const ownOnly = (id: string, about: ReturnType<typeof headOf>): void => {
  if (!about.own && id !== "WL" && id !== "LL") fail("FORBIDDEN", `playlist ${id} "${about.title}" is ${about.by ? `by ${about.by}, ` : ""}not yours`, [`Yours: \`${BIN} playlist list\``]);
};

/**
 * A mix (`RD...`) is made for the reader and never ends. It has no page of its own: it stands beside a video, and goes on
 * around its last one.
 */
const MIX_PARTS = 10;
function mixOf(id: string): { ask: (cursor: string | null) => Promise<Dict>; top: Promise<{ title: string; begins: string }> } {
  const seen = new Set<string>();
  let parts = 0;
  const part = async (videoId?: string): Promise<{ title: string; begins: string; answer: Dict }> => {
    const held = dict(first(await ask("next", { playlistId: id, ...(videoId ? { videoId } : {}) }), "playlist")?.playlist);
    const videos = [...all(held.contents, "playlistPanelVideoRenderer")].filter((one) => !seen.has(str(one.videoId)));
    for (const one of videos) seen.add(str(one.videoId));
    const last = str(videos.at(-1)?.videoId);
    const goesOn = last && ++parts < MIX_PARTS;
    return { title: str(held.title), begins: str(videos[0]?.videoId), answer: { contents: videos.map((one) => ({ playlistPanelVideoRenderer: one })), ...(goesOn ? { continuationItemRenderer: { continuationCommand: { token: last } } } : {}) } };
  };
  // Named with its video, as the link on the page does, a mix comes with twice as many videos.
  const begin = part(/^RD([\w-]{11})$/.exec(id)?.[1]).then((one) => (one.begins ? one : fail("NOT_FOUND", `YouTube has no mix ${id}`, [`Mixes stand on the home page and beside a video: \`${BIN} feed home\`, \`${BIN} video related <video>\``])));
  return { top: begin, ask: async (cursor) => (cursor ? (await part(cursor)).answer : (await begin).answer) };
}

const open = defineScreen(
  {
    path: "playlist view",
    summary: "The videos of a playlist in its order, with what the page says about it",
    per: "100 videos",
    columns: ["title", "by", "channel", "length", "views", "when", "watched"],
    more: ["note", "kind", "entry"],
    positionals: [PLAYLIST],
    notes: ["`entry` tells two entries of the same video apart, for `playlist remove` and `playlist move`", "YouTube shows the newest 5000 liked videos, not more", "A mix (`RD...`) never ends and is made anew for every reader; `--all` stops after some 200 videos"],
    examples: [`${BIN} playlist view watch-later`, `${BIN} playlist view PLrAXtmErZgOeiKm4sgNOknGvNjby9efdf --all`],
  },
  async (parsed) => {
    const id = playlistRef(parsed.positionals[0]);
    if (id.startsWith("RD")) {
      const mix = mixOf(id);
      const { title, begins } = await mix.top;
      return { list: `mix ${id}`, view: view(`mix ${id}${title ? ` "${title}"` : ""}`, "as YouTube puts it together for you; it goes on without an end"), ask: mix.ask, page: `${watchPage(begins)}&list=${id}`, tabs: bar(""), open: OPEN_VIDEO, command: `${BIN} playlist view ${id}`, help: [`Keep some of them: \`${BIN} playlist create "<title>" --videos <ids>\``] };
    }
    const top = await pageOf(id);
    const about = headOf(top);
    const name = nameOf(id);
    return {
      list: `playlist ${id}`,
      view: view(`playlist ${name}${about.title ? ` "${about.title}"` : ""}`, "in its order"),
      ask: (cursor) => (cursor ? screen({}, cursor) : Promise.resolve(top)),
      // The same video can stand in a playlist more than once: the page shows it each time.
      same: (row) => (row.entry === "-" ? String(row.id) : String(row.entry)),
      total: () => about.videos,
      page: listPage(id),
      tabs: bar(id === "WL" ? "Watch later" : id === "LL" ? "Liked" : ""),
      open: OPEN_VIDEO,
      command: `${BIN} playlist view ${name}`,
      emptyScope: "in this playlist",
      extra: () => ({ ...(about.by ? { playlist_by: about.by } : {}), ...(about.facts ? { about: about.facts } : {}), ...(about.about ? { description: about.about } : {}) }),
      help: about.own && id !== "WL" && id !== "LL" ? [`Add: \`${BIN} playlist add ${name} <video>\`; take out: \`${BIN} playlist remove ${name} <video>\`; change it: \`${BIN} playlist edit ${name} --title "<title>"\``] : id === "WL" || id === "LL" ? [id === "WL" ? `Add: \`${BIN} playlist add watch-later <video>\`; take out: \`${BIN} playlist remove watch-later <video>\`` : `Take one out: \`${BIN} video unlike <video>\``] : [`Keep it among yours: \`${BIN} playlist save ${id}\``],
    };
  },
);

/** The page's window "Save to": all playlists with a tick at those that hold the video. */
const panel = async (video: string): Promise<Array<{ id: string; title: string; privacy: string; holds: boolean }>> => {
  const answer = await ask("panel", { panelId: "PAadd_to_playlist", params: savedIn(video) });
  return [...all(answer, "toggleableListItemViewModel")].flatMap((one) => {
    const item = dict(dict(one.defaultListItem).listItemViewModel);
    const id = str(first(one, "playlistEditEndpoint")?.playlistId);
    return id ? [{ id, title: said(item.title), privacy: said(item.subtitle).toLowerCase(), holds: Object.values(dict(one.initialState)).includes(true) || one.isToggled === true }] : [];
  });
};
const held = defineList(
  { path: "playlist with", summary: "Which of your playlists hold a video", name: "playlists", noun: "playlist", per: "all of them", columns: ["title", "privacy"], positionals: [VIDEO], examples: [`${BIN} playlist with jNQXAC9IVRw`] },
  async (parsed) => {
    const id = videoRef(parsed.positionals[0]);
    return {
      list: `playlist with ${id}`,
      view: view(`your playlists that hold video ${id}`),
      ask: async () => {
        const all_ = await panel(id);
        // "None" is only an answer for a video that exists.
        if (!all_.some((one) => one.holds) && !titleOf(id)) await named([id]);
        return { lists: all_ };
      },
      rows: (answer): Row[] => (answer.lists as Awaited<ReturnType<typeof panel>>).filter((one) => one.holds).map(({ id: list_, title, privacy }) => ({ id: nameOf(list_), title, privacy })),
      page: watchPage(id),
      open: OPEN,
      command: `${BIN} playlist with ${id}`,
      emptyScope: `that hold video ${id}`,
      extra: (answer) => ({ looked_in: plural((answer.lists as unknown[]).length, "playlist") }),
      help: [`Add it to one: \`${BIN} playlist add <playlist> ${id}\``],
    };
  },
);

const TAKEN = "STATUS_SUCCEEDED";
/** YouTube answers an edit with a word about the whole; what stands in the list is read from the page then. */
const edited = (answer: unknown): void => {
  const status = str(dict(answer).status);
  if (status !== TAKEN) fail("YOUTUBE_ERROR", `YouTube did not take the change: ${status || "no status"} ${messagesIn(answer).error}`.trim());
};
const edit = (id: string, actions: Dict[]): { operation: "playlist-edit"; input: { body: Dict } } => ({ operation: "playlist-edit", input: { body: { playlistId: id, actions } } });

const VIDEOS = { ...VIDEO, variadic: true };
/** What is wrong with a list of videos that YouTube refused as a whole. */
const badOnes = async (ids: string[]): Promise<string | undefined> => {
  const bad = (await mapLimit([...new Set(ids)], 6, async (id) => ((await facts(id).then(() => true, () => false)) ? [] : [id]))).flat();
  return bad.length ? `YouTube has no video ${bad.join(", ")}; it takes all or none, so nothing was put in` : undefined;
};
const add = defineChange(api, {
  spec: { path: "playlist add", summary: "Put videos into a playlist, watch later among them", positionals: [PLAYLIST, VIDEOS], notes: ["A video can stand in a playlist more than once; watch later takes it once", "YouTube takes all of them or none"], examples: [`${BIN} playlist add watch-later jNQXAC9IVRw`, `${BIN} playlist add PLrAXtmErZgOeiKm4sgNOknGvNjby9efdf jNQXAC9IVRw dQw4w9WgXcQ`] },
  noDiff: "YouTube's answer names every new entry; reading the list again would cost a second request",
  plan: async (parsed) => {
    const [given, ...videos] = parsed.positionals;
    const id = playlistRef(given);
    const ids = videos.map((one) => videoRef(one));
    const names = await named(ids);
    let entries_: string[] = [];
    const plan: ChangePlan = {
      target: inWords(id),
      effect: `${plural(ids.length, "video")} put in: ${names.join(", ")}`,
      ...edit(id, ids.map((addedVideoId) => ({ action: "ACTION_ADD_VIDEO", addedVideoId }))),
      whole: true,
      after: (answer) => {
        edited(answer);
        const made = dicts(dict(answer).playlistEditResults).map((one) => dict(one.playlistEditVideoAddedResultData)).filter((one) => one.videoId);
        entries_ = made.map((one) => str(one.setVideoId));
        const there = ids.filter((video) => !made.some((one) => one.videoId === video));
        if (!made.length) plan.nothing = `${plural(ids.length, "video")} in ${nameOf(id)} already: ${names.join(", ")}`;
        plan.done = `${plural(made.length, "video")} put into the playlist`;
        return { added: made.map((one) => quoted(str(one.videoId))).join(", "), entry: entries_.join(", "), ...(there.length ? { there_already: there.map(quoted).join(", ") } : {}) };
      },
      done: "",
      blame: () => badOnes(ids),
      check: `${BIN} playlist view ${nameOf(id)}`,
      // By the number of the new entry: the same video can have stood in the list before, and stays then.
      next: () => [`Undo: \`${BIN} playlist remove ${nameOf(id)} ${entries_.join(" ")}\``],
    };
    return plan;
  },
});

const ENTRY = /^[0-9A-F]{16}$/;
/** Every entry of a playlist, down to its end, or until all that is looked for was found. */
async function entries(id: string, enough: (items: Item[]) => boolean = () => false): Promise<{ items: Item[]; about: ReturnType<typeof headOf> }> {
  const top = await pageOf(id);
  const items: Item[] = [];
  for (let answer = top; ; ) {
    const { items: more, next } = itemsIn(answer);
    items.push(...more);
    if (!next || enough(items)) break;
    answer = await screen({}, next);
  }
  remember(items);
  return { items, about: headOf(top) };
}
const remove = defineChange(api, {
  spec: { path: "playlist remove", summary: "Take videos out of a playlist", positionals: [PLAYLIST, { name: "video", desc: "A video, or an `entry` of `playlist view --fields entry` when the same video stands there twice", required: true, variadic: true }], notes: ["A video is taken out everywhere it stands in the list; an `entry` only there", "The list is read first, because YouTube says \"removed\" of a video that was never in it"], examples: [`${BIN} playlist remove watch-later jNQXAC9IVRw`] },
  noDiff: "the list was read before, and YouTube's answer says that the entries are out; reading it again would cost more requests",
  plan: async (parsed) => {
    const [given, ...videos] = parsed.positionals;
    const id = playlistRef(given);
    if (id === "LL") usage("a liked video leaves the list with its like", [`Run \`${BIN} video unlike ${videos[0]}\``]);
    const asked = [...new Set(videos.map((one) => (ENTRY.test(one) ? one : videoRef(one))))];
    const { items, about } = await entries(id, (sofar) => asked.every((one) => ENTRY.test(one) && sofar.some((item) => item.entry === one)));
    ownOnly(id, about);
    const out = items.filter((item) => asked.includes(item.id) || asked.includes(item.entry));
    const missing = asked.filter((one) => !out.some((item) => item.id === one || item.entry === one));
    const byVideo = [...new Set(out.map((item) => item.id))];
    const words = byVideo.map((video) => {
      const places = out.filter((item) => item.id === video).length;
      return `${quoted(video)}${places > 1 ? ` (${places} times)` : ""}`;
    }).join(", ");
    const none = `${missing.map(quoted).join(", ")} ${missing.length === 1 ? "is" : "are"} not in ${nameOf(id)}`;
    return {
      target: inWords(id),
      effect: out.length ? `${plural(out.length, "entry", "entries")} taken out: ${words}${missing.length ? `; ${none}` : ""}` : `nothing: ${none}`,
      ...edit(id, out.map((item) => ({ action: "ACTION_REMOVE_VIDEO", setVideoId: item.entry }))),
      ...(out.length ? {} : { first: { taken_out: "nothing" }, noop: () => none }),
      whole: true,
      after: (answer) => {
        edited(answer);
        return { taken_out: words, ...(missing.length ? { not_in_it: missing.map(quoted).join(", ") } : {}) };
      },
      done: `${plural(out.length, "entry", "entries")} taken out of the playlist`,
      check: `${BIN} playlist view ${nameOf(id)}`,
      help: [`Undo: \`${BIN} playlist add ${nameOf(id)} ${out.map((item) => item.id).join(" ")}\` (they come to the end)`],
    };
  },
});
const spot = (given = ""): string => (ENTRY.test(given) ? given : videoRef(given));
const move = defineChange(api, {
  spec: { path: "playlist move", summary: "Move a video inside an own playlist", positionals: [PLAYLIST, VIDEO], flags: [{ name: "after", type: "string", value: "<video>", desc: "Right below this one; without it, to the top" }], examples: [`${BIN} playlist move PLrAXtmErZgOeiKm4sgNOknGvNjby9efdf jNQXAC9IVRw`] },
  plan: async (parsed) => {
    const id = playlistRef(parsed.positionals[0]);
    const { items: videos, about } = await entries(id);
    ownOnly(id, about);
    const find = (given: string): Item => videos.find((one) => one.id === given || one.entry === given) ?? fail("NOT_FOUND", `video ${quoted(given)} is not in ${inWords(id)}`, [`Run \`${BIN} playlist view ${nameOf(id)}\``]);
    const one = find(spot(parsed.positionals[1]));
    const after = flagString(parsed, "after");
    const above = after ? find(spot(after)) : undefined;
    const says = (list_: Item[]): string => {
      const at = list_.findIndex((each) => each.entry === one.entry);
      return at > 0 ? `below ${list_[at - 1]?.id}` : "at the top";
    };
    return {
      target: `video ${one.id} "${one.title}" in ${inWords(id)}`,
      effect: above ? `it stands below ${above.id}` : "it stands at the top",
      ...edit(id, [{ action: "ACTION_MOVE_VIDEO_AFTER", setVideoId: one.entry, ...(above ? { movedSetVideoIdPredecessor: above.entry } : {}) }]),
      sets: { stands: above ? `below ${above.id}` : "at the top" },
      first: { stands: says(videos) },
      noop: (now) => (now.stands === (above ? `below ${above.id}` : "at the top") ? "it stands there already" : undefined),
      read: async () => ({ stands: says((await entries(id)).items) }),
      settle: true,
      done: "moved",
      check: `${BIN} playlist view ${nameOf(id)}`,
    };
  },
});
const create = defineChange(api, {
  spec: {
    path: "playlist create",
    summary: "Make a playlist",
    positionals: [{ name: "title", desc: "Its title, at most 150 signs", required: true }],
    flags: [WHO, { name: "description", type: "string", value: "<text>", desc: "What it says about itself" }, { name: "videos", type: "list", value: "<ids>", desc: "Videos to begin with" }],
    notes: ["Without --privacy only you see it"],
    examples: [`${BIN} playlist create "Rust" --videos jNQXAC9IVRw,dQw4w9WgXcQ`],
  },
  noDiff: "it is new: there is nothing to compare with",
  plan: async (parsed) => {
    const title = titled(parsed.positionals[0] as string);
    const privacyStatus = privacyOf(flagString(parsed, "privacy")) ?? "PRIVATE";
    const videoIds = flagList(parsed, "videos").map((one) => videoRef(one));
    const description = flagString(parsed, "description");
    if (description !== undefined) without("description", description);
    const names = await named(videoIds);
    let made = "";
    return {
      target: `a new playlist "${title}"`,
      effect: `it is made, ${privacyStatus.toLowerCase()}, with ${plural(videoIds.length, "video")}${names.length ? `: ${names.join(", ")}` : ""}`,
      ...(description === undefined
        ? { operation: "playlist-create" as const, input: { body: { title, privacyStatus, videoIds } } }
        : {
            steps: [
              { says: "make the playlist", operation: "playlist-create", input: { body: { title, privacyStatus, videoIds } } },
              { says: "write its description", operation: "playlist-edit", input: { body: { playlistId: "<the new one>", actions: [{ action: "ACTION_SET_PLAYLIST_DESCRIPTION", playlistDescription: description }] } }, from: ([first_]: unknown[]) => ({ body: { playlistId: (made = str(dict(first_).playlistId)), actions: [{ action: "ACTION_SET_PLAYLIST_DESCRIPTION", playlistDescription: description }] } }) },
            ],
          }),
      after: (answer) => (made ||= str(dict(answer).playlistId), remember([{ id: made, title }]), { id: made, title, privacy: privacyStatus.toLowerCase(), videos: String(videoIds.length) }),
      // When only the description failed, the playlist is there: its id leads to it, YouTube's list shows it late.
      find: async () => (made ? { now: { id: made, title }, done: false } : fail("NOT_FOUND", "YouTube named no new playlist")),
      blame: () => badOnes(videoIds),
      whole: true,
      done: `made the playlist "${title}"`,
      next: (state) => [`Open it: \`${BIN} playlist view ${state.id}\``, `Undo: \`${BIN} playlist delete ${state.id}\``],
      check: `${BIN} playlist list`,
    };
  },
});
/** YouTube answers a text with `<` or `>` with "Sorry, something went wrong", and nothing more. */
const without = (what: string, text: string): string => (/[<>]/.test(text) ? usage(`YouTube takes no < and no > in the ${what} of a playlist`) : text);
const titled = (text: string): string => (text.trim() && text.length <= 150 ? without("title", text) : usage(text.trim() ? `a title has at most 150 signs, this one has ${text.length}` : "a playlist needs a title"));

/** The orders of the page's menu "Sort", by YouTube's number for each. */
const ORDERS = { manual: 0, "added-newest": 1, "added-oldest": 2, popular: 3, "published-newest": 4, "published-oldest": 5 };
/** Which order a playlist has now: the page marks it in its menu. */
const orderOf = (answer: Dict): string => {
  const chosen = [...all(answer, "sortFilterSubMenuRenderer")].flatMap((one) => dicts(one.subMenuItems)).find((one) => one.selected === true);
  const number = listOf(first(chosen, "playlistEditEndpoint")?.actions).map((act) => dict(act).playlistVideoOrder)[0];
  return Object.entries(ORDERS).find(([, value]) => value === number)?.[0] ?? "-";
};
const change = defineChange(api, {
  spec: {
    path: "playlist edit",
    summary: "Change the title, the description or who can see an own playlist",
    positionals: [PLAYLIST],
    flags: [{ name: "title", type: "string", value: "<text>", desc: "The new title" }, { name: "description", type: "string", value: "<text>", desc: "The new description; an empty text takes it away" }, WHO, { name: "order", type: "string", value: Object.keys(ORDERS).join("|"), desc: "How its videos are ordered; `playlist move` needs manual" }],
    notes: ["Watch later takes --order alone"],
    examples: [`${BIN} playlist edit PLrAXtmErZgOeiKm4sgNOknGvNjby9efdf --title "Coding" --privacy unlisted`],
  },
  plan: async (parsed) => {
    const id = playlistRef(parsed.positionals[0]);
    const [title, description, privacy] = [flagString(parsed, "title"), flagString(parsed, "description"), privacyOf(flagString(parsed, "privacy"))];
    const order = flagString(parsed, "order");
    if (title === undefined && description === undefined && privacy === undefined && order === undefined) usage("nothing to change: give --title, --description, --privacy or --order");
    if (order !== undefined && !(order in ORDERS)) usage(`--order is ${Object.keys(ORDERS).join(", ")}, not '${order}'`);
    if (title !== undefined) titled(title);
    if (description !== undefined) without("description", description);
    const top = await pageOf(id);
    ownOnly(id, headOf(top));
    const read = (answer: Dict): Record<string, string> => {
      const about = headOf(answer);
      return { title: about.title, description: about.about, privacy: /\b(private|unlisted|public)\b/i.exec(about.facts)?.[1]?.toLowerCase() ?? "public", ...(order === undefined ? {} : { order: orderOf(answer) }) };
    };
    const now = read(top);
    const sets = { ...(title === undefined ? {} : { title }), ...(description === undefined ? {} : { description }), ...(privacy === undefined ? {} : { privacy: privacy.toLowerCase() }), ...(order === undefined ? {} : { order }) };
    return {
      target: `playlist ${nameOf(id)} "${now.title}"`,
      effect: Object.entries(sets).map(([key, value]) => `${key} becomes '${value}'`).join(", "),
      ...edit(id, [
        ...(title === undefined ? [] : [{ action: "ACTION_SET_PLAYLIST_NAME", playlistName: title }]),
        ...(description === undefined ? [] : [{ action: "ACTION_SET_PLAYLIST_DESCRIPTION", playlistDescription: description }]),
        ...(privacy === undefined ? [] : [{ action: "ACTION_SET_PLAYLIST_PRIVACY", playlistPrivacy: privacy }]),
        ...(order === undefined ? [] : [{ action: "ACTION_SET_PLAYLIST_VIDEO_ORDER", playlistVideoOrder: ORDERS[order as keyof typeof ORDERS] }]),
      ]),
      sets,
      first: now,
      noop: (before) => (Object.entries(sets).every(([key, value]) => before[key] === value) ? "it is so already" : undefined),
      read: async () => read(await pageOf(id)),
      settle: true,
      done: "changed the playlist",
      check: `${BIN} playlist view ${nameOf(id)}`,
    };
  },
});
const drop = defineChange(api, {
  spec: { path: "playlist delete", summary: "Delete an own playlist", positionals: [PLAYLIST], notes: ["There is no way back; the videos themselves stay"], examples: [`${BIN} playlist delete PLOoZr4jJCZXo`] },
  noDiff: "it is gone then: there is nothing to compare with",
  plan: async (parsed) => {
    const id = playlistRef(parsed.positionals[0]);
    if (id === "WL" || id === "LL") usage(`YouTube keeps ${nameOf(id)} for every account: it cannot be deleted`);
    const about = headOf(await pageOf(id));
    ownOnly(id, about);
    return {
      target: `playlist ${id} "${about.title}"${about.facts ? ` (${about.facts})` : ""}`,
      effect: "it is deleted",
      operation: "playlist-delete",
      input: { body: { playlistId: id } },
      sets: { exists: "no" },
      after: (answer) => ({ exists: isDict(dict(answer).command) ? "no" : "YouTube does not say" }),
      done: `deleted the playlist "${about.title}"`,
      check: `${BIN} playlist list`,
    };
  },
});
const keepIt = (on: boolean): Command =>
  defineChange(api, {
    spec: { path: on ? "playlist save" : "playlist unsave", summary: on ? "Keep somebody's playlist among your own" : "Take somebody's playlist out of your own", positionals: [PLAYLIST], examples: [`${BIN} playlist ${on ? "save" : "unsave"} PLrAXtmErZgOeiKm4sgNOknGvNjby9efdf`] },
    noDiff: "YouTube's answer says whether it stands among your playlists; reading them all would cost a second request",
    plan: async (parsed) => {
      const id = playlistRef(parsed.positionals[0]);
      return {
        target: inWords(id),
        effect: on ? "it stands among your playlists" : "it leaves your playlists",
        operation: on ? "playlist-save" : "playlist-unsave",
        input: { body: { target: { playlistId: id } } },
        sets: { kept: on ? "yes" : "no" },
        // The answer tells the page what to draw in the bar at the side: the playlist comes there, or goes.
        after: (answer) => ({ kept: first(answer, on ? "addToGuideSectionAction" : "removeFromGuideSectionAction") ? (on ? "yes" : "no") : "YouTube does not say" }),
        done: on ? "kept" : "kept no longer",
        check: `${BIN} playlist list --all`,
        help: [`Undo: \`${BIN} playlist ${on ? "unsave" : "save"} ${id}\``],
      };
    },
  });

const playlist: Group = {
  name: "playlist",
  summary: "Playlists, watch later and liked videos: read, make, fill, order, change",
  subcommands: { list, view: open, with: held, add, remove, move, create, edit: change, delete: drop, save: keepIt(true), unsave: keepIt(false) },
  fallback: "list",
};
export default playlist;

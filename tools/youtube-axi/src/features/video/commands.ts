import { existsSync, readdirSync, statSync, writeFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { asOf, dict, dicts, fail, flagBool, flagInt, flagString, formatBytes, fullHint, head, isAxiError, list, lookDir, mapLimit, moves, num, place, plural, str, truncate, usage, view, words, type Action, type Command, type Dict, type Group, type Line, type Output, type Parsed } from "axi-site-kit";
import { ask } from "../../api.ts";
import { defineChange } from "../../change.ts";
import { BIN, clock, OPEN_ANY, seconds, watchPage } from "../../format.ts";
import { all, bellOf, first, itemsIn, said } from "../../items.ts";
import { did, kept, quoted, remember } from "../../kept.ts";
import { tabRow, word } from "../../listing.ts";
import { transcriptOf } from "../../packed.ts";
import { startOf, VIDEO, videoRef } from "../../refs.ts";
import { defineScreen } from "../../screens.ts";
import { site } from "../../site.ts";
import { around, chaptersOf, facts, likeWord, named, refusal, tracksOf } from "../../video.ts";
import { api } from "./api.ts";
import { framesOn, levelOf } from "./storyboard.ts";
import { fetchFilm } from "./ytdlp.ts";

const videoTabs = (id: string, current: string): string =>
  tabRow(current, [
    ["Video", `video view ${id}`],
    ["Words", `video transcript ${id}`],
    ["Frames", `video look ${id}`],
    ["Comments", `comments list ${id}`],
    ["Beside it", `video related ${id}`],
  ]);
const ABOUT = 1500;
const number = (value: unknown): string => (Number.isFinite(Number(value)) && str(value) ? Number(value).toLocaleString("en-US") : "-");

/** Everything the page says about a video. `beside` is missing when only its facts were asked for. */
function whole(id: string, answer: Dict, beside: Dict | undefined, full: boolean): { video: Output; actions: Action[]; help: string[] } {
  const details = dict(answer.videoDetails);
  const more = dict(dict(answer.microformat).playerMicroformatRenderer);
  const live = dict(more.liveBroadcastDetails);
  const main = first(dict(beside).contents, "videoPrimaryInfoRenderer");
  const owner = first(first(dict(beside).contents, "videoSecondaryInfoRenderer"), "videoOwnerRenderer");
  const about = truncate(str(details.shortDescription), full ? Number.POSITIVE_INFINITY : ABOUT);
  const chapters = chaptersOf(dict(beside));
  const tracks = tracksOf(answer);
  const { reason, why } = refusal(answer);
  const name = str(more.ownerProfileUrl).split("/").at(-1) ?? "";
  const channel = name.startsWith("@") ? decodeURIComponent(name) : str(details.channelId);
  const mine = beside && likeWord(beside);
  const subscribed = dict(owner?.subscriptionButton).subscribed === true;
  const comments = said([...all(dict(beside).engagementPanels, "engagementPanelTitleHeaderRenderer")].find((one) => said(one.title) === "Comments")?.contextualInfo);
  const length = Number(details.lengthSeconds);
  return {
    video: {
      id,
      title: str(details.title),
      by: str(details.author),
      channel,
      ...(owner ? { subscribers: said(owner.subscriberCountText).replace(/ subscribers?$/, "") || "-" } : {}),
      kind: details.isLive === true ? "live now" : details.isUpcoming === true ? "not begun yet" : live.startTimestamp ? "a stream that is over" : more.isShortsEligible === true ? "short" : "video",
      length: length ? clock(length) : "-",
      published: str(more.publishDate).slice(0, 10) || said(main?.dateText) || "-",
      ...(live.startTimestamp ? { streamed: [str(live.startTimestamp), str(live.endTimestamp)].filter(Boolean).map((time) => new Date(time).toISOString().slice(0, 16).replace("T", " ")).join(" to ") + " UTC" } : {}),
      views: number(details.viewCount),
      likes: number(more.likeCount),
      ...(comments ? { comments } : {}),
      category: str(more.category) || "-",
      ...(more.isUnlisted === true ? { seen_by: "only people with its address" } : details.isPrivate === true ? { seen_by: "only people its owner chose" } : {}),
      ...(reason ? { does_not_play: [reason, why].filter(Boolean).join(". ") } : {}),
      ...(beside ? { you: [mine === "neither" ? "neither liked nor disliked" : (mine as string), subscribed ? `subscribed${bellOf(beside) ? `, ${bellOf(beside)}` : ""}` : "not subscribed"].join(", ") } : {}),
      subtitles: tracks.length ? tracks.map((track) => `${track.language}${track.made.startsWith("by Y") ? " (automatic)" : ""}`).join(", ") : "none",
      ...(list(details.keywords).length ? { keywords: list(details.keywords).map(String).join(", ") } : {}),
      description: about.text || "(none)",
      ...(chapters.length ? { chapters } : {}),
      cover: `https://i.ytimg.com/vi/${id}/maxresdefault.jpg`,
    },
    actions: [
      ...(tracks.length ? [{ action: "read what is said", command: `${BIN} video transcript ${id}` }] : [{ action: "write down what is said, from its sound", command: `${BIN} video transcript ${id} --listen` }]),
      { action: "look through it without the film", command: `${BIN} video look ${id}` },
      { action: "read the comments", command: `${BIN} comments list ${id}` },
      ...(mine === "liked" || mine === "disliked" ? [{ action: `take your ${mine.slice(0, -1)} back`, command: `${BIN} video unlike ${id}` }] : [{ action: "like it", command: `${BIN} video like ${id}` }]),
      { action: "keep it for later", command: `${BIN} playlist add watch-later ${id}` },
      { action: "save the film", command: `${BIN} video download ${id}` },
      { action: "open its channel", command: `${BIN} channel view ${word(channel)}` },
      ...(beside ? [subscribed ? { action: "leave the channel", command: `${BIN} channel unsubscribe ${word(channel)}` } : { action: "subscribe", command: `${BIN} channel subscribe ${word(channel)}` }] : []),
    ],
    help: about.truncated ? [fullHint(`${BIN} video view ${id} --full`, "description", about.total)] : [],
  };
}
const read: Command = {
  spec: {
    path: "video view",
    screen: "item",
    summary: "All that the page says about a video: numbers, description, chapters, subtitles, your like and subscription",
    positionals: [{ ...VIDEO, variadic: true }],
    flags: [{ name: "full", type: "boolean", desc: "The whole description" }],
    notes: ["Reading it here counts as no view and enters nothing into your history", "Several videos at once: up to 50"],
    examples: [`${BIN} video dQw4w9WgXcQ`, `${BIN} video view https://youtu.be/dQw4w9WgXcQ --full`],
  },
  run: async (parsed) => {
    const ids = [...new Set(parsed.positionals.map((one) => videoRef(one)))];
    const full = flagBool(parsed, "full");
    if (ids.length > 1) {
      if (ids.length > 50) usage("at most 50 videos at a time");
      const missing: Array<{ id: string; why: string }> = [];
      // One that is gone does not take the others with it.
      const videos = (await mapLimit(ids, 6, async (id) => {
        try {
          const [answer, beside] = await Promise.all([facts(id), around(id)]);
          return [whole(id, answer, beside, full).video];
        } catch (error) {
          if (!isAxiError(error) || !["NOT_FOUND", "FORBIDDEN"].includes(error.code)) throw error;
          missing.push({ id, why: error.message });
          return [];
        }
      })).flat();
      if (!videos.length) fail("NOT_FOUND", `YouTube shows none of the ${ids.length} videos: ${missing.map((one) => one.why).join("; ")}`);
      remember(videos.map((one) => ({ id: str(one.id), title: str(one.title) })));
      return { ...head(view(plural(videos.length, "video"), "in the order you gave"), { page: `${site.origin}/watch?v=<id>` }), open: `\`${BIN} video view <id>\``, videos, ...(missing.length ? { missing } : {}), ...moves([{ action: "read what is said in one", command: `${BIN} video transcript <id>` }]) };
    }
    const id = ids[0] as string;
    const [answer, beside] = await Promise.all([facts(id), around(id)]);
    const { video, actions, help } = whole(id, answer, beside, full);
    remember([{ id, title: str(video.title) }]);
    return { ...head(view(`video "${str(video.title)}"`), { page: watchPage(id), tabs: videoTabs(id, "Video") }), video, ...place(site, id), ...moves(actions), ...(help.length ? { help } : {}) };
  },
};

const FROM = { name: "from", type: "string" as const, value: "<time>", desc: "Begin here: 90, 1:30 or 1:02:03" };
const TO = { name: "to", type: "string" as const, value: "<time>", desc: "End here" };
const time = (parsed: Parsed, name: string): number | undefined => {
  const given = flagString(parsed, name);
  return given === undefined ? undefined : (seconds(given) ?? usage(`--${name} is a time like 90, 1:30 or 1:02:03, not '${given}'`));
};
interface Said extends Line {
  /** A chapter begins here: the text is its title. */
  chapter?: true;
}
/** What the page's window "Transcript" holds: the chapters and, below each, what is said. */
async function linesOf(id: string, track: string): Promise<Said[]> {
  const answer = await ask("panel", { panelId: "PAmodern_transcript_view", params: transcriptOf(id, track) });
  const lines = [...all(answer.content, "macroMarkersPanelItemViewModel")].flatMap((one): Said[] => {
    const at = num(first(one.onTap, "watchEndpoint")?.startTimeSeconds);
    const words_ = [...all(one.item, "transcriptSegmentViewModel")].map((part) => str(part.simpleText)).join(" ").replace(/\s+/g, " ").trim();
    const title = first(one.item, "timelineChapterViewModel")?.title;
    return words_ ? [{ at, text: words_ }] : title ? [{ at, text: said(title) || str(title), chapter: true }] : [];
  });
  // YouTube sends a chapter behind the lines that belong to it. Its time says where it begins.
  return lines.sort((a, b) => a.at - b.at || Number(b.chapter ?? false) - Number(a.chapter ?? false));
}
/** At most this many seconds of speech stand behind one printed time, so that a time taken from the text leads to its words. */
const STEP = 10;
/** As text to read: a line for about every ten seconds, the chapters as headings between them. */
function written(lines: Said[]): string {
  const parts: string[] = [];
  let since = Number.NEGATIVE_INFINITY;
  for (const { at, text, chapter } of lines) {
    if (chapter) parts.push(`# ${text}`);
    else if (at - since < STEP) {
      parts[parts.length - 1] += ` ${text.trim()}`;
      continue;
    } else parts.push(`${clock(at)} ${text.trim()}`);
    since = chapter ? Number.NEGATIVE_INFINITY : at;
  }
  return parts.join("\n");
}
const wordsOf = (text: string): string[] => text.toLocaleLowerCase().match(/[\p{L}\p{M}\p{N}]+/gu) ?? [];
/** Written without spaces between the words, so a word cannot be told from a piece of one. */
const UNSPACED = /[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}\p{Script=Thai}\p{Script=Lao}\p{Script=Khmer}]/u;
/** The lines in which the words begin to be said, one after the other, also over the end of a line. */
function linesWith(lines: Line[], search: string): number[] {
  const wanted = wordsOf(search);
  if (!wanted.length) usage("--search needs a word");
  const spokenWords = lines.flatMap((line, i) => wordsOf(line.text).map((text) => ({ text, i })));
  const fits = UNSPACED.test(search) ? (said_: string, one: string) => said_.includes(one) : (said_: string, one: string) => said_.startsWith(one);
  return spokenWords.flatMap(({ i }, at) => (wanted.every((one, n) => fits(spokenWords[at + n]?.text ?? "", one)) ? [i] : []));
}
const MOST = 40_000;
const transcript: Command = {
  spec: {
    path: "video transcript",
    screen: "item",
    summary: "Every word that is said in a video, with the time",
    positionals: [VIDEO],
    flags: [
      { name: "language", type: "string", value: "<code>", desc: "Subtitles in this language, as `video view` lists them (default: a person's in the video's language, else the automatic ones)" },
      { name: "search", type: "string", value: "<words>", desc: "Only the places where these words are said, one after the other; `vote` also finds `votes` and `voting` is found by `vot`" },
      FROM,
      TO,
      { name: "listen", type: "boolean", desc: "No subtitles? Fetch the sound and write it down on this computer" },
      { name: "out", type: "string", value: "<file>", desc: "Write all of it into this file, one line per breath, and print only where" },
    ],
    notes: [`More than ${MOST.toLocaleString("en-US")} characters are printed in parts; the output says how to go on`, `One printed line holds up to ${STEP} seconds of speech and carries the time of its first word`, "The time of a line opens the video there: add `&t=<seconds>` to its address"],
    examples: [`${BIN} video transcript jNQXAC9IVRw`, `${BIN} video transcript jNQXAC9IVRw --search "borrow checker"`, `${BIN} video transcript jNQXAC9IVRw --from 12:00 --to 15:00`],
  },
  run: async (parsed) => {
    const given = parsed.positionals[0];
    const id = videoRef(given);
    const [from, to, language, search] = [time(parsed, "from") ?? startOf(given) ?? 0, time(parsed, "to") ?? Number.POSITIVE_INFINITY, flagString(parsed, "language"), flagString(parsed, "search")];
    if (to <= from) usage("--to is before --from");
    const listen = flagBool(parsed, "listen");
    // Without a wish for a language YouTube picks the same subtitles as the page, and nothing has to be known before.
    const [answer, picked] = await Promise.all([facts(id), language || listen ? [] : linesOf(id, "")]);
    const title = str(dict(answer.videoDetails).title);
    const length = num(dict(answer.videoDetails).lengthSeconds);
    if (length && from >= length) usage(`the video ends at ${clock(length)}, before --from ${clock(from)}`);
    remember([{ id, title }]);
    const tracks = tracksOf(answer);
    const again = `${BIN} video transcript ${id}${language ? ` --language ${language}` : ""}`;
    let lines: Said[];
    let source: string;
    if (listen) {
      const file = await fetchFilm(id, ["-f", "ba/b"], join(lookDir(site), "%(id)s-sound.%(ext)s"));
      const heard = (await words(site, [file])).get(file);
      if (typeof heard !== "object") return fail("SPEECH_ERROR", `what is said in video ${id} could not be written down: ${heard ?? "nothing came back"}`, []);
      [lines, source] = [heard.lines, `${heard.language}, written down on this computer from the sound`];
    } else {
      const names = tracks.map((track) => `${track.language} ${track.made}`).join(", ");
      // A language also by its beginning: `en` finds `en-GB`. A person's subtitles go before the automatic ones.
      const fits = language ? tracks.filter((track) => track.language === language || track.language.startsWith(`${language}-`)) : tracks;
      const track = fits.find((one) => one.made === "by a person") ?? fits[0];
      if (!track) return fail("NOT_FOUND", tracks.length ? `video ${id} has no subtitles in '${language}'` : `video ${id} "${title}" has no subtitles`, tracks.length ? [`It has: ${names}`] : [`Write down its sound on this computer: \`${BIN} video transcript ${id} --listen\``]);
      lines = language ? await linesOf(id, track.key) : picked;
      if (!lines.some((line) => !line.chapter)) return fail("NOT_FOUND", `YouTube shows no transcript of video ${id}, although it has subtitles: ${names}`, [`Write down its sound on this computer: \`${BIN} video transcript ${id} --listen\``]);
      source = language ? `${track.language}, written ${track.made}` : `as YouTube picks them; there are ${names}`;
    }
    const top = { ...head(view(`what is said in video ${id} "${title}"`, "in its order"), { page: watchPage(id), tabs: videoTabs(id, "Words") }), video: { id, title, length: length ? clock(length) : "-" }, subtitles: source };
    // A line that began before is still being said.
    const begin = lines.findLastIndex((line) => line.at <= from && !line.chapter);
    const wanted = lines.filter((line, i) => (line.at >= from || i === begin) && line.at < to);
    const out = flagString(parsed, "out");
    if (out) {
      const path = resolve(out);
      writeFileSync(path, `${title}\n${watchPage(id)}\n\n${wanted.map((line) => (line.chapter ? `\n# ${line.text}` : `${clock(line.at)} ${line.text}`)).join("\n")}\n`);
      return { ...top, written: { path, lines: wanted.length, characters: wanted.reduce((sum, line) => sum + line.text.length, 0) }, ...place(site, id), ...moves([{ action: "look at a place", command: `${BIN} video look ${id} --from <time> --to <time>` }]) };
    }
    const look: Action = { action: "look at a place", command: `${BIN} video look ${id} --from <time> --to <time>` };
    if (search) {
      const text_ = wanted.filter((line) => !line.chapter);
      const found = linesWith(text_, search);
      // Three lines are quoted, and what is found within them is no place of its own.
      const places: number[] = [];
      for (const at of found) if (!places.length || at - (places.at(-1) as number) > 2) places.push(at);
      return { ...top, found: `'${search}' is said ${plural(found.length, "time")}${places.length < found.length ? `, at ${plural(places.length, "place")}` : ""}`, places: places.length ? places.map((at) => ({ at: clock((text_[at] as Line).at), said: text_.slice(at, at + 3).map((line) => line.text).join(" ") })) : `0 places in ${plural(text_.length, "line")}`, ...place(site, id), ...moves([{ action: "read on from a place", command: `${again} --from <time>` }, look]) };
    }
    let size = 0;
    const cut = wanted.findIndex((line) => (size += line.text.length + 1) > MOST);
    const shown = cut < 0 ? wanted : wanted.slice(0, cut);
    const next = cut < 0 ? undefined : (wanted[cut] as Line);
    return {
      ...top,
      said: shown.length ? written(shown) : `0 lines between ${clock(from)} and ${to === Number.POSITIVE_INFINITY ? "the end" : clock(to)}`,
      ...(next ? { goes_on: `at ${clock(next.at)}: \`${again} --from ${clock(next.at)}${to === Number.POSITIVE_INFINITY ? "" : ` --to ${clock(to)}`}\`` } : {}),
      ...place(site, id),
      ...moves([{ action: "find a word", command: `${again} --search "<words>"` }, look, { action: "keep all of it as a file", command: `${again} --out <file>` }]),
    };
  },
};

const FRAMES = 24;
const lookAt: Command = {
  spec: {
    path: "video look",
    screen: { none: "it makes pictures of the video; what the page says about it is `video view`" },
    summary: "See a video as frames with their time on one sheet, within a second and without the film",
    positionals: [VIDEO],
    flags: [FROM, TO, { name: "frames", type: "int", value: "<n>", desc: `How many (default ${FRAMES}, the most a sheet takes; more go on further sheets)` }],
    notes: ["The frames are YouTube's own small pictures, one for every 1 to 10 seconds, 320 points wide. For text on a screen fetch that piece: `video download --from --to`"],
    examples: [`${BIN} video look jNQXAC9IVRw`, `${BIN} video look jNQXAC9IVRw --from 12:00 --to 13:00`],
  },
  run: async (parsed) => {
    const given = parsed.positionals[0];
    const id = videoRef(given);
    const wanted = flagInt(parsed, "frames") ?? FRAMES;
    if (wanted < 1 || wanted > 240) usage("--frames is 1 to 240");
    const answer = await facts(id);
    const length = num(dict(answer.videoDetails).lengthSeconds);
    if (!length) fail("NOT_FOUND", `YouTube has no frames of video ${id}: it is live or has not begun`, [`Its cover: https://i.ytimg.com/vi/${id}/hqdefault.jpg`]);
    const [from, to] = [time(parsed, "from") ?? startOf(given) ?? 0, time(parsed, "to") ?? length];
    if (to <= from) usage(`--from ${clock(from)} is not before ${time(parsed, "to") === undefined ? `the end, ${clock(length)}` : "--to"}`);
    const level = levelOf(answer, length);
    if (!level) return fail("NOT_FOUND", `YouTube has no frames of video ${id}`, [`Its cover: https://i.ytimg.com/vi/${id}/hqdefault.jpg`, `Fetch the film itself: \`${BIN} video download ${id}\``]);
    const { sheets, times } = await framesOn(id, level, from, Math.min(to, length), wanted);
    return {
      video: { id, title: str(dict(answer.videoDetails).title), length: clock(length) },
      frames: `${times.length}, from ${clock(times[0] as number)} to ${clock(times.at(-1) as number)}; YouTube has one every ${Number(level.every.toFixed(1))} s`,
      sheets,
      open_the_sheets: "Read each path in `sheets` as a picture; the time stands on every frame",
      help: [`Closer: \`${BIN} video look ${id} --from <time> --to <time>\``, `What is said there: \`${BIN} video transcript ${id} --from <time> --to <time>\``],
    };
  },
};

const related = defineScreen(
  { path: "video related", summary: "The videos that the page puts beside a video", per: "about 20 videos", positionals: [VIDEO], columns: ["kind", "title", "by", "channel", "length", "views", "when", "watched"], more: ["note", "section"], examples: [`${BIN} video related jNQXAC9IVRw`] },
  async (parsed) => {
    const id = videoRef(parsed.positionals[0]);
    return {
      list: `related ${id}`,
      view: view(`what stands beside video ${id}`, "as YouTube picks"),
      ask: async (cursor) => {
        if (cursor) return ask("next", { continuation: cursor });
        const answer = { contents: first(await around(id), "secondaryResults") ?? {} };
        // Nothing beside it: YouTube answers so for a video that does not exist, too.
        if (!itemsIn(answer).items.length) await facts(id);
        return answer;
      },
      page: watchPage(id),
      tabs: videoTabs(id, "Beside it"),
      open: OPEN_ANY,
      command: `${BIN} video related ${id}`,
    };
  },
);

const QUALITY = /^(\d{3,4})p?$/;
const save: Command = {
  spec: {
    path: "video download",
    screen: { none: "it saves a file" },
    summary: "Save a video, a piece of it, or only its sound as a file",
    positionals: [{ ...VIDEO, variadic: true }],
    flags: [
      { name: "to-folder", type: "string", value: "<folder>", desc: "Where to (default: the folder you are in)" },
      { name: "audio", type: "boolean", desc: "Only the sound" },
      { name: "quality", type: "string", value: "<height>", desc: "At most this many lines, for example 720 (default: the best there is)" },
      FROM,
      TO,
    ],
    notes: ["yt-dlp does this work, started by uv in its newest version; it is the one slow command here. It gets no cookie of your account, so films only for members or only for you do not come"],
    examples: [`${BIN} video download jNQXAC9IVRw --quality 720`, `${BIN} video download jNQXAC9IVRw --audio --to-folder ~/Music`, `${BIN} video download jNQXAC9IVRw --from 1:00 --to 1:30`],
  },
  run: async (parsed) => {
    const ids = [...new Set(parsed.positionals.map((one) => videoRef(one)))];
    const quality = flagString(parsed, "quality");
    const lines = quality === undefined ? undefined : (QUALITY.exec(quality)?.[1] ?? usage(`--quality is a number of lines like 720, not '${quality}'`));
    const [from, to] = [time(parsed, "from"), time(parsed, "to")];
    if (from !== undefined && to !== undefined && to <= from) usage("--to is before --from");
    const piece = from !== undefined || to !== undefined;
    const folder = resolve(flagString(parsed, "to-folder") ?? ".");
    const args = [
      ...(flagBool(parsed, "audio") ? ["-f", "ba[ext=m4a]/ba/b"] : ["-f", lines ? `bv*[height<=${lines}]+ba/b[height<=${lines}]` : "bv*+ba/b", "--merge-output-format", "mp4"]),
      ...(piece ? ["--download-sections", `*${from ?? 0}-${to ?? "inf"}`, "--force-keyframes-at-cuts"] : []),
    ];
    const name = `%(title).120B [%(id)s]${piece ? ` ${from ?? 0}-${to ?? "end"}` : ""}${flagBool(parsed, "audio") ? "" : "%(height& {}p|)s"}.%(ext)s`;
    const saved = await mapLimit(ids, 2, async (id) => {
      const key = [id, folder, ...args].join(" ");
      const known = kept("films", key).what;
      if (known && existsSync(known)) return { id, path: known, size: formatBytes(statSync(known).size), saved: "it was there already" };
      const began = Date.now();
      try {
        const path = await fetchFilm(id, args, join(folder, name));
        const there = existsSync(path) ? path : readdirSync(folder).map((file) => join(folder, file)).find((file) => file.includes(`[${id}]`));
        if (there) did("films", key, there);
        return { id, path: there ?? path, size: there ? formatBytes(statSync(there).size) : "-", saved: there && statSync(there).birthtimeMs < began - 1000 ? "it was there already" : "now" };
      } catch (error) {
        if (ids.length === 1) throw error;
        return { id, path: "-", size: "-", saved: (error as Error).message };
      }
    });
    return { saved, as_of: asOf(), help: [`See it as frames at once: \`${BIN} video look ${ids[0]}\``] };
  },
};

const feel = (path: "like" | "dislike" | "unlike", summary: string, state: string): Command =>
  defineChange(api, {
    spec: { path: `video ${path}`, summary, positionals: [VIDEO], examples: [`${BIN} video ${path} jNQXAC9IVRw`] },
    noDiff: "YouTube's answer names the new state; reading the old one first would double the time",
    plan: async (parsed) => {
      const id = videoRef(parsed.positionals[0]);
      await named([id]);
      return {
        target: `video ${quoted(id)}`,
        effect: `you: ${state}`,
        operation: path,
        input: { body: { target: { videoId: id } } },
        sets: { you: state },
        after: (answer) => ({ you: likeWord(answer) }),
        done: { like: "liked", dislike: "disliked", unlike: "neither liked nor disliked now" }[path],
        check: `${BIN} video view ${id}`,
        // What was there before is not known here, so a way back is named only where it is sure to be one.
        help: path === "unlike" ? [] : [`Take it back: \`${BIN} video unlike ${id}\``],
      };
    },
  });

const video: Group = {
  name: "video",
  summary: "One video: facts, words, frames, what stands beside it, like, download",
  subcommands: {
    view: read,
    transcript,
    look: lookAt,
    related,
    download: save,
    like: feel("like", "Like a video", "liked"),
    dislike: feel("dislike", "Dislike a video", "disliked"),
    unlike: feel("unlike", "Take a like or a dislike back", "neither"),
  },
  fallback: "view",
};
export default video;

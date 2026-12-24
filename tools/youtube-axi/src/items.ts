import { dict, isDict, str, type Dict } from "axi-site-kit";

/**
 * YouTube answers every screen with a tree of drawing instructions, and draws the same thing (a video, say) in several forms,
 * old and new. This file finds the things in such a tree, in the order of the page, and gives each one form of row.
 */
export interface Item {
  id: string;
  kind: "video" | "short" | "live" | "upcoming" | "playlist" | "mix" | "channel" | "post";
  title: string;
  by: string;
  by_id: string;
  length: string;
  views: string;
  when: string;
  watched: string;
  note: string;
  section: string;
  /** Text that the page shows below the title: a description, the words that a search found. */
  text: string;
  /** What the menu of the item can do, by its English label. */
  menu: Record<string, Dict>;
  /** Of a video in a playlist: the number of the entry, because a video can be in it twice. */
  entry: string;
}

/** The text of any of YouTube's text forms. */
export function said(value: unknown): string {
  if (typeof value === "string") return clean(value);
  if (!isDict(value)) return "";
  if (typeof value.simpleText === "string") return clean(value.simpleText);
  if (Array.isArray(value.runs)) return clean(value.runs.map((run) => wholeLink(str(dict(run).text), dict(run).navigationEndpoint)).join(""));
  if (typeof value.content === "string") return clean(value.content);
  if (isDict(value.dynamicTextViewModel)) return said(value.dynamicTextViewModel.text);
  return "";
}
/** YouTube cuts the words of a long link, `https://shop.example/pro...`, and holds the whole address beside them. */
function wholeLink(text: string, endpoint: unknown): string {
  if (!/^https?:\/\/.*\.\.\.$/.test(text)) return text;
  const address = URL.parse(str(first({ endpoint }, "urlEndpoint")?.url) || str(first({ endpoint }, "webCommandMetadata")?.url), "https://www.youtube.com");
  if (!address) return text;
  return (address.pathname === "/redirect" && address.searchParams.get("q")) || address.href;
}
/** Names come wrapped in marks for the direction of writing, which nobody sees and no search finds. */
const clean = (text: string): string => text.replace(/[\u200e\u200f\u2066-\u2069]/g, "").replace(/\u00a0/g, " ");

/** Every value of this name, in the order of the page. */
export function* all(tree: unknown, name: string): Generator<Dict> {
  if (Array.isArray(tree)) for (const one of tree) yield* all(one, name);
  else if (isDict(tree))
    for (const [key, value] of Object.entries(tree)) {
      if (key === name && isDict(value)) yield value;
      yield* all(value, name);
    }
}
export const first = (tree: unknown, name: string): Dict | undefined => all(tree, name).next().value as Dict | undefined;

const VIEWS = /\b(views?|watching|viewers?|waiting)\b/i;
const WHEN = /\b(ago|yesterday|today|just now)\b|^(streamed|premiere[sd]?|scheduled|updated|last updated|started)\b/i;
const LENGTH = /^\d+(:\d\d)+$/;
/** Beside a video the page writes only `8.5M`. */
const COUNT = /^[\d.,]+[KMB]?$/;
/** What stands where a playlist's owner would, and says nothing. */
const EMPTY_WORDS = /^(playlist|view full (playlist|course|podcast)|mix|podcast|course|album)$/i;
const blank = (id: string, kind: Item["kind"], title: string): Item => ({ id, kind, title, by: "", by_id: "", length: "", views: "", when: "", watched: "", note: "", section: "", text: "", menu: {}, entry: "" });
const join = (parts: string[]): string => [...new Set(parts.filter(Boolean))].join(", ");

/** The address part a person knows a channel by, else its id. */
const channelOf = (endpoint: unknown): string => {
  const browse = first(endpoint, "browseEndpoint");
  const name = str(browse?.canonicalBaseUrl);
  return name.startsWith("/@") ? decodeURIComponent(name.slice(1)) : str(browse?.browseId).startsWith("UC") ? str(browse?.browseId) : "";
};

function menuOf(tree: unknown): Record<string, Dict> {
  const menu: Record<string, Dict> = {};
  const take = (title: string, endpoint: Dict | undefined): void => {
    if (title && endpoint) menu[title] ??= endpoint;
  };
  for (const one of all(tree, "menuServiceItemRenderer")) take(said(one.text), dict(one.serviceEndpoint));
  for (const one of all(tree, "listItemViewModel")) take(said(one.title), first(one.rendererContext, "innertubeCommand"));
  return menu;
}

/** What the page writes about an item in small letters: views, time, and everything else as it stands there. */
function sort(item: Item, texts: string[]): void {
  const rest: string[] = [];
  for (const text of texts) {
    if (LENGTH.test(text)) item.length ||= text;
    else if ((VIEWS.test(text) && /\d|^no /i.test(text)) || COUNT.test(text)) item.views ||= text.replace(/ views?$/i, "");
    else if (WHEN.test(text)) item.when ||= text;
    else rest.push(text);
  }
  item.note = join([item.note, ...rest]);
}

function lockup(node: Dict): Item | undefined {
  const type = str(node.contentType).replace("LOCKUP_CONTENT_TYPE_", "");
  const meta = dict(dict(node.metadata).lockupMetadataViewModel);
  const id = str(node.contentId);
  if (!id) return undefined;
  const item = blank(id, type === "VIDEO" ? "video" : id.startsWith("RD") ? "mix" : "playlist", said(meta.title));
  item.menu = menuOf(node);
  const texts: string[] = [];
  for (const row of all(meta.metadata, "contentMetadataViewModel"))
    for (const line of (row.metadataRows as Dict[] | undefined) ?? []) {
      for (const part of (dict(line).metadataParts as Dict[] | undefined) ?? []) {
        const text = (said(dict(part).text) || said(first(part, "avatarStackViewModel")?.text)).trim();
        if (!text || EMPTY_WORDS.test(text)) continue;
        const channel = channelOf(part);
        // The first words below the title of a video are its channel, in some lists without a link; a channel's own list leaves them out.
        const names = channel || first(part, "avatarStackViewModel") || (type === "VIDEO" && !texts.length && !LENGTH.test(text) && !VIEWS.test(text) && !COUNT.test(text) && !WHEN.test(text));
        if (!item.by && names) [item.by, item.by_id] = [text, channel];
        else texts.push(text);
      }
      for (const badge of (dict(line).badges as Dict[] | undefined) ?? []) texts.push(said(first(badge, "badgeViewModel")?.badgeText));
    }
  // A row of the subscriptions names the channel without a link; its picture has one.
  if (!item.by_id) item.by_id = channelOf(meta.image);
  for (const badge of all(node.contentImage, "thumbnailBadgeViewModel")) {
    const text = said(badge.text);
    if (/^live$/i.test(text)) item.kind = "live";
    else if (/^upcoming$/i.test(text)) item.kind = "upcoming";
    else if (/^shorts$/i.test(text)) item.kind = "short";
    else if (text && text !== "Now playing") texts.unshift(text);
  }
  const seen = first(node.contentImage, "thumbnailOverlayProgressBarViewModel")?.startPercent;
  if (typeof seen === "number") item.watched = `${seen}%`;
  // Below a playlist stands the channel's name with a link, or nothing.
  sort(item, texts);
  return item;
}

function video(node: Dict): Item | undefined {
  const id = str(node.videoId);
  if (!id) return undefined;
  const item = blank(id, "video", said(node.title) || said(node.headline));
  const by = node.ownerText ?? node.longBylineText ?? node.shortBylineText;
  item.by = said(by);
  item.by_id = channelOf(by);
  item.menu = menuOf(node.menu);
  item.entry = str(node.setVideoId);
  item.length = said(node.lengthText);
  const info = said(node.videoInfo).split(" • ");
  sort(item, [said(node.shortViewCountText) || said(node.viewCountText), said(node.publishedTimeText), ...info].filter(Boolean));
  item.text = ((node.detailedMetadataSnippets as Dict[] | undefined) ?? []).map((one) => said(dict(one).snippetText)).join(" ") || said(node.descriptionSnippet);
  const style = str(first(node.thumbnailOverlays, "thumbnailOverlayTimeStatusRenderer")?.style);
  const badges = [...all(node.badges, "metadataBadgeRenderer")];
  // The search marks a running stream only with a badge in words.
  if (style === "LIVE" || badges.some((badge) => badge.style === "BADGE_STYLE_TYPE_LIVE_NOW")) item.kind = "live";
  if (style === "SHORTS") item.kind = "short";
  const starts = Number(dict(node.upcomingEventData).startTime);
  if (style === "UPCOMING" || starts) {
    item.kind = "upcoming";
    if (starts) item.when = `starts ${new Date(starts * 1000).toISOString().slice(0, 16).replace("T", " ")} UTC`;
  }
  const seen = first(node.thumbnailOverlays, "thumbnailOverlayResumePlaybackRenderer")?.percentDurationWatched;
  if (typeof seen === "number") item.watched = `${seen}%`;
  item.note = join([item.note, ...badges.map((badge) => str(badge.label)).filter((label) => label !== "LIVE"), node.isPlayable === false ? "cannot be played" : ""]);
  return item;
}

function short(node: Dict): Item | undefined {
  const id = str(first(node.onTap, "reelWatchEndpoint")?.videoId) || str(node.entityId).replace(/^.*-item-/, "");
  if (!id) return undefined;
  const over = dict(node.overlayMetadata);
  const item = blank(id, "short", said(over.primaryText) || str(node.accessibilityText).replace(/, [\d.,]+ .*$/, ""));
  item.menu = menuOf(node);
  sort(item, [said(over.secondaryText), ...((dict(over.secondRow).metadataParts as Dict[] | undefined) ?? []).map((part) => said(dict(part).text))].filter(Boolean));
  return item;
}

function channel(node: Dict): Item | undefined {
  const id = str(node.channelId);
  if (!id) return undefined;
  const item = blank(id, "channel", said(node.title));
  // YouTube puts the name of the address where the subscribers were, and the subscribers where the videos were.
  const facts = [said(node.subscriberCountText), said(node.videoCountText)].filter(Boolean);
  item.by = item.title;
  item.by_id = facts.find((text) => text.startsWith("@")) ?? id;
  // YouTube draws a bell beside every channel, also beside one that the account does not follow.
  const follows = dict(node.subscriptionButton).subscribed === true || first(node.subscribeButton, "subscribeButtonRenderer")?.subscribed === true;
  item.note = join([...facts.filter((text) => !text.startsWith("@")), ...(follows ? ["subscribed", bellOf(node)] : [])]);
  item.text = said(node.descriptionSnippet);
  return item;
}

/** A playlist in the old form: the courses of a channel. */
function playlist(node: Dict): Item | undefined {
  const id = str(node.playlistId);
  if (!id) return undefined;
  const item = blank(id, "playlist", said(node.title));
  const by = node.longBylineText ?? node.shortBylineText;
  item.by = said(by);
  item.by_id = channelOf(by);
  item.menu = menuOf(node.menu);
  item.note = said(node.videoCountText);
  item.text = [...all(node.videos, "childVideoRenderer")].map((one) => said(one.title)).join(" / ");
  return item;
}

export function postItem(node: Dict): Item | undefined {
  const id = str(node.postId);
  if (!id) return undefined;
  const item = blank(id, "post", said(node.contentText));
  item.by = said(node.authorText);
  item.by_id = channelOf(node.authorEndpoint ?? node.authorText);
  item.when = said(node.publishedTimeText);
  const held = dict(node.backstageAttachment);
  const film = video(dict(held.videoRenderer));
  const poll = dict(held.pollRenderer);
  const pictures = held.backstageImageRenderer ? 1 : [...all(held.postMultiImageRenderer, "backstageImageRenderer")].length;
  const choices = ((poll.choices as Dict[] | undefined) ?? []).map((one) => `${said(one.text)}${said(one.votePercentage) ? ` (${said(one.votePercentage)})` : ""}`);
  const answers = said(first(first(node.actionButtons, "commentActionButtonsRenderer")?.replyButton, "buttonRenderer")?.text);
  item.note = join([said(node.voteCount) ? `${said(node.voteCount)} like${said(node.voteCount) === "1" ? "" : "s"}` : "", answers ? `${answers} comment${answers === "1" ? "" : "s"}` : "", film ? `video ${film.id}: ${film.title}` : "", pictures ? `${pictures} picture${pictures > 1 ? "s" : ""}` : "", choices.length ? `poll, ${said(poll.totalVotes)}: ${choices.join(" / ")}` : ""]);
  return item;
}

/** all, personalized or none: how often the bell of a channel rings. */
export function bellOf(tree: unknown): string {
  const icon = [...all(tree, "subscriptionNotificationToggleButtonRenderer")].flatMap((button) => ((button.states as Dict[] | undefined) ?? []).filter((state) => state.stateId === button.currentStateId).map((state) => str(first(state, "buttonRenderer")?.icon && dict(first(state, "buttonRenderer")?.icon).iconType)))[0];
  return icon === "NOTIFICATIONS_ACTIVE" ? "bell: all" : icon === "NOTIFICATIONS_NONE" ? "bell: personalized" : icon === "NOTIFICATIONS_OFF" ? "bell: none" : "";
}

const FORMS: Record<string, (node: Dict) => Item | undefined> = {
  lockupViewModel: lockup,
  videoRenderer: video,
  compactVideoRenderer: video,
  gridVideoRenderer: video,
  playlistVideoRenderer: video,
  playlistPanelVideoRenderer: video,
  playlistRenderer: playlist,
  shortsLockupViewModel: short,
  reelItemRenderer: (node) => {
    const item = video(node);
    return item && { ...item, kind: "short" };
  },
  channelRenderer: channel,
  gridChannelRenderer: channel,
  backstagePostRenderer: postItem,
  postRenderer: postItem,
};
const HEADED = new Set(["shelfRenderer", "richShelfRenderer", "reelShelfRenderer", "gridShelfViewModel", "itemSectionRenderer", "horizontalCardListRenderer"]);
/** Parts of an answer that are no part of the list: menus, dialogs, what the page keeps for later. */
const ASIDE = new Set(["topbar", "frameworkUpdates", "engagementPanels", "playerOverlays", "header", "responseContext", "sidebar", "microformat"]);

export interface Found {
  items: Item[];
  /** The cursor for the part below. */
  next: string | undefined;
  /** Advertising, which is not printed. */
  ads: number;
}

/** The things in an answer, in the order of the page. */
export function itemsIn(tree: unknown): Found {
  const found: Found = { items: [], next: undefined, ads: 0 };
  const visit = (value: unknown, section: string): void => {
    if (Array.isArray(value)) return value.forEach((one) => visit(one, section));
    if (!isDict(value)) return;
    for (const [key, node] of Object.entries(value)) {
      if (ASIDE.has(key)) continue;
      const read = FORMS[key];
      if (read && isDict(node)) {
        const item = read(node);
        if (item) found.items.push({ ...item, section });
      } else if (/^(adSlotRenderer|promotedVideoRenderer|promotedSparklesWebRenderer)$/.test(key)) found.ads++;
      else if (key === "continuationItemRenderer" || key === "continuationItemViewModel") found.next = [...all(node, "continuationCommand")].map(({ token }) => str(token)).find(Boolean) ?? found.next;
      else if (HEADED.has(key) && isDict(node)) visit(node, [section, headingOf(node)].filter(Boolean).join(" / "));
      else visit(node, section);
    }
  };
  visit(tree, "");
  // Below the videos of a playlist the page goes on with suggestions: only a cursor inside the list belongs to it.
  const list = first(tree, "playlistVideoListRenderer");
  if (list) found.next = [...all(list, "continuationCommand")].map(({ token }) => str(token)).find(Boolean);
  return found;
}

const headingOf = (node: Dict): string => {
  const header = dict(node.header);
  return said(node.title) || said(first(header, "itemSectionHeaderRenderer")?.title) || said(first(header, "sectionHeaderViewModel")?.headline) || said(first(header, "richListHeaderRenderer")?.title);
};

/** What a screen says instead of a list: "This playlist has no videos", "No results found", "The playlist does not exist". */
export function messagesIn(tree: unknown): { error: string; says: string } {
  const alerts = [...all(tree, "alertRenderer"), ...all(tree, "alertWithButtonRenderer")];
  const says = [...all(tree, "messageRenderer"), ...all(tree, "backgroundPromoRenderer"), ...all(tree, "feedNudgeRenderer")].map((one) => [said(one.text), said(one.title), said(one.bodyText), said(one.subtitle)].filter(Boolean).join(". "));
  return { error: alerts.filter((one) => one.type === "ERROR").map((one) => said(one.text)).join(" "), says: [...says, ...alerts.filter((one) => one.type !== "ERROR").map((one) => said(one.text))].filter(Boolean).join(" ") };
}
/** The names of the drawing instructions in an answer, for the report of a changed site. */
export function formsIn(tree: unknown, into = new Set<string>()): Set<string> {
  if (Array.isArray(tree)) tree.forEach((one) => formsIn(one, into));
  else if (isDict(tree))
    for (const [key, value] of Object.entries(tree)) {
      if (ASIDE.has(key)) continue;
      if (/(Renderer|ViewModel)$/.test(key)) into.add(key);
      formsIn(value, into);
    }
  return into;
}

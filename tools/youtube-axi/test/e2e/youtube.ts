import { createHash } from "node:crypto";
import type { Fake, FakeRequest } from "axi-site-kit/testing";

/**
 * An invented YouTube: a few channels, videos, playlists and comments, and what the test account did with them. It answers in
 * YouTube's own drawing instructions, each kind of row in the form the page uses in that place (`test/captured/` holds whole
 * captured answers of the same screens), and remembers every change. What a feature does with it is in the group's `fake.ts`.
 *
 * All numbers of one video differ, so a column that is filled from the wrong field shows another number.
 */
export type Json = any;
const channelId = (name: string): string => `UC${name}`.padEnd(24, "0");
export const [ME, ANN, BO, CEM] = [channelId("me"), channelId("ann"), channelId("bo"), channelId("cem")] as const;
export const [MINT, SAGE, SHIP, FILM, LIVE, SOON, CLIP, GONE, OLD] = ["AAmint00001", "AAsage00002", "BBship00003", "BBfilm00004", "BBlive00005", "AAsoon00006", "AAclip00007", "AAgone00008", "AAold000009"] as const;
export const [HERBS, SHIPS, THEIRS] = ["PLherbs0000000001", "PLships0000000002", "PLtheirs000000003"] as const;
/** A mix: YouTube makes it for the reader, and it goes on around its last video. */
export const MIX = `RD${MINT}`;
export const POST = "Ugkxpost000000000000000000000000001";
const commentId = (name: string): string => `Ugx${name}`.padEnd(26, "0");
export const [FIRST, SECOND, OWN] = [commentId("first"), commentId("second"), commentId("own")] as const;
export const [ANSWER, MYANSWER] = [`${FIRST}.answer0001`, `${FIRST}.answer0002`] as const;

const text = (words: string): Json => ({ runs: [{ text: words }] });
const plain = (words: string): Json => ({ simpleText: words });
const content = (words: string): Json => ({ content: words });
const clock = (all: number): string => `${Math.floor(all / 60)}:${String(all % 60).padStart(2, "0")}`;
const brief = (n: number): string => (n >= 1e6 ? `${(n / 1e6).toFixed(1)}M` : n >= 1000 ? `${Math.floor(n / 1000)}K` : String(n));
export const cursor = (token: string): Json => ({ continuationItemRenderer: { trigger: "CONTINUATION_TRIGGER_ON_ITEM_SHOWN", continuationEndpoint: { continuationCommand: { token, request: "CONTINUATION_REQUEST_TYPE_BROWSE" } } } });
/** What is packed in a parameter: only what the tool put into it is looked for, so its form does not matter here. */
const unpacked = (value: unknown): string => Buffer.from(decodeURIComponent(String(value ?? "")), "base64url").toString("latin1");

interface Comment { video: string; by: string; text: string; when: string; likes: number; vote?: "liked" | "disliked"; pinned?: boolean; heart?: boolean }

export class YouTube {
  channels: Record<string, Json> = {
    [ME]: { name: "Sample Viewer", handle: "@sample_viewer", subscribers: "2 subscribers", videos: 0 },
    [ANN]: { name: "Ann Herb", handle: "@herb_ann", subscribers: "51.2K subscribers", videos: 88, about: "Grows things & talks\nabout them", country: "Norway", views: 7_310_400, since: "Joined Mar 4, 2015", links: [["Garden", "garden.example"]], subscribed: true, bell: "OCCASIONAL" },
    [BO]: { name: "Bo Sails", handle: "@bo_sails", subscribers: "3.4K subscribers", videos: 41, about: "Ships", views: 96_010, since: "Joined Jan 9, 2019", links: [], subscribed: false, bell: "NONE" },
    [CEM]: { name: "Çem Quiet", handle: "@çem", subscribers: "12 subscribers", videos: 0, about: "", views: 5, since: "Joined Oct 1, 2024", links: [], subscribed: true, bell: "ALL" },
  };
  videos: Record<string, Json> = {
    [MINT]: { by: ANN, title: "Mint in a pot & how to keep it", seconds: 754, views: 1_204_567, likes: 51_310, when: "3 weeks ago", date: "2026-12-01", about: `How mint grows.\n${"It grows and grows. ".repeat(90)}The end.`, comments: 5, watched: 40, tracks: [["en", "asr", "a.en"], ["tr", "", ".tr"], ["en-GB", "", ".en-GB"]], chapters: [[0, "Seeds"], [95, "Water"]], keywords: ["mint", "pots"] },
    [SAGE]: { by: ANN, title: "Sage does not", seconds: 61, views: 9_140, likes: 812, when: "1 month ago", date: "2026-11-20", about: "", comments: 0, tracks: [] },
    [SHIP]: { by: BO, title: "A ship is a garden that floats", seconds: 3_725, views: 88_020, likes: 4_410, when: "2 years ago", date: "2024-10-02", about: "At sea", comments: 1, tracks: [["en", "asr", "a.en"]] },
    [FILM]: { by: BO, title: "Watch it grow", seconds: 125, views: 731, likes: 23, when: "5 days ago", date: "2026-12-19", about: "Grow", comments: 2, tracks: [] },
    [LIVE]: { by: BO, title: "Harbor, now", seconds: 0, views: 412, likes: 17, when: "", date: "2026-12-24", about: "Live", comments: 0, live: true, tracks: [] },
    [SOON]: { by: ANN, title: "Spring begins", seconds: 0, views: 0, likes: 3, when: "", date: "2027-03-01", about: "", comments: 0, starts: Date.UTC(2027, 2, 1, 9, 30) / 1000, tracks: [] },
    [CLIP]: { by: ANN, title: "Mint, quickly", seconds: 34, views: 20_300, likes: 1_502, when: "4 days ago", date: "2026-12-20", about: "", comments: 0, short: true, tracks: [] },
    [OLD]: { by: ANN, title: "First seeds", seconds: 210, views: 5_020, likes: 301, when: "11 years ago", date: "2015-03-05", about: "", comments: 0, tracks: [] },
  };
  /** Entries of a playlist: the same video can stand in one twice. */
  playlists: Record<string, Json> = {
    WL: { title: "Watch later", by: ME, privacy: "PRIVATE", videos: [FILM], description: "", order: 0 },
    LL: { title: "Liked videos", by: ME, privacy: "PRIVATE", videos: [], description: "" },
    [HERBS]: { title: "Herbs", by: ME, privacy: "UNLISTED", videos: [MINT, SAGE, MINT], description: "All of them", order: 0 },
    [SHIPS]: { title: "Empty ships", by: ME, privacy: "PRIVATE", videos: [], description: "", order: 0 },
    [THEIRS]: { title: "Ann's best", by: ANN, privacy: "PUBLIC", videos: [MINT, CLIP], description: "Mine" },
  };
  saved = new Set<string>();
  entries = 0;
  history: string[] = [SHIP, CLIP, MINT, SAGE, FILM];
  keeps = true;
  /** How often the history's page still shows the state before a change. */
  lag = 0;
  /** How many more answers do not hold the replies that were written just now. */
  late = 0;
  likes: Record<string, "LIKE" | "DISLIKE"> = { [SHIP]: "LIKE" };
  comments: Record<string, Comment> = {
    [FIRST]: { video: MINT, by: BO, text: "Mine died.\nWhy & how?", when: "2 weeks ago", likes: 14, pinned: true, heart: true },
    [ANSWER]: { video: MINT, by: ANN, text: "Too much water", when: "13 days ago", likes: 6 },
    [MYANSWER]: { video: MINT, by: ME, text: "Thank you both", when: "12 days ago", likes: 1 },
    [SECOND]: { video: MINT, by: ANN, text: "Seeds are in the shop", when: "3 weeks ago (edited)", likes: 1_900, vote: "liked" },
    [OWN]: { video: MINT, by: ME, text: "I like mint", when: "1 day ago", likes: 0 },
    [commentId("ship")]: { video: SHIP, by: ANN, text: "It is", when: "1 year ago", likes: 2 },
    [commentId("post")]: { video: POST, by: BO, text: "A fine post", when: "1 hour ago", likes: 3 },
  };
  /** Comments of the page's first part that stand on the next one. */
  part = 2;
  unseen = 3;
  notices: Json[] = [
    { notificationId: "9001", shortMessage: plain("Ann Herb uploaded: Mint, quickly"), sentTimeText: plain("4 days ago"), read: false, navigationEndpoint: { watchEndpoint: { videoId: CLIP } } },
    { notificationId: "9002", shortMessage: plain('Ann Herb replied: "Too much water"'), sentTimeText: plain("13 days ago"), read: true, navigationEndpoint: { getCommentsFromInboxCommand: { videoId: MINT, linkedCommentId: ANSWER } } },
    { notificationId: "9003", shortMessage: plain("Bo Sails is live"), sentTimeText: plain("1 hour ago"), read: false, navigationEndpoint: { browseEndpoint: { browseId: BO } } },
  ];
  hidden: Record<string, string> = {};
  /** What the account thinks of the post. */
  postVote: "LIKE" | "DISLIKE" | "INDIFFERENT" = "INDIFFERENT";
  /** How often a channel's page still shows no subscription after one was made. */
  slow = 0;
  /** Every change that reached the site, in order. */
  writes: Array<{ of: string; sent: Json }> = [];
  next = 0;

  private link(id: string): Json {
    return { browseEndpoint: { browseId: id, canonicalBaseUrl: `/${encodeURIComponent(this.channels[id].handle).replace("%40", "@")}` } };
  }
  private byline(id: string): Json {
    return { runs: [{ text: this.channels[id].name, navigationEndpoint: this.link(id) }] };
  }
  /** The menu of a row, with what each choice needs. */
  private menu(id: string, labels: string[]): Json {
    return { listViewModel: { listItems: labels.map((label) => ({ listItemViewModel: { title: content(label), rendererContext: { commandContext: { onTap: { innertubeCommand: { feedbackEndpoint: { feedbackToken: `${label}|${id}`, actions: [{ replaceEnclosingAction: { item: { buttons: [{ undoFeedbackEndpoint: { undoToken: `undo ${label}|${id}` } }] } } }] } } } } } } })) } };
  }
  /** The newest form: home, history, subscriptions, a channel, beside a video. */
  lockup(id: string, place: { labels?: string[]; channel?: "link" | "picture" | "none" } = {}): Json {
    const one = this.videos[id];
    const channel = place.channel ?? "link";
    const badge = one.live ? "LIVE" : one.starts ? "Upcoming" : clock(one.seconds);
    return {
      lockupViewModel: {
        contentId: id,
        contentType: "LOCKUP_CONTENT_TYPE_VIDEO",
        contentImage: { thumbnailViewModel: { overlays: [{ thumbnailBottomOverlayViewModel: { badges: [{ thumbnailBadgeViewModel: { text: badge, animatedText: "Now playing" } }], ...(one.watched ? { progressBar: { thumbnailOverlayProgressBarViewModel: { startPercent: one.watched } } } : {}) } }] } },
        metadata: {
          lockupMetadataViewModel: {
            title: content(one.title),
            image: channel === "picture" ? { decoratedAvatarViewModel: { rendererContext: { commandContext: { onTap: { innertubeCommand: this.link(one.by) } } } } } : {},
            metadata: { contentMetadataViewModel: { metadataRows: [...(channel === "none" ? [] : [{ metadataParts: [{ text: { ...content(this.channels[one.by].name), ...(channel === "link" ? { commandRuns: [{ onTap: { innertubeCommand: this.link(one.by) } }] } : {}) } }] }]), { metadataParts: [{ text: content(one.live ? `${one.views} watching` : `${brief(one.views)} views`) }, ...(one.when ? [{ text: content(one.when) }] : [])] }] } },
            menuButton: { buttonViewModel: { onTap: { innertubeCommand: { showSheetCommand: { panelLoadingStrategy: { inlineContent: { sheetViewModel: { content: this.menu(id, place.labels ?? []) } } } } } } } },
          },
        },
      },
    };
  }
  /** The old form: the search, a post. */
  row(id: string): Json {
    const one = this.videos[id];
    return { videoRenderer: { videoId: id, title: text(one.title), ownerText: this.byline(one.by), ...(one.seconds ? { lengthText: plain(clock(one.seconds)) } : {}), viewCountText: plain(`${one.views.toLocaleString("en-US")} views`), shortViewCountText: plain(`${brief(one.views)} views`), publishedTimeText: plain(one.when), badges: one.live ? [{ metadataBadgeRenderer: { style: "BADGE_STYLE_TYPE_LIVE_NOW", label: "LIVE" } }] : one.about ? [{ metadataBadgeRenderer: { label: "4K" } }] : [], detailedMetadataSnippets: [{ snippetText: text(String(one.about).slice(0, 40)) }], ...(one.starts ? { upcomingEventData: { startTime: String(one.starts) } } : {}), thumbnailOverlays: [{ thumbnailOverlayTimeStatusRenderer: { style: "DEFAULT" } }, ...(one.watched ? [{ thumbnailOverlayResumePlaybackRenderer: { percentDurationWatched: one.watched } }] : [])] } };
  }
  short(id: string, labels: string[] = []): Json {
    const one = this.videos[id];
    return { shortsLockupViewModel: { entityId: `shorts-shelf-item-${id}`, onTap: { innertubeCommand: { reelWatchEndpoint: { videoId: id } } }, overlayMetadata: { primaryText: content(one.title), secondaryText: content(`${brief(one.views)} views`) }, menuOnTap: { innertubeCommand: { sheetViewModel: { content: this.menu(id, labels) } } } } };
  }
  list(id: string): Json {
    const one = this.playlists[id];
    return { lockupViewModel: { contentId: id, contentType: "LOCKUP_CONTENT_TYPE_PLAYLIST", contentImage: { collectionThumbnailViewModel: { overlays: [{ thumbnailBadgeViewModel: { text: `${one.videos.length} videos` } }] } }, metadata: { lockupMetadataViewModel: { title: content(one.title), metadata: { contentMetadataViewModel: { metadataRows: [{ metadataParts: one.by === ME ? [{ text: content(one.privacy[0] + one.privacy.slice(1).toLowerCase()) }, { text: content("Playlist") }] : [{ text: { ...content(this.channels[one.by].name), commandRuns: [{ onTap: { innertubeCommand: this.link(one.by) } }] } }, { text: content("Playlist") }] }, { metadataParts: [{ text: content("Updated 2 days ago") }] }, { metadataParts: [{ text: content("View full playlist") }] }] } } } } } };
  }
  channel(id: string): Json {
    const one = this.channels[id];
    const icon = { ALL: "NOTIFICATIONS_ACTIVE", OCCASIONAL: "NOTIFICATIONS_NONE", NONE: "NOTIFICATIONS_OFF" }[one.bell as string];
    return { channelRenderer: { channelId: id, title: plain(one.name), navigationEndpoint: this.link(id), descriptionSnippet: text(one.about ?? ""), subscriberCountText: plain(one.handle), videoCountText: plain(one.subscribers), subscriptionButton: { subscribed: one.subscribed }, subscribeButton: { subscribeButtonRenderer: { subscribed: one.subscribed, /* A bell stands beside every channel, followed or not. */ ...(icon ? { notificationPreferenceButton: { subscriptionNotificationToggleButtonRenderer: { currentStateId: 7, states: [{ stateId: 6, state: { buttonRenderer: { icon: { iconType: "NOTIFICATIONS_OFF" } } } }, { stateId: 7, state: { buttonRenderer: { icon: { iconType: icon } } } }] } } } : {}) } } } };
  }
  post(): Json {
    const thumb = (what: "LIKE" | "DISLIKE"): Json => ({ toggleButtonRenderer: { isToggled: this.postVote === what, defaultServiceEndpoint: { performCommentActionEndpoint: { action: `${what}|${POST}` } }, toggledServiceEndpoint: { performCommentActionEndpoint: { action: `UN${what}|${POST}` } } } });
    return { backstagePostRenderer: { postId: POST, voteStatus: this.postVote, authorText: this.byline(ANN), authorEndpoint: this.link(ANN), contentText: { runs: [{ text: `Tea or coffee?\n${"I ask because I want to know. ".repeat(8)}` }, { text: "https://shop.example/products/pot-and...", navigationEndpoint: { urlEndpoint: { url: "https://www.youtube.com/redirect?event=backstage_event&q=https%3A%2F%2Fshop.example%2Fproducts%2Fpot-and-lid" } } }] }, publishedTimeText: text("6 hours ago"), voteCount: plain(this.postVote === "LIKE" ? "28" : "27"), actionButtons: { commentActionButtonsRenderer: { likeButton: thumb("LIKE"), dislikeButton: thumb("DISLIKE"), replyButton: { buttonRenderer: { text: plain("1") } } } }, backstageAttachment: { pollRenderer: { choices: [{ text: text("Tea"), votePercentage: plain("72%") }, { text: text("Coffee"), votePercentage: plain("28%") }], totalVotes: plain("18 votes") } } } };
  }

  /** A screen of rows, as the grid of the home page has it. */
  private grid(rows: Json[], more?: string, chips: Array<[string, string]> = []): Json {
    return { contents: { twoColumnBrowseResultsRenderer: { tabs: [{ tabRenderer: { selected: true, content: { richGridRenderer: { header: { feedFilterChipBarRenderer: { contents: chips.map(([name, token]) => ({ chipCloudChipRenderer: { text: text(name), navigationEndpoint: { continuationCommand: { token } } } })) } }, contents: [...rows.map((one) => ({ richItemRenderer: { content: one } })), ...(more ? [cursor(more)] : [])] } } } }] } } };
  }
  private sections(parts: Array<[string, Json[]]>, more?: string): Json {
    return { contents: { twoColumnBrowseResultsRenderer: { tabs: [{ tabRenderer: { selected: true, content: { sectionListRenderer: { contents: [...parts.map(([title, contents]) => ({ itemSectionRenderer: { ...(title ? { header: { itemSectionHeaderRenderer: { title: text(title) } } } : {}), contents } })), ...(more ? [cursor(more)] : [])] } } } }] } } };
  }
  private part2(rows: Json[], more?: string): Json {
    return { onResponseReceivedActions: [{ appendContinuationItemsAction: { continuationItems: [...rows, ...(more ? [cursor(more)] : [])] } }] };
  }

  private homeRows(ids: string[]): Json[] {
    return ids.filter((id) => !this.hidden[id]).map((id) => this.lockup(id, { labels: ["Not interested", "Don't recommend channel"] }));
  }
  private historyPage(query?: string): Json {
    const labels = ["Remove from watch history"];
    const fits = (id: string): boolean => !query || this.videos[id].title.toLowerCase().includes(query.toLowerCase());
    const here = this.history.filter(fits);
    if (!here.length) return this.sections([["", [{ messageRenderer: { text: plain("No results found") } }]]]);
    const today = here.slice(0, 2).map((id) => (this.videos[id].short ? { reelShelfRenderer: { title: text("Shorts"), items: [this.short(id, labels)] } } : this.lockup(id, { labels })));
    const answer = this.sections([["Today", today], ["Dec 20", here.slice(2, 4).map((id) => this.lockup(id, { labels }))]], here.length > 4 ? "history:2" : undefined);
    const shows = this.lag > 0 ? (this.lag--, !this.keeps) : this.keeps;
    const button = (label: string, act: string): Json => ({ buttonRenderer: { text: text(label), navigationEndpoint: { confirmDialogEndpoint: { content: { confirmDialogRenderer: { confirmEndpoint: { feedbackEndpoint: { feedbackToken: act } } } } } } } });
    answer.contents.twoColumnBrowseResultsRenderer.secondaryContents = { browseFeedActionsRenderer: { contents: [button("Clear all watch history", "clear"), shows ? button("Pause watch history", "pause") : button("Turn on watch history", "resume")] } };
    return answer;
  }
  private playlistPage(id: string): Json {
    const one = this.playlists[id];
    if (!one) return { alerts: [{ alertRenderer: { type: "ERROR", text: plain("The playlist does not exist.") } }] };
    const own = one.by === ME && id !== "WL" && id !== "LL";
    one.entries ??= one.videos.map(() => this.entry());
    const rows = one.videos.map((video: string, i: number) => ({ playlistVideoRenderer: { videoId: video, setVideoId: one.entries[i], title: text(this.videos[video].title), index: plain(String(i + 1)), shortBylineText: this.byline(this.videos[video].by), lengthText: plain(clock(this.videos[video].seconds)), videoInfo: text(`${brief(this.videos[video].views)} views • ${this.videos[video].when}`), isPlayable: true } }));
    const cut = rows.length > 2;
    const answer = this.sections([["", [rows.length ? { playlistVideoListRenderer: { contents: [...rows.slice(0, 2), ...(cut ? [cursor(`list:${id}`)] : [])], playlistId: id, isEditable: own } } : { messageRenderer: { text: plain("No videos in this playlist yet") } }]]], "suggestions");
    const act = (action: Json): Json => ({ playlistEditEndpoint: { playlistId: id, actions: [action] } });
    return {
      ...answer,
      header: { pageHeaderRenderer: { pageTitle: one.title, content: { pageHeaderViewModel: { metadata: { contentMetadataViewModel: { metadataRows: [{ metadataParts: [{ avatarStack: { avatarStackViewModel: { text: content(`by ${this.channels[one.by].name}`) } } }] }, { metadataParts: [{ text: content("Playlist") }, ...(one.privacy === "PUBLIC" ? [] : [{ text: content(one.privacy[0] + one.privacy.slice(1).toLowerCase()) }]), { text: content(one.videos.length ? `${one.videos.length} videos` : "No videos") }, { text: content("41 views") }] }] } }, actions: own ? { edit: act({ action: "ACTION_SET_PLAYLIST_NAME", playlistName: "" }) } : {} } } } },
      metadata: { playlistMetadataRenderer: { title: one.title, description: one.description } },
      microformat: { sort: { sortFilterSubMenuRenderer: { subMenuItems: [0, 1, 2, 3, 4, 5].map((n) => ({ title: `order ${n}`, selected: one.order === n, serviceEndpoint: act({ action: "ACTION_SET_PLAYLIST_VIDEO_ORDER", playlistVideoOrder: n }) })) } } },
    };
  }
  /** The token of the last change, and the playlists before it: a request without the token meets a copy that still holds those. */
  jar = "";
  before: Record<string, Json> | undefined;
  asKnownTo(body: Json, answer: () => Json): Json {
    const now = this.playlists;
    if (this.before && body.context.request?.consistencyTokenJars?.[0]?.encryptedTokenJarContents !== this.jar) this.playlists = this.before;
    try {
      return answer();
    } finally {
      this.playlists = now;
    }
  }
  entry(): string {
    return (++this.entries).toString(16).toUpperCase().padStart(16, "A");
  }
  /** What the page says of the account and a channel beside its rows: here the state of another channel stands first. */
  private standing(id: string, late: boolean): Json {
    const key = (one: string): string => encodeURIComponent(Buffer.from(`\x12\x18${one} 3(\x01`, "latin1").toString("base64"));
    const { subscribed, bell } = late ? { subscribed: false, bell: "OCCASIONAL" } : this.channels[id];
    return { entityBatchUpdate: { mutations: [{ entityKey: "other", payload: { subscriptionStateEntity: { key: key(id === CEM ? ANN : CEM), subscribed: true } } }, { entityKey: "this", payload: { subscriptionStateEntity: { key: key(id), subscribed: Boolean(subscribed) } } }, { entityKey: "bell", payload: { subscriptionNotificationStateEntity: { key: key(id), state: `SUBSCRIPTION_NOTIFICATION_STATE_${bell === "NONE" ? "OFF" : bell}` } } }] } };
  }
  /** The products of the shop, in the row that stands above the tab's videos. */
  private shop(): Json {
    const card = (title: string, price: string, url: string): Json => ({ verticalProductCardRenderer: { title, price, merchantName: "Seeds and more", navigationEndpoint: { commandExecutorCommand: { commands: [{ feedbackEndpoint: { feedbackToken: "seen" } }, { urlEndpoint: { url } }] } } } });
    return { richShelfRenderer: { contents: [card("Pot & lid", "TRY 1,339.18", "https://shop.example/pot"), card("Seeds", "TRY 12.00", "https://shop.example/seeds")] } };
  }
  private course(id: string): Json {
    const one = this.playlists[id];
    return { playlistRenderer: { playlistId: id, title: plain(one.title), videoCount: String(one.videos.length), videoCountText: text(`${one.videos.length} videos`), viewPlaylistText: text("View full course"), videos: one.videos.map((video: string) => ({ childVideoRenderer: { videoId: video, title: plain(this.videos[video].title), lengthText: plain(clock(this.videos[video].seconds)) } })) } };
  }
  private channelPage(id: string, params: string, query?: string): Json {
    const late = this.slow > 0 && Boolean(this.slow--);
    const one = this.channels[id] && late ? { ...this.channels[id], subscribed: false } : this.channels[id];
    if (!one) return { alerts: [{ alertRenderer: { type: "ERROR", text: plain("This channel does not exist.") } }] };
    const mine = Object.keys(this.videos).filter((video) => this.videos[video].by === id);
    const what = unpacked(params);
    const asked = /search/.test(what) ? "Search" : ({ videos: "Videos", shorts: "Shorts", streams: "Live", playlists: "Playlists", posts: "Posts", courses: "Courses", podcasts: "Podcasts", releases: "Releases", store: "Store" }[/(videos|shorts|streams|playlists|posts|courses|podcasts|releases|store)/.exec(what)?.[1] ?? ""] ?? "Home");
    const has = ["Home", ...(mine.some((video) => !this.videos[video].short) ? ["Videos"] : []), ...(mine.some((video) => this.videos[video].short) ? ["Shorts"] : []), ...(mine.some((video) => this.videos[video].live) ? ["Live"] : []), ...(id === ANN ? ["Podcasts", "Courses", "Releases", "Playlists", "Posts", "Store"] : []), "Search"];
    const shown = has.includes(asked) ? asked : "Home";
    const films = mine.filter((video) => !this.videos[video].short && !this.videos[video].live);
    const chips = { chipBarViewModel: { chips: ["Latest", "Popular", "Oldest"].map((name) => ({ chipViewModel: { text: name, selected: name === "Latest", tapCommand: { innertubeCommand: { continuationCommand: { token: `sort:${name}:${id}` } } } } })) } };
    const rows: Record<string, () => Json[]> = {
      Home: () => films.slice(0, 1).map((video) => this.lockup(video, { channel: "none" })),
      Videos: () => films.map((video) => this.lockup(video, { channel: "none" })),
      Shorts: () => mine.filter((video) => this.videos[video].short).map((video) => this.short(video)),
      Live: () => mine.filter((video) => this.videos[video].live).map((video) => this.lockup(video, { channel: "none" })),
      Playlists: () => Object.keys(this.playlists).filter((list) => this.playlists[list].by === id).map((list) => this.list(list)),
      Posts: () => [this.post()],
      Courses: () => [this.course(THEIRS)],
      Podcasts: () => [this.list(THEIRS)],
      Releases: () => [this.list(THEIRS)],
      Store: () => [this.shop()],
      Search: () => films.filter((video) => this.videos[video].title.toLowerCase().includes(String(query).toLowerCase())).map((video) => this.row(video)),
    };
    const body = { richGridRenderer: { header: chips, contents: (rows[shown] as () => Json[])().map((row) => ({ richItemRenderer: { content: row } })) } };
    return {
      contents: { twoColumnBrowseResultsRenderer: { tabs: has.map((title) => ({ [title === "Search" ? "expandableTabRenderer" : "tabRenderer"]: { title, selected: title === shown, ...(title === shown ? { content: body } : {}) } })) } },
      header: { pageHeaderRenderer: { pageTitle: one.name, content: id === ME ? {} : { subscribeButtonViewModel: {}, bell: (one.subscribed && one.bell === "NONE" ? [] : [1, 2, 3]).map((level) => ({ modifyChannelNotificationPreferenceEndpoint: { params: encodeURIComponent(Buffer.from([0x0a, id.length, ...Buffer.from(id), 0x12, 2, 8, level, 0x18, 0]).toString("base64")) } })) } } },
      metadata: { channelMetadataRenderer: { externalId: id, title: one.name, description: one.about ?? "", vanityChannelUrl: `http://www.youtube.com/${encodeURIComponent(one.handle).replace("%40", "@")}`, keywords: id === ANN ? "mint herbs" : "" } },
      frameworkUpdates: this.standing(id, late),
    };
  }
  private aboutPage(id: string): Json {
    const one = this.channels[id];
    return { onResponseReceivedEndpoints: [{ appendContinuationItemsAction: { continuationItems: [{ aboutChannelRenderer: { metadata: { aboutChannelViewModel: { channelId: id, description: one.about ?? "", subscriberCountText: one.subscribers, videoCountText: `${one.videos} videos`, viewCountText: `${(one.views ?? 0).toLocaleString("en-US")} views`, joinedDateText: content(one.since ?? ""), country: one.country ?? "", links: (one.links ?? []).map(([title, to]: [string, string]) => ({ channelExternalLinkViewModel: { title: content(title), link: content(to) } })) } } } }] } }] };
  }

  browse(body: Json): Json {
    const { browseId: id, continuation, params, query } = body;
    if (continuation) {
      const [name, a, b] = String(continuation).split(":") as [string, string, string];
      if (name === "home") return this.part2(this.homeRows([FILM, SOON]));
      if (name === "topic") return this.part2(this.homeRows([SHIP]));
      if (name === "history") return this.part2([{ itemSectionRenderer: { header: { itemSectionHeaderRenderer: { title: text("Dec 11") } }, contents: this.history.slice(4).map((one) => this.lockup(one, { labels: ["Remove from watch history"] })) } }]);
      if (name === "list") return this.part2(this.playlistRows(a).slice(2));
      if (name === "sort") {
        const films = Object.keys(this.videos).filter((one) => this.videos[one].by === b && !this.videos[one].short && !this.videos[one].live);
        const by = (one: string): number => (a === "Popular" ? -this.videos[one].views : Date.parse(this.videos[one].date) * (a === "Oldest" ? 1 : -1));
        return { onResponseReceivedActions: [{ reloadContinuationItemsCommand: { continuationItems: films.sort((x, y) => by(x) - by(y)).map((one) => ({ richItemRenderer: { content: this.lockup(one, { channel: "none" }) } })) } }] };
      }
      if (name === "post") return this.talk(POST, { newest: a === "newest", browse: true });
      if (name === "replies" || name === "talk") return this.next_(body);
      const about = Object.keys(this.channels).find((one) => unpacked(continuation).includes(one));
      return about ? this.aboutPage(about) : this.part2([]);
    }
    if (id === "FEwhat_to_watch") {
      const answer = this.grid([{ adSlotRenderer: { adSlotMetadata: {} } }, ...this.homeRows([MINT, SHIP, LIVE])], "home:2", [["Music", "topic:Music"], ["Gardens", "topic:Gardens"]]);
      return answer;
    }
    if (id === "FEsubscriptions") return this.grid([this.lockup(LIVE, { channel: "picture" }), this.lockup(MINT, { channel: "picture" }), { richShelfRenderer: { title: text("Shorts"), contents: [this.short(CLIP)] } }]);
    if (id === "FEhistory") return this.historyPage(query);
    if (id === "FEplaylist_aggregation") return this.grid(Object.keys(this.playlists).filter((one) => this.playlists[one].by === ME || this.saved.has(one)).map((one) => this.list(one)));
    if (id === "FEchannels") return this.sections([["", [{ shelfRenderer: { content: { expandedShelfContentsRenderer: { items: Object.keys(this.channels).filter((one) => this.channels[one].subscribed).map((one) => this.channel(one)) } } } }]]]);
    if (id === "FEpost_detail") return params === "post-params" ? this.sections([["", [this.post()]], ["", [cursor("post:top")]]]) : {};
    if (String(id).startsWith("VL")) return this.playlistPage(String(id).slice(2));
    return this.channelPage(id, params ?? "", query);
  }
  private playlistRows(id: string): Json[] {
    const page = this.playlistPage(id);
    void page;
    const one = this.playlists[id];
    return one.videos.map((video: string, i: number) => ({ playlistVideoRenderer: { videoId: video, setVideoId: one.entries[i], title: text(this.videos[video].title), shortBylineText: this.byline(this.videos[video].by), lengthText: plain(clock(this.videos[video].seconds)), videoInfo: text(`${brief(this.videos[video].views)} views • ${this.videos[video].when}`) } }));
  }

  player(id: string): Json {
    const one = this.videos[id];
    if (!one) return { playabilityStatus: { status: "ERROR", reason: "Video unavailable", errorScreen: { playerErrorMessageRenderer: { subreason: plain("This video has been removed by the uploader") } } } };
    const { name, handle } = this.channels[one.by];
    return {
      playabilityStatus: one.starts ? { status: "LIVE_STREAM_OFFLINE", reason: "Premieres in 67 days" } : { status: "OK" },
      videoDetails: { videoId: id, title: one.title, lengthSeconds: String(one.seconds), channelId: one.by, shortDescription: one.about, viewCount: String(one.views), author: name, isPrivate: false, ...(one.live ? { isLive: true } : {}), ...(one.starts ? { isUpcoming: true } : {}), ...(one.keywords ? { keywords: one.keywords } : {}) },
      ...(one.tracks.length ? { captions: { playerCaptionsTracklistRenderer: { captionTracks: one.tracks.map(([languageCode, kind, vssId]: string[]) => ({ languageCode, vssId, name: plain(languageCode as string), ...(kind ? { kind } : {}) })) } } } : {}),
      microformat: { playerMicroformatRenderer: { ownerProfileUrl: `http://www.youtube.com/${encodeURIComponent(handle).replace("%40", "@")}`, publishDate: `${one.date}T05:06:07-08:00`, likeCount: String(one.likes), category: "Howto & Style", isUnlisted: false, isShortsEligible: Boolean(one.short) } },
      ...(one.seconds ? { storyboards: { playerStoryboardSpecRenderer: { spec: `https://i.ytimg.com/sb/${id}/storyboard3_L$L/$N.jpg?sqp=invented|48#27#100#10#10#0#default#rs$first|80#45#${one.seconds}#10#10#1000#M$M#rs$second|160#90#${Math.ceil(one.seconds / 5)}#5#5#5000#M$M#rs$third` } } } : {}),
    };
  }
  /** A mix beside a video: 3 videos around the last one, which stands first again. */
  mix(id: string, last?: string): Json {
    const all: string[] = [MINT, SAGE, SHIP, FILM, CLIP, OLD];
    const from = last ? Math.max(0, all.indexOf(last)) : 0;
    if (id !== MIX) return { contents: { twoColumnWatchNextResults: {} } };
    const contents = all.slice(from, from + 3).map((video) => ({ playlistPanelVideoRenderer: { videoId: video, title: plain(this.videos[video].title), longBylineText: this.byline(this.videos[video].by), lengthText: plain(clock(this.videos[video].seconds)) } }));
    return { contents: { twoColumnWatchNextResults: { playlist: { playlist: { title: "Mix - Mint in a pot", titleText: plain("Mix - Mint in a pot"), playlistId: id, isInfinite: true, ownerName: plain("YouTube"), contents } } } } };
  }
  watch(id: string): Json {
    const one = this.videos[id];
    if (!one) return { contents: {} };
    const { subscribed, subscribers } = this.channels[one.by];
    const chapters = (one.chapters ?? []) as Array<[number, string]>;
    return {
      contents: { twoColumnWatchNextResults: { results: { results: { contents: [{ videoPrimaryInfoRenderer: { title: text(one.title), dateText: plain(one.date) } }, { videoSecondaryInfoRenderer: { owner: { videoOwnerRenderer: { title: this.byline(one.by), subscriberCountText: plain(subscribers), subscriptionButton: { subscribed: Boolean(subscribed) } } }, subscribeButton: { subscribeButtonRenderer: (this.channel(one.by) as Json).channelRenderer.subscribeButton.subscribeButtonRenderer } } }] } }, secondaryResults: { secondaryResults: { results: [...Object.keys(this.videos).filter((other) => other !== id).slice(0, 3).map((other) => this.lockup(other)), cursor("beside:2")] } } } },
      engagementPanels: [{ engagementPanelSectionListRenderer: { header: { engagementPanelTitleHeaderRenderer: { title: text("Comments"), contextualInfo: text(String(one.comments)) } } } }, ...(chapters.length ? [{ engagementPanelSectionListRenderer: { content: { macroMarkersListRenderer: { contents: chapters.map(([at, title]) => ({ macroMarkersListItemRenderer: { title: plain(title), timeDescription: plain(clock(at)) } })) } } } }] : [])],
      frameworkUpdates: { entityBatchUpdate: { mutations: [{ entityKey: "like", payload: { likeStatusEntity: { key: "like", likeStatus: this.likes[id] ?? "INDIFFERENT" } } }] } },
    };
  }
  /** One comment: the drawing holds keys, what it says stands apart. */
  private drawn(id: string): { view: Json; held: Json[] } {
    const one = this.comments[id] as Comment;
    const reply = id.includes(".");
    const act = (what: string): Json => ({ innertubeCommand: { performCommentActionEndpoint: { action: `${what}|${id}` } } });
    const edit = reply ? { updateCommentReplyEndpoint: { updateReplyParams: `edit|${id}` } } : { updateCommentEndpoint: { updateCommentParams: `edit|${id}` } };
    return {
      view: { commentViewModel: { commentId: id, commentKey: `said-${id}`, toolbarStateKey: `state-${id}`, toolbarSurfaceKey: `bar-${id}`, ...(one.pinned ? { pinnedText: "Pinned by @herb_ann" } : {}) } },
      held: [
        { entityKey: `said-${id}`, payload: { commentEntityPayload: { key: `said-${id}`, properties: { commentId: id, content: content(one.text), publishedTime: one.when, replyLevel: reply ? 1 : 0 }, author: { channelId: one.by, displayName: this.channels[one.by].handle, isCurrentUser: one.by === ME, isCreator: this.videos[one.video]?.by === one.by, isVerified: false }, toolbar: { likeCountLiked: String(one.likes), likeCountNotliked: one.likes ? String(one.likes) : " " } } } },
        { entityKey: `state-${id}`, payload: { engagementToolbarStateEntityPayload: { key: `state-${id}`, likeState: `TOOLBAR_LIKE_STATE_${one.vote?.toUpperCase() ?? "INDIFFERENT"}`, heartState: `TOOLBAR_HEART_STATE_${one.heart ? "HEARTED" : "UNHEARTED"}` } } },
        { entityKey: `bar-${id}`, payload: { engagementToolbarSurfaceEntityPayload: { key: `bar-${id}`, likeCommand: act("like"), unlikeCommand: act("unlike"), dislikeCommand: act("dislike"), undislikeCommand: act("undislike"), replyCommand: { innertubeCommand: { createCommentReplyDialogEndpoint: { dialog: { createCommentReplyEndpoint: { createReplyParams: `answer|${id}` } } } } }, ...(one.by === ME ? { menuCommand: { innertubeCommand: { items: [edit, { performCommentActionEndpoint: { action: `delete|${id}` } }] } } } : {}) } } },
      ],
    };
  }
  below(id: string): string[] {
    return Object.keys(this.comments).filter((one) => one.startsWith(`${id}.`));
  }
  talk(video: string, how: { newest?: boolean; focus?: string; browse?: boolean; from?: number } = {}): Json {
    // Of a video that does not exist YouTube says nothing at all, and no error.
    if (!video) return { onResponseReceivedEndpoints: [] };
    const heads = Object.keys(this.comments).filter((id) => this.comments[id]?.video === video && !id.includes("."));
    // Top: the pinned one first, then by likes. Newest: the order in which they were written.
    const age = (id: string): number => ["just now", "1 hour ago", "1 day ago", "2 weeks ago", "3 weeks ago (edited)", "1 year ago"].indexOf(this.comments[id]?.when ?? "");
    heads.sort((a, b) => (how.newest ? age(a) - age(b) : Number(Boolean(this.comments[b]?.pinned)) - Number(Boolean(this.comments[a]?.pinned)) || (this.comments[b]?.likes ?? 0) - (this.comments[a]?.likes ?? 0)));
    if (how.focus && heads.includes(how.focus)) heads.splice(0, 0, ...heads.splice(heads.indexOf(how.focus), 1));
    const from = how.from ?? 0;
    const shown = heads.slice(from, from + this.part);
    const drawn = shown.map((id) => this.drawn(id));
    const items = shown.map((id, i) => {
      const count = this.below(id).length;
      return { commentThreadRenderer: { commentViewModel: drawn[i]?.view, ...(count ? { replies: { commentRepliesRenderer: { contents: [cursor(`replies:${id}`)], viewReplies: { buttonRenderer: { text: text(`${count} replies`) } } } } } : {}) } };
    });
    const more = heads.length > from + this.part ? [cursor(`talk:${video}:${how.newest ? "newest" : "top"}:${from + this.part}`)] : [];
    const count = Object.values(this.comments).filter((one) => one.video === video).length;
    const order = (name: string): Json => ({ title: name, selected: (name === "Newest") === Boolean(how.newest), serviceEndpoint: { continuationCommand: { token: `post:${name.toLowerCase()}` } } });
    const header = { commentsHeaderRenderer: { countText: text(`${count} Comments`), createRenderer: { commentSimpleboxRenderer: { submitButton: { buttonRenderer: { serviceEndpoint: { createCommentEndpoint: { createCommentParams: `write|${video}` } } } } } }, sortMenu: { sortFilterSubMenuRenderer: { subMenuItems: [order("Top"), order("Newest")] } } } };
    const answer = { frameworkUpdates: { entityBatchUpdate: { mutations: drawn.flatMap((one) => one.held) } } };
    if (from) return { ...answer, onResponseReceivedEndpoints: [{ appendContinuationItemsAction: { continuationItems: [...items, ...more] } }] };
    return { ...answer, onResponseReceivedEndpoints: [{ reloadContinuationItemsCommand: { slot: "RELOAD_CONTINUATION_SLOT_HEADER", continuationItems: [header] } }, { reloadContinuationItemsCommand: { slot: "RELOAD_CONTINUATION_SLOT_BODY", continuationItems: this.videos[video]?.closed ? [{ messageRenderer: { text: text("Comments are turned off.") } }] : [...items, ...more] } }] };
  }
  private answers(id: string): Json {
    const hides = this.late > 0 && this.late-- > 0;
    const drawn = this.below(id).filter((one) => !hides || this.comments[one]?.when !== "just now").map((one) => this.drawn(one));
    return { onResponseReceivedEndpoints: [{ appendContinuationItemsAction: { continuationItems: drawn.map((one) => one.view) } }], frameworkUpdates: { entityBatchUpdate: { mutations: drawn.flatMap((one) => one.held) } } };
  }
  /** What a menu's token asks for: `<label>|<video>`, a button of the history, or `undo ...`. */
  feedback(tokens: string[]): Json {
    return {
      feedbackResponses: tokens.map((token) => {
        const [label = "", id = ""] = token.split("|");
        const all = /Don't recommend/.test(label) ? Object.keys(this.videos).filter((one) => this.videos[one].by === this.videos[id].by) : [id];
        if (label.startsWith("undo ")) for (const one of all) delete this.hidden[one];
        else if (/Not interested|Don't recommend/.test(label)) for (const one of all) this.hidden[one] = label;
        else if (label === "Remove from watch history") this.history = this.history.filter((one) => one !== id);
        else if (label === "pause" || label === "resume") this.keeps = label === "resume";
        else if (label === "clear") this.history = [];
        else return { isProcessed: false };
        return { isProcessed: true };
      }),
    };
  }
  /** The answer to a new comment: the comment as it stands there. */
  written(id: string): Json {
    const { view, held } = this.drawn(id);
    return { actions: [{ runAttestationCommand: { engagementType: "ENGAGEMENT_TYPE_COMMENT_POST" } }, id.includes(".") ? { createCommentReplyAction: { contents: view } } : { createCommentAction: { contents: { commentThreadRenderer: { commentViewModel: view } } } }], actionResult: { status: "STATUS_SUCCEEDED" }, frameworkUpdates: { entityBatchUpdate: { mutations: held } } };
  }
  next_(body: Json): Json {
    if (!body.continuation) return body.playlistId ? this.mix(body.playlistId, body.videoId) : this.watch(body.videoId);
    const [name, a, order, from] = String(body.continuation).split(":") as [string, string, string, string];
    if (name === "talk") return this.talk(a, { newest: order === "newest", from: Number(from) });
    if (name === "replies") return this.answers(a);
    if (name === "beside") return { onResponseReceivedEndpoints: [{ appendContinuationItemsAction: { continuationItems: [this.lockup(OLD)] } }] };
    const packed = unpacked(body.continuation);
    const video = Object.keys(this.videos).find((id) => packed.includes(id)) ?? "";
    const below = /comment-replies-item-([\w-]+)/.exec(packed)?.[1];
    if (below) return this.answers(below);
    return this.talk(video, { newest: packed.includes("0\x01x\x02"), focus: Object.keys(this.comments).find((id) => !id.includes(".") && packed.includes(id)) ?? "" });
  }
  words: Record<string, Array<[number, string]>> = {
    "": [[0, "Hello and welcome"], [4, "this is mint"], [95, "now water, but not"], [99, "too much of it"], [130, "goodbye"]],
    ".tr": [[0, "Merhaba"], [4, "bu nane"]],
    ".en-GB": [[0, "Hullo"], [5, "mint, then"]],
  };
  panel(body: Json): Json {
    const packed = unpacked(body.params);
    const video = Object.keys(this.videos).find((id) => packed.includes(id)) ?? "";
    if (body.panelId === "PAadd_to_playlist")
      return { content: { sheetViewModel: { content: { listViewModel: { listItems: Object.keys(this.playlists).filter((id) => this.playlists[id].by === ME && id !== "LL").map((id) => ({ toggleableListItemViewModel: { defaultListItem: { listItemViewModel: { title: content(this.playlists[id].title), subtitle: content(this.playlists[id].privacy[0] + this.playlists[id].privacy.slice(1).toLowerCase()), onTap: { playlistEditEndpoint: { playlistId: id } } } }, initialState: { isToggled: this.playlists[id].videos.includes(video) } } })) } } } } };
    const track = Object.keys(this.words).find((key) => key && packed.endsWith(key)) ?? "";
    const { tracks, chapters = [] } = this.videos[video] ?? { tracks: [] };
    if (!tracks.length || (this.videos[video] && video !== MINT)) return { content: {} };
    const at = (seconds: number): Json => ({ innertubeCommand: { watchEndpoint: { videoId: video, startTimeSeconds: seconds } } });
    const line = ([seconds, said]: [number, string]): Json => ({ macroMarkersPanelItemViewModel: { item: { timelineItemViewModel: { contentItems: [{ transcriptSegmentViewModel: { simpleText: said } }] } }, onTap: at(seconds) } });
    const lines = this.words[track] as Array<[number, string]>;
    return { content: { engagementPanelSectionListRenderer: { content: { sectionListRenderer: { contents: (chapters as Array<[number, string]>).map(([from, title], i) => ({ itemSectionRenderer: { contents: lines.filter(([seconds]) => seconds >= from && seconds < (chapters[i + 1]?.[0] ?? Number.POSITIVE_INFINITY)).map(line), /* YouTube puts the chapter behind its lines. */ header: { macroMarkersPanelItemViewModel: { item: { timelineChapterViewModel: { title } }, onTap: at(from) } } } })) } } } } };
  }
  resolve(url: string): Json {
    const path = decodeURIComponent(new URL(url).pathname);
    if (path === `/post/${POST}`) return { endpoint: { browseEndpoint: { browseId: "FEpost_detail", params: "post-params" } } };
    const id = Object.keys(this.channels).find((one) => path === `/${this.channels[one].handle}`);
    return { endpoint: id ? { browseEndpoint: { browseId: id } } : { urlEndpoint: { url } } };
  }
}

const worlds = new WeakMap<Fake, YouTube>();
/** The invented YouTube behind a fake: one for all groups. */
export function worldOf(fake: Fake): YouTube {
  let world = worlds.get(fake);
  if (!world) worlds.set(fake, (world = new YouTube()));
  return world;
}
export const answered = (body: Json, signedIn = true): Json => ({ responseContext: { serviceTrackingParams: [{ service: "GFEEDBACK", params: [{ key: "logged_in", value: signedIn ? "1" : "0" }] }] }, ...body });
/** How YouTube says no: an error with its own status and words. */
export const refuses = (status: number, name: string, message: string): Json => ({ status, headers: { "content-type": "application/json; charset=UTF-8" }, body: { error: { code: status, message, status: name } }, unchecked: true });

export interface Desk {
  world: YouTube;
  read: (id: string, answer: (body: Json) => Json) => void;
  /** Remembers the change, then answers. */
  write: (id: string, answer: (body: Json) => Json) => void;
}
/** The answer to a change, with the token that a later read needs to meet a copy of the data that knows the change. */
export const accepted = (world: YouTube, body: Json): Json => {
  const { responseContext, ...rest } = answered(body);
  world.jar = `jar-${++world.next}`;
  return { responseContext: { ...responseContext, consistencyTokenJar: { encryptedTokenJarContents: world.jar, expirationSeconds: "600" } }, ...rest };
};
export function deskOf(fake: Fake): Desk {
  const world = worldOf(fake);
  const read: Desk["read"] = (id, answer) => fake.handle(id, ({ body }) => ({ body: answered(answer(body)) }));
  return { world, read, write: (id, answer) => fake.handle(id, ({ body }) => (world.writes.push({ of: id, sent: body }), { body: accepted(world, answer(body)) })) };
}

/** The requests that several groups share. */
export function installShared(fake: Fake): void {
  const { world, read } = deskOf(fake);
  read("account-menu", () => ({ actions: [{ openPopupAction: { popup: { multiPageMenuRenderer: { header: { activeAccountHeaderRenderer: { accountName: plain(world.channels[ME].name), channelHandle: plain(world.channels[ME].handle), manageAccountTitle: { runs: [{ text: "View your channel", navigationEndpoint: { browseEndpoint: { browseId: ME } } }] } } } } } } }] }));
  read("browse", (body) => world.asKnownTo(body, () => world.browse(body)));
  read("next", (body) => world.next_(body));
  read("player", (body) => world.player(body.videoId));
  read("panel", (body) => world.asKnownTo(body, () => world.panel(body)));
  read("resolve", (body) => world.resolve(body.url));
}

/** Whether a request is signed as the page signs it: with the time, and a hash of time, cookie and origin. */
export function signedRight(request: FakeRequest, sapisid: string): boolean {
  if (request.path === "/") return true;
  const [, time, hash] = /^SAPISIDHASH (\d+)_([0-9a-f]{40})$/.exec(request.headers.authorization ?? "") ?? [];
  return Boolean(time) && Math.abs(Date.now() / 1000 - Number(time)) < 120 && hash === createHash("sha1").update(`${time} ${sapisid} https://www.youtube.com`).digest("hex") && request.headers["x-goog-authuser"] === "0" && request.headers["x-origin"] === "https://www.youtube.com";
}

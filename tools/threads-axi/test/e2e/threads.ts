import type { Fake, FakeRequest, FakeResponse } from "axi-site-kit/testing";
import { codeOf, pkOf } from "../../src/format.ts";

/**
 * An invented Threads: a handful of people, posts, messages and what the test account did with them. The fixtures say which
 * members an answer has (names and kinds); this says what stands in them, and remembers every change. What a feature does
 * with it is in the group's `fake.ts`.
 *
 * All numbers of one post differ, so a column that is filled from the wrong field shows another number.
 */
export type Json = any;

export const [ME, ANN, BO, CEM, DEE, NEWS] = ["90010000001", "90020000002", "90030000003", "90040000004", "90050000005", "90060000006"] as const;
/** A post is known by the eleven signs of its address. */
export const [POEM, POEM2, POLL, SHIP, FILM, OLD, MINE, OWNPOLL, FRESH, KEPT] = ["DPoem000001", "DPoem000002", "DPoll000003", "DShip000004", "DFilm000005", "DOld0000006", "DMine000007", "DOwnp000008", "DFresh00009", "DKept000010"] as const;
export const [FIRST, UNDER, COVERED, LATER, PINNED, ONMINE] = ["DRepl000011", "DRepl000012", "DRepl000013", "DRepl000014", "DRepl000015", "DRepl000016"] as const;
/** A topic has a writing for requests and one for the eye, and the second one names another topic. */
const TOPICS: Record<string, Json> = { shipnews: { id: "8001", display_name: "Ship News" }, "ship news": { id: "8002", display_name: "ship news" } };
const DAY = (day: number, hour = 9): number => Date.UTC(2026, 10, day, hour, 30) / 1000;
export const FILES = "https://scontent.cdninstagram.com";
const picture = (name: string, alt: string | null = null): Json => ({ image_versions2: { candidates: [{ url: `${FILES}/v/t51/small-${name}.jpg`, width: 320, height: 240 }, { url: `${FILES}/v/t51/${name}.jpg`, width: 1200, height: 900 }] }, original_width: 1200, original_height: 900, media_type: 1, accessibility_caption: alt, video_versions: null, video_dash_manifest: null });
const film = (name: string): Json => ({ ...picture(name), media_type: 2, video_versions: [{ url: `${FILES}/o1/${name}.mp4`, type: 101, width: 720, height: 1280 }], video_dash_manifest: '<MPD mediaPresentationDuration="PT0H0M12.5S">' });

/** The value with every member of the shape that it leaves out: empty text, 0, false, an empty list, or nothing at all. */
export function fill(shape: Json, value: Json): Json {
  if (value === undefined) {
    if (Array.isArray(shape)) return [];
    const kinds = typeof shape === "string" ? shape.split("|") : ["null"];
    return kinds.includes("null") ? null : kinds.includes("string") ? "" : kinds.includes("number") ? 0 : false;
  }
  if (value === null || typeof value !== "object") return value;
  if (Array.isArray(value)) return Array.isArray(shape) && shape.length ? value.map((one) => fill(shape[0], one)) : value;
  if (!shape || typeof shape !== "object" || Array.isArray(shape)) return value;
  if ("*" in shape) return Object.fromEntries(Object.entries(value).map(([key, one]) => [key, fill(shape["*"], one)]));
  const out: Json = { ...value };
  for (const [name, inner] of Object.entries(shape)) {
    const key = name.replace(/\?$/, "");
    if (key in value) out[key] = fill(inner, value[key]);
    else if (key === name) out[key] = fill(inner, undefined);
  }
  return out;
}

export class Threads {
  /** `state` is what stands between the person and the test account. */
  people: Record<string, Json> = {
    [ME]: { username: "sample_reader", full_name: "Sample Reader", biography: "Reads a lot", follower_count: 1, private: true, state: {} },
    [ANN]: { username: "herb_ann", full_name: "Ann Herb", biography: "Grows things\n&amp; sells them", follower_count: 5120, verified: true, bio_links: [{ title: "Garden", url: "https://garden.example", is_verified: false }], state: { following: true } },
    [BO]: { username: "bo_sails", full_name: "Bo Sails", biography: "Ships and the sea", follower_count: 88, private: true, state: { followed_by: true } },
    [CEM]: { username: "cem_quiet", full_name: "Cem Quiet", biography: "", follower_count: 3, state: { blocking: true } },
    [DEE]: { username: "dee_asks", full_name: "Dee Asks", biography: "Asks", follower_count: 17, private: true, state: { incoming_request: true } },
    [NEWS]: { username: "harbor.news", full_name: "Harbor News", biography: "News of the harbor", follower_count: 730, state: { is_restricted: true } },
  };
  posts: Record<string, Json> = {
    [POEM]: { by: ANN, text: "Mint grows everywhere.\nIn pots & in beds.", at: DAY(10), direct_reply_count: 4, repost_count: 6, quote_count: 2, reshare_count: 9, like_count: 51, views: 1204, thread: [1, 2], pinned: true, carousel_media: [picture("mint", "Mint in a pot"), film("beds")] },
    [POEM2]: { by: ANN, text: "Sage does not.", at: DAY(10, 10), direct_reply_count: 1, repost_count: 3, quote_count: 0, reshare_count: 5, like_count: 14, thread: [2, 2], answers: POEM },
    [POLL]: { by: ANN, text: "Tea or coffee?", at: DAY(12), direct_reply_count: 2, repost_count: 0, quote_count: 1, like_count: 23, community: "herbs", saved: true, poll: { tallies: [{ text: "Tea", count: 13 }, { text: "Coffee", count: 5 }], expires_at: DAY(30), finished: false, viewer_can_vote: true, viewer_vote: null } },
    [SHIP]: { by: BO, text: "A ship is a garden that floats", at: DAY(13), direct_reply_count: 0, repost_count: 1, quote_count: 0, like_count: 7, quotes: POEM, can_repost: false },
    [FILM]: { by: ANN, text: "Watch it grow", at: DAY(14), direct_reply_count: 3, repost_count: 4, quote_count: 0, like_count: 31, ...film("grow"), link: { title: "Garden", url: "https://l.threads.com/?u=x", raw_url: "https://garden.example/mint", display_url: "garden.example", description: null } },
    [OLD]: { by: ME, text: "An old thought", at: DAY(1), direct_reply_count: 0, repost_count: 0, quote_count: 0, like_count: 1, archived: true },
    [MINE]: { by: ME, text: "My own post", at: DAY(15), direct_reply_count: 1, repost_count: 0, quote_count: 0, like_count: 3 },
    [OWNPOLL]: { by: ME, text: "Oak or pine?", at: DAY(16), direct_reply_count: 0, repost_count: 0, quote_count: 0, like_count: 2, poll: { tallies: [{ text: "Oak", count: 1 }, { text: "Pine", count: 0 }], expires_at: DAY(30), finished: false, viewer_can_vote: false, viewer_vote: null } },
    [FRESH]: { by: ME, text: "Good mornig", at: Math.floor(Date.now() / 1000) - 180, direct_reply_count: 0, repost_count: 0, quote_count: 0, like_count: 0 },
    [KEPT]: { by: NEWS, text: "The harbor opens at six", at: DAY(9), direct_reply_count: 0, repost_count: 2, quote_count: 0, like_count: 12, saved: true, can_reply: false },
    [FIRST]: { by: BO, text: "Mine died", at: DAY(10, 11), direct_reply_count: 1, repost_count: 0, quote_count: 0, like_count: 5, answers: POEM },
    [UNDER]: { by: ANN, text: "Too much water", at: DAY(10, 12), direct_reply_count: 0, repost_count: 0, quote_count: 0, like_count: 8, answers: FIRST },
    [COVERED]: { by: NEWS, text: "Buy cheap pots", at: DAY(10, 13), direct_reply_count: 0, repost_count: 0, quote_count: 0, like_count: 0, answers: POEM, covered: true },
    [LATER]: { by: ME, text: "I like mint", at: DAY(11), direct_reply_count: 0, repost_count: 0, quote_count: 0, like_count: 2, answers: POEM },
    [PINNED]: { by: ANN, text: "Seeds are in the shop", at: DAY(10, 14), direct_reply_count: 0, repost_count: 0, quote_count: 0, like_count: 19, answers: POEM },
    [ONMINE]: { by: ANN, text: "A fine post", at: DAY(15, 12), direct_reply_count: 0, repost_count: 0, quote_count: 0, like_count: 1, answers: MINE },
  };
  communities: Record<string, Json> = {
    "7001": { id: "7001", name: "herbs", display_name: "herbs", tag_cluster_name: "Herb Threads", users_with_tag_count: 4100, posts_with_tag_count: 37, community_notable_users: [{ username: "herb_ann" }] },
    "7002": { id: "7002", name: "sailing", display_name: "sailing", tag_cluster_name: "Sailing", users_with_tag_count: 950, posts_with_tag_count: 12 },
    "7003": { id: "7003", name: "books", display_name: "books", tag_cluster_name: "Book Threads", users_with_tag_count: 88000, posts_with_tag_count: 640 },
  };
  /** The communities the test account is in. */
  joined = ["7001", "7003"];
  /** Feeds of people and topics: one of the test account's own, one it follows, one of somebody else. */
  feeds: Record<string, Json> = {
    "17940000000000001": { name: "robots", about: "Machines", by: ME, open: false, topics: ["robotics", "drones"], people: [ANN, NEWS] },
    "17940000000000002": { name: "Harbor", about: "", by: NEWS, open: true, topics: ["ships"], people: [BO], followed: true, followers: 41 },
    "17940000000000003": { name: "Gardens", about: "Green", by: ANN, open: true, topics: [], people: [ANN], followers: 12 },
  };
  /** The tabs of Home by their numbers; the own feeds stand behind them. */
  tabs: string[] = ["18100000000000001", "18100000000000002", "18100000000000003"];
  /** The next write of these operations is made and answered with an error all the same. */
  stumbles = new Set<string>();
  /** Every write that reached the site, in order. */
  writes: Array<{ of: string; sent: Json }> = [];
  /** The token of the start page; a request with another one gets that page instead of an answer. */
  token = "test-dtsg-1";
  next = 100;

  /** A number that nothing had before. */
  number(): string {
    return `36${String(++this.next).padStart(15, "0")}`;
  }
  named(username: string): string | undefined {
    return Object.keys(this.people).find((id) => this.people[id].username === String(username).toLowerCase());
  }
  person(id: string): Json {
    const { private: closed, verified, state, ...one } = this.people[id];
    return { bio_links: [], ...one, id, pk: id, is_verified: Boolean(verified), text_post_app_is_private: Boolean(closed), friendship_status: { following: false, followed_by: false, outgoing_request: false, incoming_request: false, muting: false, blocking: false, is_restricted: false, ...state }, interop_messaging_user_fbid: `1${id}`, profile_tags: { edges: (id === ME ? this.joined : []).map((tag) => ({ node: this.tag(tag) })) } };
  }
  tag(id: string): Json {
    const { community_notable_users, ...one } = this.communities[id];
    return { ...one, is_community: true };
  }
  /** The topic that a word names in a request. */
  topic(word: string): { id: string; display_name: string } {
    const name = word.toLowerCase();
    const about = Object.values(this.communities).find((one) => one.name === name);
    return about ? { id: about.id, display_name: about.display_name } : (TOPICS[name] ?? { id: `89${[...name].reduce((sum, sign) => (sum * 31 + sign.charCodeAt(0)) % 1_000_003, 7)}`, display_name: word });
  }
  /** A feed with a single topic that is a community goes under the name of the community. */
  feedName(id: string): string {
    const { name, topics } = this.feeds[id];
    const only = topics.length === 1 ? Object.values(this.communities).find((one) => one.name === topics[0]) : undefined;
    return only ? only.tag_cluster_name : name;
  }
  /** One post as Threads answers it. */
  post(code: string, depth = 0): Json {
    const one = this.posts[code];
    const { by, text, at, quotes, answers, thread, community, poll, link, pinned, pinned_reply, can_repost, can_reply, direct_reply_count, repost_count, quote_count, reshare_count, saved, liked, reposted, covered, hidden, hushed, archived, views, edited, who, asks, waits, ...rest } = one;
    const about = Object.values(this.communities).find((other) => other.name === community);
    const fbid = pkOf(code);
    return {
      image_versions2: { candidates: [] }, carousel_media: null, video_versions: null, media_type: 19, original_width: 612, original_height: 612, accessibility_caption: null, video_dash_manifest: null,
      ...rest,
      pk: fbid, id: `${fbid}_${by}`, fbid, code, user: this.person(by), caption: { text, pk: `1${fbid}` }, taken_at: at, permalink: `https://www.threads.com/@${this.people[by].username}/post/${code}`,
      has_liked: Boolean(liked), has_viewer_saved: saved ? true : null, like_and_view_counts_disabled: Boolean(hidden), caption_is_edited: Boolean(edited), giphy_media_info: null,
      caption_add_on: poll ? { poll: { __typename: "XDTTextAppPoll", id: `poll-${code}`, ...poll } } : null,
      text_post_app_info: {
        id: `info-${code}`, is_reply: Boolean(answers), direct_reply_count, repost_count, quote_count, reshare_count: reshare_count ?? null, reply_control: who ?? "everyone", is_reply_approval_enabled: Boolean(asks), can_reply: can_reply !== false, has_viewer_replied: Object.values(this.posts).some((other) => other.answers === code && other.by === ME),
        self_thread_info: { id: `self-${code}`, self_thread_length: thread?.[1] ?? 1, post_position_in_self_thread: thread?.[0] ?? 1 },
        share_info: { can_repost: can_repost !== false, can_quote_post: can_repost !== false, is_reposted_by_viewer: Boolean(reposted), quoted_post: quotes && depth < 1 ? this.post(quotes, depth + 1) : null, reposted_post: null, quoted_attachment_post: null },
        tag_header: about ? this.tag(about.id) : null, link_preview_attachment: link ?? null, snippet_attachment_info: null, reply_to_author: answers ? { id: this.posts[answers].by, username: this.people[this.posts[answers].by].username } : null,
        pinned_post_info: { is_pinned_to_profile: Boolean(pinned), is_pinned_to_parent_post: Boolean(pinned_reply) }, hush_info: { can_unhush: Boolean(hushed) }, text_fragments: { fragments: [{ plaintext: text }] },
      },
    };
  }
  /** A repost: a post of its own without words, which holds the other. */
  repostOf(code: string, by: string, at: number): Json {
    const shell = this.post(code);
    return { ...shell, pk: `99${shell.pk.slice(2)}`, code: `R${code.slice(1)}`, user: this.person(by), taken_at: at, caption: null, caption_add_on: null, carousel_media: null, video_versions: null, text_post_app_info: { ...shell.text_post_app_info, share_info: { ...shell.text_post_app_info.share_info, reposted_post: this.post(code, 1), quoted_post: null } } };
  }
  /** A reply with everything below it, as Threads gives one conversation: `reply_level` says how deep each post stands. */
  conversation(code: string): Json {
    const below = (one: string, level: number): Array<[string, number]> => [[one, level], ...this.codes((post) => post.answers === one && !post.waits).reverse().flatMap((next) => below(next, level + 1))];
    const all = below(code, 1);
    return {
      __typename: "XDTTextPostAppReplyThread",
      posts: connection(all.map(([one, reply_level]) => { const post = this.post(one); return { ...post, text_post_app_info: { ...post.text_post_app_info, reply_level } }; })),
      post_ids: { edges: all.map(([one]) => ({ node: { id: one, pk: pkOf(one), text_post_app_info: { id: one, reply_cover_hush_info: this.posts[one].covered ? { is_post_covered: true } : null } } })) },
    };
  }
  /** The codes of the posts that pass, newest first. */
  codes(passes: (post: Json, code: string) => unknown): string[] {
    return Object.keys(this.posts).filter((code) => passes(this.posts[code], code)).sort((a, b) => this.posts[b].at - this.posts[a].at);
  }
  /** A new post of the test account, by its publishing request. */
  publish(sent: Json, files: Json[] = []): Json {
    const code = `DNew${String(++this.next).padStart(7, "0")}`;
    const about = typeof sent.text_post_app_info === "string" ? JSON.parse(sent.text_post_app_info) : sent.text_post_app_info;
    const poll = sent.caption_add_on ? JSON.parse(sent.caption_add_on).poll : undefined;
    this.posts[code] = { by: ME, text: sent.caption, at: Math.floor(Date.now() / 1000), direct_reply_count: 0, repost_count: 0, quote_count: 0, like_count: 0, who: { 1: "accounts_you_follow", 2: "mentioned_only", 4: "followers_only" }[about.reply_control as number] ?? "everyone", ...(about.reply_id ? { answers: codeOf(about.reply_id) } : {}), ...(about.quoted_post_id ? { quotes: codeOf(about.quoted_post_id) } : {}), ...(about.tag_header ? { community: about.tag_header.display_text } : {}), ...(poll ? { poll: { finished: false, viewer_can_vote: false, viewer_vote: null, expires_at: DAY(21), tallies: poll.tallies.map((one: Json) => ({ ...one, count: 0 })) } } : {}), ...(files.length > 1 ? { carousel_media: files } : (files[0] ?? {})) };
    return { media: this.post(code), status: "ok" };
  }
}

const worlds = new WeakMap<object, Threads>();
/** The one invented Threads of a test file's fake. */
export function worldOf(fake: Fake): Threads {
  const known = worlds.get(fake.requests) ?? new Threads();
  worlds.set(fake.requests, known);
  return known;
}

/** A connection: these nodes, or the part of them behind the cursor `c<n>`. */
export function connection(all: Json[], { after = null, size = Number.POSITIVE_INFINITY }: { after?: string | null; size?: number } = {}): Json {
  const from = after ? Number(after.slice(1)) : 0;
  const to = Math.min(all.length, from + size);
  return { edges: all.slice(from, to).map((node) => ({ node, cursor: null })), page_info: { has_next_page: to < all.length, end_cursor: to < all.length ? `c${to}` : null } };
}
/** Threads of a list: each a short conversation. */
export const threadOf = (...posts: Json[]): Json => ({ id: `t-${posts[0].pk}`, __typename: "XDTThread", thread_items: posts.map((post) => ({ post, __typename: "XDTThreadItem" })) });

export const startPage = (world: Threads, signedIn = true): string =>
  `<!DOCTYPE html><html><script>["DTSGInitialData",[],{"token":"${signedIn ? world.token : ""}"},258]</script><script>{"viewer":{"fbid":"1${ME}","id":"${signedIn ? ME : ""}","is_private":true,"username":"${world.people[ME].username}"}}</script></html>`;
const html = (body: string): FakeResponse => ({ status: 200, headers: { "content-type": 'text/html; charset="utf-8"' }, body, unchecked: true });

/** An answer of Threads in the place of data: `errors` as it sends them. */
export const refuses = (message: string, severity = "CRITICAL"): FakeResponse => ({ body: { data: { data: null }, errors: [{ message, severity, description: message }] }, unchecked: true });

export interface Desk {
  world: Threads;
  /** Answer a GraphQL read from its variables; what is returned is filled up to the fixture's shape. Undefined: the next handler, then the fixture. */
  read: (id: string, answer: (variables: Json, request: FakeRequest) => Json) => void;
  /** Answer a GraphQL write and keep it in `world.writes`. */
  write: (id: string, answer?: (variables: Json, request: FakeRequest) => Json) => void;
}
export function deskOf(fake: Fake): Desk {
  const world = worldOf(fake);
  const answers = (id: string, keep: boolean, answer: (variables: Json, request: FakeRequest) => Json): void =>
    fake.handle(id, (request, fixture) => {
      const body = request.body as Json;
      if (body.fb_dtsg !== world.token || request.headers["x-csrftoken"] !== "test-csrf-91bc") return html(startPage(world));
      const variables = JSON.parse(body.variables ?? "{}");
      if (keep) world.writes.push({ of: id, sent: variables });
      const made = answer(variables, request);
      if (world.stumbles.delete(id)) return refuses("Error performing query.");
      if (made === undefined) return undefined;
      return made && "body" in made ? made : { body: { data: fill((fixture.response.shape as Json).data, made) } };
    });
  return { world, read: (id, answer) => answers(id, false, answer), write: (id, answer) => answers(id, true, (variables, request) => answer?.(variables, request) ?? {}) };
}

/** The requests every group shares: `src/api.ts`. */
export function installShared(fake: Fake): void {
  const { world, read, write } = deskOf(fake);
  read("person-name", ({ username }) => {
    const id = world.named(username);
    // Threads does not say by the name that somebody is there whom the account blocked.
    return { user: id && !world.people[id].state.blocking ? world.person(id) : null };
  });
  read("person-id", ({ userID }) => ({ user: world.people[userID] ? { ...world.person(userID), text_post_app_public_views: userID === ANN ? { text_post_app_public_view_count: "81234", text_post_app_public_view_count_start_date_str: "Nov 1", text_post_app_public_view_count_end_date_str: "Nov 30" } : null } : null }));
  read("people-blocked", ({ after }) => ({ results: connection(Object.keys(world.people).filter((id) => world.people[id].state.blocking).map((id) => world.person(id)), { after, size: 1 }) }));
  read("post-one", ({ postID }) => {
    const code = codeOf(postID);
    const there = world.posts[code] && !world.posts[code].archived;
    return { media: there ? world.post(code) : null, viewer: { user: world.person(ME) } };
  });
  read("post-below", ({ postID, sortOrder }) => {
    const code = codeOf(postID);
    const own = code === POEM ? [world.post(POEM2)] : [];
    const pinned = world.codes((post, one) => (post.answers === code && post.pinned_reply) || (code === POEM && one === PINNED));
    const direct = world.codes((post, one) => post.answers === code && !post.waits && one !== POEM2 && !pinned.includes(one));
    if (sortOrder === "TOP") direct.reverse();
    // Of the poem's replies the first part holds two; the rest comes behind the cursor.
    const rows = direct.map((one) => world.conversation(one));
    return { media: { id: postID, text_post_app_info: { id: postID, self_thread: { posts: connection(own), post_ids: { edges: [] } }, pinned_replies: { edges: pinned.map((one) => ({ node: world.conversation(one) })) }, direct_replies: connection(rows, { size: 2 }), has_unavailable_replies: code === POEM } } };
  });
  // A tab of a profile in two parts: the second behind the cursor.
  const tab = (id: string, of: (userID: string) => Json[]): void =>
    read(id, ({ userID, after }) => {
      const closed = world.people[userID].private && userID !== ME && !world.people[userID].state.following;
      return { mediaData: connection(closed ? [] : of(userID), { after, size: 2 }) };
    });
  tab("people-posts", (id) => (id === ANN ? [threadOf(world.post(POEM), world.post(POEM2)), threadOf(world.post(FILM)), threadOf(world.post(POLL))] : world.codes((post) => post.by === id && !post.answers && !post.archived).map((code) => threadOf(world.post(code)))));
  tab("people-replies", (id) => world.codes((post) => post.by === id && post.answers).map((code) => threadOf(world.post(world.posts[code].answers), world.post(code))));
  // A topic without members answers too: it is no community.
  read("communities-one", ({ tagName }) => {
    const about = Object.values(world.communities).find((one) => one.name === tagName.toLowerCase());
    return { community: about ? { ...world.tag(about.id), community_notable_users: about.community_notable_users ?? [] } : { ...world.topic(tagName), name: tagName.toLowerCase(), is_community: false }, viewer: { user: { id: "1", profile_tags: { edges: world.joined.map((id) => ({ node: world.tag(id) })) } } }, schedule: { nodes: [] } };
  });
  // An archived post answers no request for one post; it stands in the archive only.
  read("posts-archived", ({ after }) => ({ archivedPostsFeed: connection(world.codes((post) => post.archived).map((code) => threadOf(world.post(code))), { after, size: 1 }) }));
  read("my-feeds", () => ({ custom_feeds: { interest_feeds: Object.keys(world.feeds).filter((id) => world.feeds[id].by === ME || world.feeds[id].followed).map((id) => ({ id, feed_name: world.feedName(id), tag_community_info: null })) } }));
  write("post-delete", ({ mediaID }) => {
    delete world.posts[codeOf(mediaID)];
    return { data: { did_delete: true } };
  });

  // What makes a post is no GraphQL: a form, or JSON for several files, and the bytes of each file before it.
  const sizes: Record<string, Json> = {};
  fake.handle(["upload-picture", "upload-video"], (request) => {
    const given = JSON.parse(String(request.headers["x-instagram-rupload-params"]));
    world.writes.push({ of: request.fixture as string, sent: { ...given, bytes: request.raw.length, type: request.headers["x-entity-type"] } });
    if (Number(request.headers["x-entity-length"]) !== request.raw.length) return { status: 400, body: { debug_info: { message: "length" } }, unchecked: true };
    sizes[given.upload_id] = { ...(given.media_type === 2 ? film(`up${given.upload_id}`) : picture(`up${given.upload_id}`)), original_width: given.upload_media_width, original_height: given.upload_media_height };
    return { body: given.media_type === 2 ? { media_id: 1, status: "ok" } : { upload_id: given.upload_id, status: "ok" } };
  });
  fake.handle(["post-text", "post-file", "post-files"], (request, fixture) => {
    const body = request.body as Json;
    if (body.fb_dtsg !== world.token) return html(startPage(world));
    world.writes.push({ of: fixture.id, sent: body });
    const numbers: string[] = fixture.id === "post-files" ? body.children_metadata.map((one: Json) => one.upload_id) : fixture.id === "post-file" ? [body.upload_id] : [];
    if (numbers.some((one) => !sizes[one])) return { status: 400, body: { message: "media not found", status: "fail" }, unchecked: true };
    const made = world.publish(body, numbers.map((one) => sizes[one]));
    if (world.stumbles.delete(fixture.id)) return { status: 500, body: { message: "Please try again", status: "fail" }, unchecked: true };
    return { body: fill(fixture.response.shape, made) };
  });
}

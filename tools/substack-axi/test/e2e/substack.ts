import type { Fake, FakeRequest, FakeResponse } from "axi-site-kit/testing";

/**
 * An invented Substack: three writers, two publications, their posts, notes and comments, and one account that reads them.
 * It keeps what the writes change, so a command that reads its change back sees it. The answers are filled up to the shapes
 * of the fixtures: a builder names only what matters, and everything else the real site sends is there, empty.
 */
export type Json = any;

export const ME = 1001;
export const [ANN, BO, CEM] = [31, 32, 33] as const;
export const [HERBS, SHIPS] = [501, 502] as const;
/** Posts: two of Herb Letter, one of Ship News for paying readers. */
export const [MINT, SAGE, KEEL] = [901, 902, 903] as const;
/** A note of Bo with everything on it, a reply to it, an own note, an own comment under a post, and a comment of Ann there. */
export const [NOTE, REPLY, OWN, COMMENT, REMARK] = [701, 702, 703, 704, 705] as const;
export const DAY = (n: number, hour = 9): string => new Date(Date.UTC(2026, 10, n, hour, 30)).toISOString();

export const tree = (text: string): Json => ({ type: "doc", content: text.split("\n\n").map((line) => ({ type: "paragraph", content: [{ type: "text", text: line }] })) });
export const plain = (doc: Json): string => (doc?.content ?? []).map((one: Json) => (one.content ?? []).map((piece: Json) => piece.text ?? "").join("")).join("\n\n");

/** Substack keeps no words on a link: it puts the address in their place. */
export const kept = (doc: Json): Json => (Array.isArray(doc) ? doc.map(kept) : doc && typeof doc === "object" ? { ...doc, ...(doc.marks?.[0]?.type === "link" ? { text: doc.marks[0].attrs.href } : {}), ...(doc.content ? { content: kept(doc.content) } : {}) } : doc);

/** `values` filled up to `shape`: every member the site always sends is there. */
export function fill(shape: Json, values: Json): Json {
  if (values === undefined) {
    if (Array.isArray(shape)) return [];
    if (shape && typeof shape === "object") return "*" in shape ? {} : fill(shape, {});
    const kinds = String(shape).split("|");
    return kinds.includes("null") ? null : kinds.includes("string") ? "" : kinds.includes("number") ? 0 : kinds.includes("boolean") ? false : null;
  }
  if (values === null || typeof values !== "object") return values;
  if (Array.isArray(values)) return Array.isArray(shape) && shape.length ? values.map((one) => fill(shape[0], one)) : values;
  if (!shape || typeof shape !== "object" || Array.isArray(shape)) return values;
  if ("*" in shape) return Object.fromEntries(Object.entries(values).map(([key, one]) => [key, fill(shape["*"], one)]));
  const out: Json = { ...values };
  for (const [name, inner] of Object.entries(shape)) {
    const key = name.replace(/\?$/, "");
    if (key in values) out[key] = fill(inner, values[key]);
    else if (key === name) out[key] = fill(inner, undefined);
  }
  return out;
}

export class Substack {
  people: Record<number, Json> = {
    [ME]: { id: ME, name: "Sample Reader", handle: "sample_reader", bio: "Reads a lot" },
    [ANN]: { id: ANN, name: "Ann Herb", handle: "herb_ann", bio: "Grows things", can_dm: true, publication: HERBS, subscriberCount: "1200", subscriberCountString: "1.2K subscribers", followerCount: 340, links: [{ label: "Garden", value: "https://garden.example", url: "https://garden.example", type: "website" }] },
    [BO]: { id: BO, name: "Bo Sails", handle: "bo_sails", bio: "Ships and the sea", can_dm: true, publication: SHIPS, followerCount: 12 },
    [CEM]: { id: CEM, name: "Cem Quiet", handle: "cem_quiet", bio: null, can_dm: false, followerCount: 0 },
  };
  pubs: Record<number, Json> = {
    [HERBS]: { id: HERBS, name: "Herb Letter", subdomain: "herbs", custom_domain: null, hero_text: "One herb a week", author_name: "Ann Herb", created_at: DAY(1), payments_state: "disabled", language: "en", rankingDetailFreeIncluded: "Over 1,000 subscribers", author: ANN },
    [SHIPS]: { id: SHIPS, name: "Ship News", subdomain: "ships", custom_domain: "www.ships.example", hero_text: "What floats", author_name: "Bo Sails", created_at: DAY(2), payments_state: "enabled", language: "en", plans: [{ id: "a", object: "plan", active: true, amount: 700, currency: "usd", interval: "month" }, { id: "b", object: "plan", active: false, amount: 1, currency: "usd", interval: "year" }], author: BO },
  };
  posts: Record<number, Json> = {
    [MINT]: { id: MINT, publication_id: HERBS, title: "Mint", subtitle: "It spreads", slug: "mint", type: "newsletter", audience: "everyone", post_date: DAY(10), wordcount: 97, body_html: "<h2>Where</h2><p>Mint grows <strong>everywhere</strong>.</p><ul><li>in pots</li><li>in beds</li></ul>", next_post_slug: "sage", previous_post_slug: null, reaction_count: 51, comment_count: 23, restacks: 14, by: ANN, postTags: [{ id: "t1", publication_id: HERBS, name: "Growing", slug: "growing", hidden: false }] },
    [SAGE]: { id: SAGE, publication_id: HERBS, title: "Sage", subtitle: "It heals", slug: "sage", type: "podcast", audience: "everyone", post_date: DAY(17), wordcount: 1800, podcast_url: "https://files.example/sage.mp3", podcast_duration: 61, body_html: `<p>${"Sage is grey. ".repeat(600)}The end.</p>`, previous_post_slug: "mint", next_post_slug: null, reaction_count: 42, comment_count: 31, restacks: 12, by: ANN },
    [KEEL]: { id: KEEL, publication_id: SHIPS, title: "The keel", subtitle: "Below the water", slug: "the-keel", type: "newsletter", audience: "only_paid", post_date: DAY(18), wordcount: 2000, body_html: "<p>The keel is the free beginning.</p>", reaction_count: 27, comment_count: 16, restacks: 8, by: BO, write_comment_permissions: "none" },
  };
  notes: Record<number, Json> = {
    [NOTE]: { id: NOTE, user_id: BO, body_json: tree("Which wood?\n\nTell me."), date: DAY(18, 12), reaction_count: 37, children_count: 6, descendants_count: 9, restacks: 4, ancestor_path: "", reply_minimum_role: "everyone", attachments: [{ id: "poll-1", type: "poll", options: [{ id: 1, label: "Oak", votes: 13 }, { id: 2, label: "Pine", votes: 5 }], totalVotes: 18, endsAt: DAY(30), myVoteOptionId: null }, { id: "img-1", type: "image", imageUrl: "https://files.example/oak.png", imageWidth: 40, imageHeight: 30 }] },
    [REPLY]: { id: REPLY, user_id: ANN, body_json: tree("Oak, of course"), date: DAY(18, 13), ancestor_path: `${NOTE}`, reply_minimum_role: "only_me", reaction_count: 21, children_count: 3, descendants_count: 7, restacks: 11 },
    [OWN]: { id: OWN, user_id: ME, body_json: tree("My own note"), date: DAY(19), reaction_count: 25, children_count: 2, descendants_count: 8, restacks: 10, ancestor_path: "", reply_minimum_role: "everyone", attachments: [{ id: "link-1", type: "link", linkMetadata: { url: "https://garden.example", host: "garden.example", title: "Garden" } }] },
    [COMMENT]: { id: COMMENT, user_id: ME, body_json: tree("My own comment"), date: DAY(11), ancestor_path: `${REMARK}`, post_id: MINT, publication_id: HERBS, reaction_count: 17, children_count: 5, descendants_count: 15, restacks: 19 },
    [REMARK]: { id: REMARK, user_id: ANN, body_json: tree("A remark"), date: DAY(10, 11), ancestor_path: "", post_id: MINT, publication_id: HERBS, reaction_count: 29, children_count: 4, descendants_count: 13, restacks: 20 },
  };
  drafts: Record<number, Json> = {};
  /** What the account did. */
  liked = new Set<string>();
  saved = new Set<string>();
  restacked = new Set<string>();
  following = new Set<number>([ANN]);
  /** Every write that reached the site, in order: the fixture, what stood in the path and the body. */
  writes: Array<{ of: string; path: string; body: Json }> = [];
  attachments: Record<string, Json> = {};
  next = 800;
  /** The host a publication answers at now: its next answer sends there. */
  moved: string | undefined;
  /** A publication that moved: its old host sends a request on to the new one, once after a test set `moved`. */
  elsewhere(path: string): FakeResponse | undefined {
    const to = this.moved;
    this.moved = undefined;
    return to ? { status: 301, headers: { location: `https://${to}${path}` }, body: "" } : undefined;
  }
  /** Every publication has a host of its own; the fake has one for all of them, and answers there for this one. */
  here: number = HERBS;

  person(id: number): Json {
    const { publication, links, ...one } = this.people[id] ?? {};
    const pub = publication ? this.pubs[publication] : undefined;
    return { ...one, ...(links ? { userLinks: links } : {}), slug: String(one.handle).replace("_", "-"), isFollowing: this.following.has(id), is_following: this.following.has(id), ...(pub ? { primaryPublication: { ...this.short(pub.id), user_id: id }, publicationUsers: [{ id: 1, user_id: id, publication_id: pub.id, role: "admin", public: true, publication: this.short(pub.id) }] } : {}) };
  }
  /** A publication as it stands beside something else. */
  short(id: number): Json {
    const { id: _id, name, subdomain, custom_domain, payments_state, hero_text, created_at } = this.pubs[id];
    return { id, name, subdomain, ...(custom_domain ? { custom_domain } : {}), payments_state, hero_text, created_at };
  }
  pub(id: number): Json {
    const { author, ...one } = this.pubs[id];
    return { type: "newsletter", hostname: one.custom_domain ?? `${one.subdomain}.substack.com`, copyright: one.author_name, ...one };
  }
  by(id: number): Json {
    const { name, handle, bio } = this.people[id];
    return { id, name, handle, bio };
  }
  post(id: number): Json {
    const { by, ...one } = this.posts[id];
    const pub = this.pubs[one.publication_id];
    return { canonical_url: `https://${pub.custom_domain ?? `${pub.subdomain}.substack.com`}/p/${one.slug}`, write_comment_permissions: "everyone", updated_at: one.post_date, language: "en", ...one, publishedBylines: [this.by(by)], reaction: this.liked.has(`p-${id}`), is_saved: this.saved.has(`p-${id}`), restacked: this.restacked.has(`p-${id}`) };
  }
  /** The posts of a publication, newest first. */
  archive(pub: number): Json[] {
    return Object.values(this.posts).filter((one) => one.publication_id === pub).sort((a, b) => (a.post_date < b.post_date ? 1 : -1)).map((one) => this.post(one.id));
  }
  note(id: number): Json {
    const one = this.notes[id];
    const { name, handle, bio } = this.people[one.user_id];
    return { type: one.post_id ? "comment" : "feed", status: "published", language: "en", reaction_count: 0, children_count: 0, descendants_count: 0, restacks: 0, attachments: [], post_id: null, publication_id: null, ...one, body: plain(one.body_json), name, handle, bio, ...(this.liked.has(`c-${id}`) ? { reaction: "❤" } : {}), restacked: this.restacked.has(`c-${id}`) };
  }
  noteItem(id: number, more: Json = {}): Json {
    return { entity_key: `c-${id}`, type: "comment", comment: this.note(id), publication: null, post: null, parentComments: [], canReply: this.notes[id].reply_minimum_role !== "only_me", context: { type: "note", timestamp: this.notes[id].date, users: [] }, ...more };
  }
  postItem(id: number, more: Json = {}): Json {
    return { entity_key: `p-${id}`, type: "post", post: this.post(id), publication: this.pub(this.posts[id].publication_id), comment: null, canReply: true, context: { type: "post", timestamp: this.posts[id].post_date, users: [] }, ...more };
  }
}

const worlds = new WeakMap<object, Substack>();
/** The one invented Substack of a test file's fake. */
export function worldOf(fake: Fake): Substack {
  const known = worlds.get(fake.requests) ?? new Substack();
  worlds.set(fake.requests, known);
  return known;
}

/** The number at a place of the address: the last part, or `back` places before it. */
export const idIn = (request: FakeRequest, back = 0): number => Number(request.path.split("/").at(-1 - back)?.replace(/^\w-/, ""));
export const missing = (value: unknown): FakeResponse => ({ status: 400, body: { errors: [{ location: "params", param: "id", value, msg: "Invalid value" }] } });

export interface Desk {
  world: Substack;
  /** Answer a read: what is returned is filled up to the fixture's shape. Undefined: the next handler, then the fixture. */
  read: (id: string, answer: (request: FakeRequest) => Json) => void;
  /** Answer a write and keep it in `world.writes`. */
  write: (id: string, answer?: (request: FakeRequest) => Json) => void;
}
export function deskOf(fake: Fake): Desk {
  const world = worldOf(fake);
  const reply = (made: Json, shape: Json): FakeResponse | undefined => (made === undefined ? undefined : typeof made?.status === "number" && "body" in made ? made : { body: shape === null ? "" : fill(shape, made) });
  return {
    world,
    read: (id, answer) => fake.handle(id, (request, fixture) => reply(answer(request), fixture.response.shape)),
    write: (id, answer) =>
      fake.handle(id, (request, fixture) => {
        world.writes.push({ of: id, path: request.path, body: request.body ?? null });
        return reply(answer?.(request) ?? {}, fixture.response.shape);
      }),
  };
}

/** The requests every group shares: `src/api.ts`. */
export function installShared(fake: Fake): void {
  const { world, read, write } = deskOf(fake);
  // A publication's own host gets no session: these are public there.
  fake.allowAnonymous(["post-slug", "publication-newest"]);
  read("me", () => world.person(ME));
  read("person-one", (request) => {
    const handle = request.path.split("/").at(-2)?.toLowerCase();
    const found = Object.values(world.people).find((one) => one.handle === handle);
    if (!found) return { status: 404, body: { error: "Not found" } };
    return { ...world.person(found.id), ...(found.id === ME ? { subscriptions: [{ user_id: ME, id: 61, visibility: "public", membership_state: "free_signup", publication: world.short(HERBS) }] } : {}), ...(found.id === BO ? { mutualsContext: { type: "following", users: [world.by(ANN)], total: 3 } } : {}) };
  });
  read("post-one", (request) => {
    const id = idIn(request);
    return world.posts[id] ? { post: world.post(id), publication: world.pub(world.posts[id].publication_id) } : missing(id);
  });
  read("post-slug", (request) => {
    const gone = world.elsewhere(request.path);
    if (gone) return gone;
    const found = Object.values(world.posts).find((one) => one.slug === request.path.split("/").at(-1));
    return found ? world.post(found.id) : { status: 404, body: { error: "Post not found" } };
  });
  read("note-one", (request) => {
    const id = idIn(request);
    if (!world.notes[id]) return missing(id);
    const above = String(world.notes[id].ancestor_path).split(".").filter(Boolean).map((one) => world.note(Number(one)));
    const post = world.notes[id].post_id;
    return { item: world.noteItem(id, { parentComments: above, ...(post ? { post: world.post(post), publication: world.pub(world.posts[post].publication_id) } : {}) }) };
  });
  read("publication-one", (request) => {
    const id = idIn(request);
    return world.pubs[id] ? { pub: world.pub(id), isContributor: false, isSubscribed: id === HERBS } : missing(id);
  });
  read("publication-newest", ({ path }) => world.elsewhere(path) ?? ({ posts: world.archive(world.here).slice(0, 1) }));
  read("reaction-names", () => ({ suggestedReactionTypes: ["thumbs_up", "upvote"], categories: [], reactionTypes: { ant: "🐜", thumbs_up: "👍", upvote: "🔼", ...Object.fromEntries(Array.from({ length: 50 }, (_, i) => [`sign_${i}`, `s${i}`])) } }));
  write("note-image", () => ({ id: 1, url: "https://files.example/upload.png", imageWidth: 1, imageHeight: 1 }));
  write("note-attach", (request) => {
    const id = `at-${Object.keys(world.attachments).length + 1}`;
    const { type, url } = request.body as Json;
    world.attachments[id] = { id, type, ...(type === "image" ? { imageUrl: url, imageWidth: 1, imageHeight: 1 } : type === "link" ? { linkMetadata: { url, host: new URL(url).host, title: "A page" } } : { options: [], totalVotes: 0 }) };
    return world.attachments[id];
  });
  write("note-poll", (request) => {
    const id = request.path.split("/").at(-2) as string;
    const { options, expiry } = request.body as Json;
    return Object.assign(world.attachments[id], { options: options.map((label: string, i: number) => ({ id: i + 1, label, votes: 0 })), expiry, endsAt: DAY(30), myVoteOptionId: null });
  });
  write("note-draft", (request) => {
    const { attachmentIds = [], replyMinimumRole, ...sent } = request.body as Json;
    const bodyJson = kept(sent.bodyJson);
    const id = world.next++;
    const { name } = world.people[ME];
    world.drafts[id] = { id, user_id: ME, name, body: plain(bodyJson), body_json: bodyJson, type: "feed", status: "draft", date: DAY(20), reply_minimum_role: replyMinimumRole, trigger_at: null, attachments: attachmentIds.map((one: string) => world.attachments[one]) };
    return world.drafts[id];
  });
}

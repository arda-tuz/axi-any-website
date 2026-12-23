import { dict, dicts, fail, flagString, head, htmlText, moves, num, place, str, view, type Action, type Command, type Dict, type Group, type Output } from "axi-site-kit";
import { defineChange, defineSwitch } from "../../change.ts";
import { BIN, feedRow, HOME, OPEN_ITEM, postRow, pubKey, pubRow, pubUrl, short, when, who, type Row } from "../../format.ts";
import { defineList, repeat, tabRow } from "../../listing.ts";
import { ofPub, PUB, pubPage, spaceFor } from "../../refs.ts";
import { api as shared } from "../../api.ts";
import { site } from "../../site.ts";
import { api } from "./api.ts";

/** A publication (importai.substack.com, or a domain of its own) and the account's subscription to it. */
const tabs = (key: string, current: string): string => tabRow(current, [["Publication", `pub view ${key}`], ["Posts", `pub posts ${key}`], ["Recommends", `pub recommends ${key}`], ["Lists", `pub lists ${key}`], ["Writers", `pub people ${key}`]]);
const one = (id: string): Promise<Dict> => shared.call("publication-one", { path: { id } }).then(dict);
const mine = async (): Promise<Dict> => dict(await api.call("pub-mine"));
/** The account's own line about a publication; undefined: no subscription. */
const subscription = async (id: string): Promise<Dict | undefined> => dicts((await mine()).subscriptions).find((row) => str(row.publication_id) === id);
const KINDS: Record<string, string> = { free_signup: "free", subscribed: "paid", comp: "given" };
const membership = (row: Dict): string => KINDS[str(row.membership_state)] ?? str(row.membership_state, "-");

const read: Command = {
  spec: { path: "pub view", screen: "item", summary: "A publication: what it is about, who writes it, what it costs, and your subscription", positionals: [PUB], examples: [`${BIN} pub importai`, `${BIN} pub view https://www.interconnects.ai`] },
  run: async (parsed) => {
    const [{ id, answer }, own] = await Promise.all([ofPub(parsed.positionals[0] ?? "", one), mine()]);
    const pub = dict(answer.pub);
    const key = pubKey(pub);
    const row = dicts(own.subscriptions).find((line) => str(line.publication_id) === id);
    const plans = dicts(pub.plans).filter((plan) => plan.active !== false).map((plan) => `${num(plan.amount) / 100} ${str(plan.currency).toUpperCase()} a ${str(plan.interval)}`);
    const actions: Action[] = [
      { action: "see its posts", command: `${BIN} pub posts ${key}` },
      { action: "search in it", command: `${BIN} pub posts ${key} --search "<words>"` },
      ...(row
        ? [
            { action: "end the subscription", command: `${BIN} pub unsubscribe ${key}` },
            { action: row.email_disabled ? "get its e-mails again" : "get no more e-mails, and stay subscribed", command: `${BIN} pub ${row.email_disabled ? "emails-on" : "emails-off"} ${key}` },
          ]
        : [{ action: "subscribe for free", command: `${BIN} pub subscribe ${key}` }]),
    ];
    return {
      ...head(view(`the publication ${key}`), { page: pubUrl(pub), tabs: tabs(key, "Publication") }),
      publication: {
        id: key,
        name: str(pub.name),
        number: str(pub.id),
        about: htmlText(str(pub.hero_text)) || "-",
        by: str(dict(pub.author).name) ? who(dict(pub.author)) : str(pub.author_name) || str(pub.copyright) || "-",
        since: when(pub.created_at).slice(0, 10),
        subscribers: str(pub.rankingDetailFreeIncluded) || str(pub.freeSubscriberCount) || "-",
        payments: pub.payments_state === "enabled" ? plans.join(", ") || "takes paid subscriptions" : "free only",
        ...(str(pub.language) ? { language: str(pub.language) } : {}),
        ...(dicts(pub.sections).length ? { sections: dicts(pub.sections).map((section) => str(section.name)).join(", ") } : {}),
        you: row ? `subscribed (${membership(row)}) since ${when(row.created_at).slice(0, 10)}, e-mails ${row.email_disabled ? "off" : "on"}, ${str(row.visibility)} on your profile` : answer.isContributor ? "you write here" : "not subscribed (or its e-mails are off: Substack does not tell the two apart)",
      },
      ...place(site, key),
      ...moves(actions, pub.payments_state === "enabled" ? ["a paid subscription: paying is done by you, in the browser"] : []),
    } as Output;
  },
};

const SORTS = ["new", "top", "community"];
const posts = defineList(
  {
    path: "pub posts",
    summary: "The posts of a publication: newest, most liked, or those with some words",
    name: "posts",
    noun: "post",
    per: "20 posts",
    columns: ["at", "title", "subtitle", "for", "words", "likes", "comments", "you"],
    more: ["by", "kind", "restacks"],
    positionals: [PUB],
    flags: [
      { name: "sort", type: "string", value: "<order>", desc: "new (default), top: most liked, community: most discussed", choices: SORTS },
      { name: "search", type: "string", value: "<words>", desc: "Only posts with these words" },
    ],
    examples: [`${BIN} pub posts importai`, `${BIN} pub posts importai --search "robots" --limit 5`, `${BIN} pub posts www.interconnects.ai/ --sort top`],
  },
  async (parsed, full) => {
    const space = await spaceFor(parsed.positionals[0] ?? "");
    const sort = flagString(parsed, "sort") ?? "new";
    const search = flagString(parsed, "search")?.trim() ?? "";
    return {
      list: `pub posts ${space} ${sort} ${search}`,
      view: view(`posts of ${space}${search ? ` with "${search}"` : ""}`, search ? "as Substack ranks them" : { new: "newest first", top: "most liked first", community: "most discussed first" }[sort]),
      ask: (cursor, missing) => api.call("pub-archive", { space, query: { sort, search, limit: String(Math.min(missing ?? 20, 20)), ...(cursor ? { cursor } : {}) } }),
      rows: (page) => dicts(page.posts).map((post) => postRow(post, { subdomain: space }, full)),
      next: (page) => str(page.nextCursor),
      page: pubPage(space, `/archive${sort === "new" ? "" : `?sort=${sort}`}`),
      tabs: tabs(space, "Posts"),
      open: `${BIN} post view <id>`,
      command: `${BIN} pub posts ${space}${repeat(parsed, ["sort", "search"])}`,
      emptyScope: `in ${space}${search ? ` for "${search}"` : ""}`,
    };
  },
);

/** Substack refuses more of a list in one answer and has no second part. */
const MOST = 20;
const inList = (id: string, list: string): Promise<Dict> => api.call("pub-one-list", { path: { id, list }, query: { sample_recommendation_count: String(MOST) } }).then(dict);
/**
 * Everything a publication recommends, from the two places that each hold a part of it: `/recommendations/from` leaves out what
 * the account subscribes to, and the list with the number 0 has everything but ends after 20.
 */
async function recommendations(id: string): Promise<Dict> {
  const [others, first] = await Promise.all([api.call("pub-recommends", { path: { id } }).then(dicts), inList(id, "0")]);
  const top = dicts(first.sample_recommendations);
  const known = new Set(top.map((row) => str(dict(row.recommendedPublication).id)));
  return { rows: [...top, ...others.filter((row) => !known.has(str(dict(row.recommendedPublication).id)))], counted: num(first.item_count) };
}
const recommendRow = (row: Dict, full: boolean): Row => ({ ...pubRow(dict(row.recommendedPublication), full), words: short(row.description, full) });
const recommends = defineList(
  { path: "pub recommends", summary: "The publications a publication recommends", name: "publications", noun: "publication", per: "all of them", columns: ["name", "by", "about", "address"], more: ["words"], positionals: [PUB], examples: [`${BIN} pub recommends pragmaticengineer`] },
  async (parsed, full) => {
    const given = parsed.positionals[0] ?? "";
    const { id, answer } = await ofPub(given, recommendations);
    const space = await spaceFor(given);
    const missing = num(answer.counted) - dicts(answer.rows).length;
    return {
      list: `pub recommends ${id}`,
      view: view(`publications ${space} recommends`, "as the publication ranks them"),
      ask: async () => answer,
      rows: (page) => dicts(page.rows).map((row) => recommendRow(row, full)),
      total: (page) => num(page.counted),
      ...(missing > 0 ? { extra: () => ({ not_shown: `${missing} you subscribe to: Substack names them only among the first ${MOST}. \`${BIN} pub list\` has your subscriptions` }) } : {}),
      page: pubPage(space, "/recommendations"),
      tabs: tabs(space, "Recommends"),
      open: `${BIN} pub view <id>`,
      command: `${BIN} pub recommends ${space}`,
    };
  },
);

const LIST = { name: "list", desc: "A list: its number or its short name, from `pub lists`", required: true };
/** The lists a publication keeps: "Recommendations" (number 0), and those it made itself. */
const lists = defineList(
  { path: "pub lists", summary: "The lists of publications a publication keeps", name: "lists", noun: "list", per: "all of them", columns: ["name", "about", "holds"], more: ["short_name", "since"], positionals: [PUB], examples: [`${BIN} pub lists creatoreconomy`] },
  async (parsed, full) => {
    const { id, answer } = await ofPub(parsed.positionals[0] ?? "", async (one_) => dict(await api.call("pub-lists", { path: { id: one_ } })));
    const key = parsed.positionals[0] ?? id;
    return {
      list: `pub lists ${id}`,
      view: view(`lists of ${key}`, "as Substack orders them"),
      ask: async () => answer,
      rows: (page) => dicts(page.lists).map((row) => ({ id: str(row.id), name: str(row.name), about: short(row.description, full) || "-", holds: `${num(row.item_count)} ${num(row.item_count) === 1 ? "publication" : "publications"}`, short_name: str(row.slug, "-"), since: when(row.created_at).slice(0, 10) || "-" })),
      page: pubPage(await spaceFor(key), "/recommendations"),
      tabs: tabs(key, "Lists"),
      open: `${BIN} pub one-list ${key} <id>`,
      command: `${BIN} pub lists ${key}`,
    };
  },
);
/** A list by its number or short name; Substack itself takes the number only. */
const listed = async (given: string, list: string): Promise<{ id: string; list: string }> => {
  if (/^\d+$/.test(list)) return ofPub(given, async (id) => ({ id })).then(({ id }) => ({ id, list }));
  const { id, answer } = await ofPub(given, async (one_) => dict(await api.call("pub-lists", { path: { id: one_ } })));
  const found = dicts(answer.lists).find((row) => str(row.slug) === list) ?? fail("NOT_FOUND", `${given} has no list '${list}'`, [`Its lists: ${dicts(answer.lists).map((row) => `${str(row.id)} "${str(row.name)}"`).join(", ") || "none"}`]);
  return { id, list: str(found.id) };
};
const oneList = defineList(
  { path: "pub one-list", summary: "What is in a list of a publication", name: "publications", noun: "publication", per: "all of them", columns: ["name", "by", "about", "address"], more: ["words"], positionals: [PUB, LIST], examples: [`${BIN} pub one-list creatoreconomy 63`] },
  async (parsed, full) => {
    const key = parsed.positionals[0] ?? "";
    const { id, list } = await listed(key, parsed.positionals[1] ?? "");
    const answer = await inList(id, list);
    return {
      list: `pub one-list ${id} ${list}`,
      view: view(`list "${str(answer.name)}" of ${key}`, "as the publication ranks them"),
      ask: async () => answer,
      rows: (page) => dicts(page.sample_recommendations).map((row) => recommendRow(row, full)),
      total: (page) => num(page.item_count),
      extra: (page) => (num(page.item_count) > MOST ? { not_shown: `Substack gives the first ${MOST} of a list${list === "0" ? `; the rest: \`${BIN} pub recommends ${key}\`` : ""}` } : {}),
      page: pubPage(await spaceFor(key), "/recommendations"),
      tabs: tabRow("What is in it", [["What is in it", `pub one-list ${key} ${list}`], ["Newest posts", `pub list-feed ${key} ${list}`], ["All lists", `pub lists ${key}`]]),
      open: `${BIN} pub view <id>`,
      command: `${BIN} pub one-list ${key} ${list}`,
    };
  },
);
const listFeed = defineList(
  { path: "pub list-feed", summary: "The newest posts of the publications in a list", name: "items", noun: "item", per: "20 posts", columns: ["by", "at", "text", "has", "likes", "replies", "restacks", "you"], positionals: [PUB, LIST], examples: [`${BIN} pub list-feed creatoreconomy 63`] },
  async (parsed, full) => {
    const key = parsed.positionals[0] ?? "";
    const { id, list } = await listed(key, parsed.positionals[1] ?? "");
    return {
      list: `pub list-feed ${id} ${list}`,
      view: view(`newest posts of list ${list} of ${key}`, "newest first"),
      ask: (cursor) => api.call("pub-list-feed", { path: { id, list }, ...(cursor ? { query: { cursor } } : {}) }),
      rows: (page) => dicts(page.items).map((item) => feedRow(item, full)),
      next: (page) => str(page.nextCursor),
      page: pubPage(await spaceFor(key), "/recommendations"),
      tabs: tabRow("Newest posts", [["What is in it", `pub one-list ${key} ${list}`], ["Newest posts", `pub list-feed ${key} ${list}`], ["All lists", `pub lists ${key}`]]),
      open: OPEN_ITEM,
      command: `${BIN} pub list-feed ${key} ${list}`,
    };
  },
);

const people = defineList(
  { path: "pub people", summary: "Who writes a publication", name: "people", noun: "person", nouns: "people", per: "all of them", columns: ["name", "role", "bio"], positionals: [PUB], examples: [`${BIN} pub people importai`] },
  async (parsed, full) => {
    const space = await spaceFor(parsed.positionals[0] ?? "");
    return { list: `pub people ${space}`, view: view(`people of ${space}`, "as the publication ranks them"), ask: async () => ({ people: await api.call("pub-people", { space }) }), rows: (page) => dicts(page.people).map((person) => ({ id: str(person.handle) ? `@${str(person.handle)}` : str(person.id ?? person.user_id), name: str(person.name), role: str(person.role, "-"), bio: short(person.bio, full, 160) })), page: pubPage(space, "/about"), tabs: tabs(space, "Writers"), open: `${BIN} people view <id>`, command: `${BIN} pub people ${space}` };
  },
);

const list = defineList(
  { path: "pub list", summary: "The publications you subscribe to", name: "publications", noun: "subscription", per: "all of them", columns: ["name", "membership", "since", "emails", "on_profile"], more: ["address"], examples: [`${BIN} pub list`] },
  async () => ({
    list: "pub list",
    view: view("publications you subscribe to", "as Substack orders them"),
    ask: () => api.call("pub-mine"),
    rows: (page) =>
      dicts(page.subscriptions).map((row) => {
        const pub = dicts(page.publications).find((item) => item.id === row.publication_id) ?? {};
        return { id: pubKey(pub) === "-" ? str(row.publication_id) : pubKey(pub), name: str(pub.name, "-"), membership: membership(row), since: when(row.created_at).slice(0, 10), emails: row.email_disabled ? "off" : "on", on_profile: str(row.visibility, "-"), address: pubUrl(pub) };
      }),
    page: `${HOME}/settings`,
    open: `${BIN} pub view <id>`,
    command: `${BIN} pub list`,
    help: [`Run \`${BIN} pub posts <id>\` for the posts of one, \`${BIN} inbox\` for the newest of all`],
  }),
);

const named = async (given: string): Promise<{ id: string; pub: Dict; key: string; words: string }> => {
  const { id, answer } = await ofPub(given, one);
  const pub = dict(answer.pub);
  return { id, pub, key: pubKey(pub), words: `the publication ${pubKey(pub)} "${str(pub.name)}"` };
};
const held = async (id: string, words: string): Promise<Dict> => (await subscription(id)) ?? fail("NOT_FOUND", `you are not subscribed to ${words}`);

const subscribe = defineChange(api, {
  spec: { path: "pub subscribe", summary: "Subscribe to a publication for free; its posts come by e-mail and into the inbox", positionals: [PUB], notes: ["The free subscription only; the writer gets your e-mail address, as on the page"], examples: [`${BIN} pub subscribe importai`] },
  plan: async (parsed) => {
    const { id, key, words } = await named(parsed.positionals[0] ?? "");
    const state = async (): Promise<Record<string, string>> => ({ subscribed: (await subscription(id)) ? "yes" : "no" });
    const [first, email] = await Promise.all([state(), api.call("my-address").then((page) => str(dict(dict(page).user).email))]);
    return { target: words, effect: "subscribe for free", operation: "pub-subscribe", input: { body: { publication_id: Number(id), email, source: "reader2-profile", noWelcomeEmail: true } }, done: "subscribed", sets: { subscribed: "yes" }, first, read: state, settle: true, noop: (before) => (before.subscribed === "yes" ? "you subscribe already" : undefined), check: `${BIN} pub view ${key}`, help: [`Undo: \`${BIN} pub unsubscribe ${key}\``] };
  },
});
const unsubscribe = defineChange(api, {
  spec: { path: "pub unsubscribe", summary: "End a free subscription", positionals: [PUB], notes: ["A paid one is ended in the browser, where the page says what happens to the rest of the time"], examples: [`${BIN} pub unsubscribe importai`] },
  plan: async (parsed) => {
    const { id, key, words } = await named(parsed.positionals[0] ?? "");
    const row = await subscription(id);
    if (row && membership(row) === "paid") fail("FORBIDDEN", `your subscription to ${words} is a paid one: this command ends free ones only`, [`End it on ${HOME}/settings`]);
    const state = async (): Promise<Record<string, string>> => ({ subscribed: (await subscription(id)) ? "yes" : "no" });
    return { target: words, effect: "end the free subscription", operation: "pub-unsubscribe", input: { body: { publication_id: Number(id), source: "reader_library" } }, done: "ended the subscription", sets: { subscribed: "no" }, first: { subscribed: row ? "yes" : "no" }, read: state, settle: true, noop: () => (row ? undefined : "you are not subscribed"), check: `${BIN} pub list`, help: [`Undo: \`${BIN} pub subscribe ${key}\``] };
  },
});

const [emailsOff, emailsOn] = defineSwitch(api, {
  on: "pub emails-off",
  off: "pub emails-on",
  state: "emails_off",
  summaries: ["Get no more e-mails from a publication, and stay subscribed", "Get the e-mails of a publication again"],
  positional: PUB,
  example: "pragmaticengineer",
  notes: ["Without its e-mails Substack shows a free subscription nowhere, as if it had ended; `pub emails-on` brings it back with its old date"],
  operations: ["pub-emails", "pub-emails"],
  read: async (given, off) => {
    const { id, key, words } = await named(given);
    const silent = (row: Dict | undefined): boolean => !row || Boolean(row.email_disabled);
    const now = silent(off ? await held(id, words) : await subscription(id));
    return { target: `your subscription to ${words}`, now, ref: key, check: `${BIN} pub view ${key}`, input: { body: { publication_id: Number(id), email_disabled: off, source: "reader_library" } }, again: async () => silent(await subscription(id)) };
  },
});
const [hide, show] = defineSwitch(api, {
  on: "pub hide",
  off: "pub show",
  state: "hidden_on_profile",
  summaries: ["Hide a subscription on your profile", "Show a subscription on your profile"],
  positional: PUB,
  example: "pragmaticengineer",
  operations: ["pub-visibility", "pub-visibility"],
  read: async (given, on) => {
    const { id, key, words } = await named(given);
    const row = await held(id, words);
    return { target: `your subscription to ${words}`, now: row.visibility === "private", ref: key, check: `${BIN} pub list`, input: { path: { id: str(row.id) }, body: { visibility: on ? "private" : "public" } }, again: async () => (await held(id, words)).visibility === "private" };
  },
});

const pub: Group = { name: "pub", summary: "Publications: posts, writers, recommendations, and your subscriptions", subcommands: { view: read, posts, recommends, lists, "one-list": oneList, "list-feed": listFeed, people, list, subscribe, unsubscribe, "emails-off": emailsOff, "emails-on": emailsOn, hide, show }, fallback: "view" };
export default pub;

import { randomUUID } from "node:crypto";
import { at, defineWrite, dict, dicts, empty, fail, flagBool, flagList, flagString, head, list, listView, moves, num, plural, str, strings, usage, view, type Command, type Dict, type FlagSpec, type Group, type Parsed, type WriteStep } from "axi-site-kit";
import { link as linkTo, needId, short, type Ref } from "../../ids.ts";
import { userId, users } from "../../props.ts";
import { readRecord, readRecords, record, recordsOf, time, titleOf, transaction, type Change } from "../../records.ts";
import { named, targetOf } from "../../target.ts";
import { currentUser, currentWorkspace } from "../../workspace.ts";
import { groupId, teamId } from "./names.ts";
import { api } from "./api.ts";
import { accessOf, CAN, canOf, CANS, domains, hostOf, itemsOf, keyOf, kindOf, levels, linkState, namesOf, publicOf, restricted, siteAddress, siteState, type Can, type Level } from "./permissions.ts";

const BIN = "notion-axi";
const PAGE = { name: "page", desc: "Its id, link or exact title (a database too)", required: true };
const WHO = { name: "who", desc: "Email address, name or id of a person, `me`, `group:<name>` or `team:<name>`", required: true, variadic: true };
const ON_OFF = ["on", "off"] as const;
const isOn = (parsed: Parsed, flag: string): boolean | undefined => (flagString(parsed, flag) === undefined ? undefined : flagString(parsed, flag) === "on");
const spaceId = async (): Promise<string> => (await currentWorkspace()).id;
const RANK = ["none", "reader", "comment_only", "content_only_editor", "read_and_write", "membership_admin", "editor"];

interface Subject {
  ref: Ref;
  id: string;
  title: string;
  /** The page, then everything above it. */
  chain: Level[];
  block: Dict;
}
async function subjectOf(parsed: Parsed): Promise<Subject> {
  const ref = await targetOf(parsed);
  const chain = await levels(ref.id);
  const own = chain[0] ?? fail("NOT_FOUND", `no page with the id ${short(ref.id)}, or this account cannot open it`, [`Run \`${BIN} search "<words>"\` to find it by its words`]);
  return { ref, id: ref.id, title: own.title, chain, block: own.record };
}

const setItem = (id: string, item: Dict): Change => ({ table: "block", id, path: ["permissions"], command: "setPermissionItem", args: item });
const single = (id: string, set: boolean): Change => ({ table: "block", id, path: ["permissions"], command: "setSingletonPermissionItem", args: { singletonPermissionItem: { type: "restricted_permission" }, set } });

/**
 * The changes that give these items to a page. Giving somebody less than a page above gives them has no effect while the page
 * inherits, so the page then gets a list of its own, as the share window does: everything inherited is written onto it first.
 */
function giving({ id, chain, block }: Subject, wanted: Dict[]): { changes: Change[]; unlinks: boolean } {
  const above = restricted(block) ? [] : accessOf(chain.slice(1));
  const rank = (role: unknown): number => (typeof role === "string" ? RANK.indexOf(role) : RANK.length);
  const unlinks = wanted.some((item) => above.some((up) => keyOf(up.item) === keyOf(item) && rank(item.role) < rank(up.item.role)));
  if (!unlinks) return { changes: wanted.map((item) => setItem(id, item)), unlinks };
  const own = new Set([...itemsOf(block), ...wanted].map(keyOf));
  const have = new Set(itemsOf(block).map(keyOf));
  return { changes: [...above.filter((up) => !own.has(keyOf(up.item))).map((up) => setItem(id, up.item)), ...wanted.filter((item) => item.role !== "none" || have.has(keyOf(item))).map((item) => setItem(id, item)), single(id, true)], unlinks };
}

const RULES = { own: "its own list", inherits: "the pages above it, and its own" } as const;
const ruleOf = (block: Dict): string => (restricted(block) ? RULES.own : RULES.inherits);

const show: Command = {
  spec: {
    path: "share show",
    summary: "Who can open a page, from where they have it, its link and its site",
    positionals: [PAGE],
    examples: [`${BIN} share <page>`, `${BIN} share show "Project plan"`],
    screen: "item",
  },
  run: async (parsed) => {
    const { ref, id, title, chain, block } = await subjectOf(parsed);
    const access = accessOf(chain);
    const link = access.find(({ item }) => item.type === "public_permission");
    const siteId = str(at(block, "format.site_id"));
    const published = publicOf(block)?.is_site === true;
    const [name, site, addresses] = await Promise.all([namesOf(access.map(({ item }) => item)), siteId && published ? readRecord("site", siteId) : undefined, published ? domains() : []]);
    const form = await formOf(ref, block).catch(() => undefined);
    const people = access.filter(({ item }) => item.type !== "public_permission");
    const place = (from: Level): string => (from.table === "team" ? `teamspace ${from.title}` : `page '${from.title}' ${short(from.id)}`);
    const state = linkState(link?.item);
    return {
      ...head(view(`sharing of '${title}'`), { page: linkTo(id) }),
      access_from: ruleOf(block),
      who: people.length
        ? people.map(({ item, from, inherited }) => ({ who: name(item), kind: kindOf(item), can: canOf(item.role), from: inherited ? place(from) : "here", id: short(str(item.user_id, str(item.group_id, str(item.team_id, str(item.bot_id))))) || "-" }))
        : empty("person", "in the lists this account can see", "people"),
      link: { ...state, address: linkTo(id), ...(link?.inherited && state.link !== "off" ? { from: place(link.from) } : {}) },
      ...(form ? { form: { ...linkState(publicOf(form), true), closed: at(form, "format.form_config.is_form_closed") || at(form, "form_config.is_form_closed") ? "yes" : "no", address: linkTo(str(form.id)) } } : {}),
      site: published ? siteState(block, site, addresses) : "not published",
      ...moves([
        state.link === "off" ? { action: "share by link", command: `${BIN} share link ${short(id)} --can view` } : { action: "turn the link off", command: `${BIN} share link ${short(id)} --can off` },
        { action: "add people", command: `${BIN} share add ${short(id)} <email> --can edit` },
        published ? { action: "unpublish", command: `${BIN} share unpublish ${short(id)}` } : { action: "publish to the web", command: `${BIN} share publish ${short(id)}` },
        restricted(block) ? { action: "take the access of the pages above again", command: `${BIN} share inherit ${short(id)}` } : { action: "stop inheriting", command: `${BIN} share restrict ${short(id)}` },
      ]),
    };
  },
};

/** The form a reference means: a form itself, the form view a link names, or the only form of a database. */
async function formOf(ref: Ref, block: Dict): Promise<Dict | undefined> {
  if (block.type === "form") return block;
  const views = ref.view ? [ref.view] : strings(block.view_ids);
  if (!views.length) return undefined;
  const forms = (await readRecords(views.map((id) => ({ table: "collection_view", id })))).flatMap((one) => (at(one, "format.form_block_pointer.id") ? [{ name: str(one?.name, "Form"), view: str(one?.id), id: str(at(one, "format.form_block_pointer.id")) }] : []));
  if (forms.length > 1) usage(`'${titleOf(block)}' has ${forms.length} forms: name one by its view`, forms.map((form) => `${linkTo(str(block.id))}?v=${short(form.view)}  ${form.name}`));
  return forms[0] ? readRecord("block", forms[0].id) : undefined;
}

/** The form of a database that is open to the web: what `--can off` means when the database itself has no link. */
async function openForm({ ref, block }: Subject): Promise<Dict | undefined> {
  const form = await formOf(ref, block);
  return form && publicOf(form)?.is_site ? form : undefined;
}

/** `7d`, `2h`, a day or a moment, as milliseconds; `never` is undefined. */
function until(text: string): number | undefined {
  if (text === "never") return undefined;
  const span = /^(\d+)\s*(m|h|d|w)$/.exec(text);
  if (span) return Date.now() + Number(span[1]) * { m: 60_000, h: 3_600_000, d: 86_400_000, w: 604_800_000 }[span[2] as "m" | "h" | "d" | "w"];
  const moment = /^\d{4}-\d{2}-\d{2}/.test(text) ? Date.parse(text.replace(" ", "T")) : Number.NaN;
  return Number.isNaN(moment) ? usage(`'${text}' is no time`, ["Give 1h, 7d, 2w, 2027-01-31, 2027-01-31T18:00 or never"]) : moment;
}

/** The site record a published page or form points at. */
const newSite = (id: string, block: Dict, space: string, user: string, more: Dict): Change => {
  const now = Date.now();
  return { table: "site", id, command: "set", args: { id, type: "site", space_id: space, version: 1, last_version: 1, parent_id: str(block.id), parent_table: "block", created_time: now, created_by_id: user, created_by_table: "notion_user", last_edited_time: now, last_edited_by_id: user, last_edited_by_table: "notion_user", header: {}, settings: { hideUpsellBanner: true }, ...more } };
};
const publicItem = (block: Dict): Dict => publicOf(block) ?? { type: "public_permission", role: "none", added_timestamp: Date.now() };

const link = defineWrite(api, {
  spec: {
    path: "share link",
    summary: "Open a page to everyone who has its link, change what they can do, or turn the link off",
    positionals: [PAGE],
    flags: [
      { name: "can", type: "string", value: "<view|comment|edit|fill|off>", choices: ["view", "comment", "edit", "fill", "off"], desc: "What anyone with the link can do; `fill` is for a form (default: as it is, or view)" },
      { name: "expires", type: "string", value: "<7d|2027-01-31|never>", desc: "When the link stops working" },
      { name: "duplicate", type: "string", choices: ON_OFF, desc: "Whether readers can copy the page into their own workspace" },
    ],
    notes: ["Search engines list a site only: `share publish <page> --search on`", "A form is named by itself or by its database (with `?v=<view>` when it has several)"],
    examples: [`${BIN} share link <page> --can view --expires 7d`, `${BIN} share link <page> --can off`, `${BIN} share link <database> --can fill`],
  },
  plan: async (parsed) => {
    const subject = await subjectOf(parsed);
    const can = flagString(parsed, "can");
    const form = can === "fill" ? ((await formOf(subject.ref, subject.block)) ?? usage(`'${subject.title}' has no form`, [`Give a form, or a database with a form view; a page takes --can view, comment or edit`])) : subject.block.type === "form" ? subject.block : can === "off" && !publicOf(subject.block)?.is_public_share_link ? await openForm(subject) : undefined;
    if (form) {
      if (can !== "fill" && can !== "off") usage("a form is open to everyone or not", ["Give --can fill or --can off"]);
      const [space, user] = await Promise.all([spaceId(), currentUser()]);
      const id = str(form.id);
      const old = publicItem(form);
      const site = str(at(form, "format.site_id"));
      const made = randomUUID();
      const changes: Change[] =
        can === "fill"
          ? [...(site ? [] : [newSite(made, form, space, user.id, { type: "form", header: { hideBreadcrumbs: true, hideSearch: true } }), { table: "block" as const, id, path: ["format"], command: "update", args: { site_id: made } }]), setItem(id, { ...old, role: old.is_public_share_link ? old.role : "reader", is_site: true, allow_duplicate: false })]
          : [setItem(id, { ...old, is_site: false, role: old.is_public_share_link ? old.role : "none" })];
      return {
        target: named("form", id, subject.title),
        effect: can === "fill" ? "anyone with the link can fill it in, without signing in" : "only people of the workspace who may open it can fill it in",
        operation: "transact",
        input: { body: await transaction(changes) },
        done: can === "fill" ? "opened the form to everyone with the link" : "closed the form to the public",
        sets: { link: can },
        first: { ...linkState(publicOf(form), true), address: linkTo(id) },
        read: async () => ({ ...linkState(publicOf(await readRecord("block", id)), true), address: linkTo(id) }),
        noop: (now) => (now.link === can ? `the link of this form is ${can} already` : undefined),
        whole: true,
        check: `${BIN} share show ${short(id)}`,
      };
    }
    const { id, title, chain, block } = subject;
    // A link that comes from a page above is changed on this page, from what it is there.
    const now = accessOf(chain).find(({ item }) => item.type === "public_permission")?.item;
    const before = linkState(now);
    const expires = flagString(parsed, "expires");
    const duplicate = isOn(parsed, "duplicate");
    if (can === "off" && (expires !== undefined || duplicate !== undefined)) usage("a link that is off has no options", ["Give --can off alone"]);
    const off = can === "off" || (can === undefined && before.link === "off" && expires === undefined && duplicate === undefined && usage("nothing to change", ["Give --can view, comment, edit or off"]));
    const old = now ?? publicItem(block);
    const role = off ? (old.is_site ? "reader" : "none") : can ? CAN[can as Can] : before.link === "off" ? "reader" : old.role;
    const { expiration_timestamp: ends, ...rest } = old;
    const end = expires === undefined ? (typeof ends === "number" ? ends : undefined) : until(expires);
    const item = { ...rest, role, is_public_share_link: !off, ...(off || end === undefined ? {} : { expiration_timestamp: end }), ...(duplicate === undefined ? {} : { allow_duplicate: duplicate }) };
    const sets = linkState(item);
    return {
      target: named("page", id, title),
      effect: off ? "the link opens the page only for people who have access by name" : `anyone with the link can ${sets.link} it, until ${sets.expires === "never" ? "the link is turned off" : sets.expires}`,
      operation: "transact",
      input: { body: await transaction(giving(subject, [item]).changes) },
      done: off ? "turned the link off" : "shared the page by its link",
      sets,
      first: { ...before, address: linkTo(id) },
      read: async () => ({ ...linkState(publicOf(await readRecord("block", id))), address: linkTo(id) }),
      noop: (state) => (Object.entries(sets).every(([key, value]) => state[key] === value) ? `the link is ${sets.link} already` : undefined),
      check: `${BIN} share show ${short(id)}`,
      help: off ? [] : [`Its address: ${linkTo(id)}`, `Undo: \`${BIN} share link ${short(id)} --can off\``],
    };
  },
});

interface Principal {
  label: string;
  item: Dict;
  /** An address nobody in the workspace has: this person is invited as a guest. */
  email?: string;
}

async function principals(words: string[]): Promise<Principal[]> {
  const known = words.some((word) => word.includes("@")) ? await users() : [];
  return Promise.all(
    words.map(async (word): Promise<Principal> => {
      const [, kind, name = ""] = /^(group|team):(.+)$/.exec(word) ?? [];
      if (kind === "group") return { label: word, item: { type: "group_permission", group_id: await groupId(name) } };
      if (kind === "team") return { label: word, item: { type: "explicit_team_permission", team_id: await teamId(name) } };
      if (/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(word) && !known.some((one) => one.email.toLowerCase() === word.toLowerCase())) return { label: word, item: { type: "user_permission" }, email: word.toLowerCase() };
      return { label: word, item: { type: "user_permission", user_id: await userId(word) } };
    }),
  );
}

/** What each of these can do on the page itself now, in the words they were named with. */
const canNow = (block: Dict | undefined, all: Principal[]): Record<string, string> => ({
  ...Object.fromEntries(all.map(({ label, item }) => [label, canOf(itemsOf(block).find((one) => keyOf(one) === keyOf(item))?.role)])),
  access_from: ruleOf(block ?? {}),
});

const canFlag = (required: boolean): FlagSpec => ({ name: "can", type: "string", value: "<view|comment|edit|edit-content|full>", choices: CANS, desc: "What they can do; `edit-content` (databases) changes entries but not the structure, `full` also shares", ...(required ? { required } : { default: "edit" }) });

const add = defineWrite(api, {
  spec: {
    path: "share add",
    summary: "Give people or groups access to a page; somebody outside the workspace is invited as a guest",
    positionals: [PAGE, WHO],
    flags: [canFlag(false), { name: "message", type: "string", value: "<text>", desc: "A note in the invitation" }, { name: "quiet", type: "boolean", desc: "Send no invitation email" }],
    notes: ["Members are written into the list of the page; guests, and everybody with --message or --quiet, go through Notion's invitation"],
    examples: [`${BIN} share add <page> ann@example.com --can view --message "For Friday"`, `${BIN} share add <page> me group:Design --can edit`],
  },
  plan: async (parsed) => {
    const [subject, all, space] = await Promise.all([subjectOf(parsed), principals(parsed.positionals.slice(1)), spaceId()]);
    const { id, title, block } = subject;
    const can = (flagString(parsed, "can") ?? "edit") as Can;
    const role = CAN[can];
    const message = flagString(parsed, "message");
    const quiet = flagBool(parsed, "quiet");
    const invited = all.filter(({ item, email }) => item.type === "user_permission" && (email || message !== undefined || quiet));
    const strangers = invited.filter(({ item }) => !item.user_id);
    const invitees = (): Dict[] => invited.map(({ item }) => ({ userId: item.user_id ?? "(the id of the new account)", role }));
    const invitation = (): Dict => ({ action: "create_invites", spaceId: space, target: { table: "block", id }, invitees: invitees(), flowId: randomUUID(), ...(message === undefined ? {} : { message }), origin: "share_menu", disableInviteEmail: quiet, notifySharer: false, useSudoMode: false });
    const items = (invites: string[] = []): Dict[] => all.map((one) => ({ ...one.item, ...(one.item.user_id || one.item.type !== "user_permission" ? {} : { user_id: "(the id of the new account)" }), role, ...(invites[invited.indexOf(one)] ? { invite_id: invites[invited.indexOf(one)] } : {}) }));
    const body = (invites?: string[]): Promise<Dict> => transaction(items(invites).map((item) => setItem(id, item)));
    const [first, last] = [invitation(), await body()];
    let written = last;
    const steps: WriteStep[] = [
      ...strangers.map((person): WriteStep => ({ says: `find the Notion account of ${person.label}, or make a place for one`, operation: "share-new-user", input: { body: { email: person.email, preferredLocaleOrigin: "inferred_from_inviter", preferredLocale: "en-US" } } })),
      ...(invited.length ? [{ says: `invite ${invited.map(({ label }) => label).join(", ")}`, operation: "share-invite", input: { body: first }, from: (answers: unknown[]) => {
        for (const [i, person] of strangers.entries()) person.item.user_id = str(dict(answers[i]).userId);
        return { body: invitation() };
      } } satisfies WriteStep] : []),
      { says: `write ${all.length === 1 ? "them" : "all of them"} into the list of the page`, operation: "transact", input: { body: last }, from: (answers) => {
        const invites = invited.length ? strings(dict(answers.at(-1)).inviteIds) : [];
        const operations = items(invites);
        // The same transaction, with the ids that only now exist.
        written = structuredClone(last);
        for (const [i, one] of dicts(at(written, "transactions.0.operations") ?? dict(list(written.transactions)[0]).operations).entries()) one.args = operations[i];
        return { body: written };
      } },
    ];
    const names = all.map(({ label }) => label).join(", ");
    return {
      target: named("page", id, title),
      effect: `${names} can ${can === "full" ? "do everything with" : can} it${strangers.length ? `; invited as guests: ${strangers.map(({ label }) => label).join(", ")}` : ""}${invited.length ? (quiet ? ", without an email" : ", with an email") : ""}`,
      ...(steps.length === 1 ? { operation: "transact", input: { body: last } } : { steps }),
      done: `gave ${plural(all.length, "person or group", "people and groups")} access`,
      sets: Object.fromEntries(all.map(({ label }) => [label, can])),
      first: canNow(block, all),
      read: async () => canNow(await readRecord("block", id), all),
      noop: (now) => (all.every(({ label }) => now[label] === can) ? `${names} can ${can} it already` : undefined),
      check: `${BIN} share show ${short(id)}`,
      help: [`Undo: \`${BIN} share remove ${short(id)} ${all.map(({ label }) => (/\s/.test(label) ? `"${label}"` : label)).join(" ")}\``],
    };
  },
});

/** `set` and `remove`: the same change with another role. */
async function regrade(parsed: Parsed, all: Principal[], can: Can | undefined): ReturnType<Parameters<typeof defineWrite>[1]["plan"]> {
  const subject = await subjectOf(parsed);
  const { id, title, chain, block } = subject;
  const missing = all.filter(({ item }) => !accessOf(chain).some((one) => keyOf(one.item) === keyOf(item)));
  if (missing.length === all.length) fail("NOT_FOUND", `${missing.map(({ label }) => label).join(", ")} ${missing.length === 1 ? "is" : "are"} not in the list of '${title}' or of a page above it`, [`Run \`${BIN} share show ${short(id)}\` for the list`, ...(can ? [`Add them: \`${BIN} share add ${short(id)} <who> --can ${can}\``] : [])]);
  const there = all.filter((one) => !missing.includes(one));
  const { changes, unlinks } = giving(subject, there.map(({ item }) => ({ ...(itemsOf(block).find((one) => keyOf(one) === keyOf(item)) ?? item), role: can ? CAN[can] : "none" })));
  const words = there.map(({ label }) => label).join(", ");
  return {
    target: named("page", id, title),
    effect: `${can ? `${words} can ${can} it` : `${words} no longer ${there.length === 1 && there[0]?.label !== "me" ? "has" : "have"} access`}${unlinks ? "; the page gets its own list, because a page above gives more" : ""}${missing.length ? `; not in the list: ${missing.map(({ label }) => label).join(", ")}` : ""}`,
    operation: "transact",
    input: { body: await transaction(changes) },
    done: can ? `changed what ${words} can do` : `took the access of ${words} away`,
    sets: { ...Object.fromEntries(there.map(({ label }) => [label, can ?? "nothing"])), ...(unlinks ? { access_from: RULES.own } : {}) },
    first: { ...canNow(block, there) },
    read: async () => canNow(await readRecord("block", id), there),
    check: `${BIN} share show ${short(id)}`,
    help: unlinks ? [`Back to the access of the pages above: \`${BIN} share inherit ${short(id)}\``] : [],
  };
}

const set = defineWrite(api, {
  spec: { path: "share set", summary: "Change what people or groups can do on a page", positionals: [PAGE, WHO], flags: [canFlag(true)], examples: [`${BIN} share set <page> ann@example.com --can comment`] },
  plan: async (parsed) => regrade(parsed, await principals(parsed.positionals.slice(1)), flagString(parsed, "can") as Can),
});

const remove = defineWrite(api, {
  spec: { path: "share remove", summary: "Take people or groups off a page, also when a page above gives them access", positionals: [PAGE, WHO], examples: [`${BIN} share remove <page> ann@example.com`] },
  plan: async (parsed) => regrade(parsed, await principals(parsed.positionals.slice(1)), undefined),
});

const EVERYONE: Principal = { label: "workspace", item: { type: "space_permission" } };
const workspace = defineWrite(api, {
  spec: {
    path: "share workspace",
    summary: "Open a page to everyone in the workspace, or close it to them",
    positionals: [PAGE],
    flags: [{ name: "can", type: "string", value: "<view|comment|edit|edit-content|full|off>", choices: [...CANS, "off"], desc: "What every member can do", required: true }],
    examples: [`${BIN} share workspace <page> --can view`, `${BIN} share workspace <page> --can off`],
  },
  plan: async (parsed) => {
    const subject = await subjectOf(parsed);
    const { id, title, block } = subject;
    const can = flagString(parsed, "can") as Can | "off";
    const wanted = can === "off" ? "nothing" : can;
    const { changes, unlinks } = giving(subject, [{ ...EVERYONE.item, role: can === "off" ? "none" : CAN[can] }]);
    return {
      target: named("page", id, title),
      effect: can === "off" ? "members of the workspace see it only when they have access by name" : `everyone in the workspace can ${can} it`,
      operation: "transact",
      input: { body: await transaction(changes) },
      done: can === "off" ? "closed the page to the workspace" : "opened the page to the workspace",
      sets: { workspace: wanted, ...(unlinks ? { access_from: RULES.own } : {}) },
      first: canNow(block, [EVERYONE]),
      read: async () => canNow(await readRecord("block", id), [EVERYONE]),
      noop: (now) => (now.workspace === wanted && !unlinks ? `the workspace can do ${wanted === "nothing" ? "nothing with it" : `${wanted} on it`} already` : undefined),
      check: `${BIN} share show ${short(id)}`,
    };
  },
});

const listed = (block: Dict | undefined): Record<string, string> => ({ access_from: ruleOf(block ?? {}), in_its_list: String(itemsOf(block).filter((item) => item.type !== "restricted_permission").length) });

const restrict = defineWrite(api, {
  spec: { path: "share restrict", summary: "Give a page a list of its own: what the pages above change no longer reaches it", positionals: [PAGE], notes: ["Everybody who has access now keeps it; take them off with `share remove`", "--only-me leaves nobody but you"], flags: [{ name: "only-me", type: "boolean", desc: "Take everybody else off as well" }], examples: [`${BIN} share restrict <page>`, `${BIN} share restrict <page> --only-me`] },
  plan: async (parsed) => {
    const { id, title, chain, block } = await subjectOf(parsed);
    const only = flagBool(parsed, "only-me");
    const mine: Dict = { type: "user_permission", user_id: (await currentUser()).id, role: "editor" };
    const above = accessOf(chain).filter((one) => one.inherited);
    const others = itemsOf(block).filter((item) => item.type !== "restricted_permission" && keyOf(item) !== keyOf(mine));
    const changes = only ? [setItem(id, mine), ...others.map((item) => setItem(id, { ...item, role: "none" })), single(id, true)] : [...above.map((one) => setItem(id, one.item)), single(id, true)];
    return {
      target: named("page", id, title),
      effect: only ? "only you can open it" : `it has its own list of ${accessOf(chain).length}, and no longer follows the pages above`,
      operation: "transact",
      input: { body: await transaction(changes) },
      done: only ? "restricted the page to you" : "gave the page its own list",
      sets: { access_from: RULES.own },
      whole: true,
      first: listed(block),
      read: async () => listed(await readRecord("block", id)),
      noop: () => (restricted(block) && (!only || !others.length) ? "the page has its own list already" : undefined),
      check: `${BIN} share show ${short(id)}`,
      help: [`Undo: \`${BIN} share inherit ${short(id)}\``],
    };
  },
});

const inherit = defineWrite(api, {
  spec: { path: "share inherit", summary: "Give a page the access of the pages above again, and drop its own list", positionals: [PAGE], notes: ["Its link and its site stay as they are"], examples: [`${BIN} share inherit <page>`] },
  plan: async (parsed) => {
    const { id, title, block } = await subjectOf(parsed);
    const own = itemsOf(block).filter((item) => item.type !== "restricted_permission" && item.type !== "public_permission");
    return {
      target: named("page", id, title),
      effect: `it follows the pages above again; ${own.length ? `${plural(own.length, "entry", "entries")} of its own list dropped` : "its own list was empty"}`,
      operation: "transact",
      input: { body: await transaction([...own.map((item) => setItem(id, { ...item, role: "none" })), single(id, false)]) },
      done: "the page follows the pages above again",
      sets: { access_from: RULES.inherits },
      whole: true,
      first: listed(block),
      read: async () => listed(await readRecord("block", id)),
      noop: () => (!restricted(block) && !own.length ? "the page has no list of its own" : undefined),
      check: `${BIN} share show ${short(id)}`,
    };
  },
});

const PUBLISH: FlagSpec[] = [
  { name: "slug", type: "string", value: "<words-of-the-address>", desc: "The last part of its address" },
  { name: "domain", type: "string", value: "<domain>", desc: "Which address of the workspace (`share domains`)" },
  { name: "title", type: "string", value: "<text>", desc: "Title in search results and previews; empty for the title of the page" },
  { name: "description", type: "string", value: "<text>", desc: "Description in search results and previews" },
  { name: "search", type: "string", choices: ON_OFF, desc: "Whether search engines may list it" },
  { name: "duplicate", type: "string", choices: ON_OFF, desc: "Duplicate as template" },
  { name: "theme", type: "string", choices: ["system", "light", "dark"], desc: "Its theme" },
  { name: "analytics", type: "string", value: "<G-...>", desc: "Google Analytics id; empty takes it away" },
  { name: "breadcrumbs", type: "string", choices: ON_OFF, desc: "The path at the top" },
  { name: "search-button", type: "string", choices: ON_OFF, desc: "The search at the top" },
  { name: "share-button", type: "string", choices: ON_OFF, desc: "The share button at the top" },
  { name: "watermark", type: "string", choices: ON_OFF, desc: "`Built with Notion` (off needs a plan that has it)" },
  { name: "nav", type: "list", value: "<page,...>", desc: "Pages in the bar at the top, up to five; `none` empties it" },
  { name: "favicon", type: "string", value: "<address>", desc: "The small picture in the tab" },
  { name: "preview", type: "string", value: "<address>", desc: "The picture of a preview" },
];

const publish = defineWrite(api, {
  spec: {
    path: "share publish",
    summary: "Publish a page as a site, or change how a published one looks and is found",
    positionals: [PAGE],
    flags: PUBLISH,
    notes: ["Everything below the page is published with it", "On a published page only the flags given are changed"],
    examples: [`${BIN} share publish <page>`, `${BIN} share publish <page> --slug guide --title "The guide" --search on`],
  },
  plan: async (parsed) => {
    const ref = await targetOf(parsed);
    const { id } = ref;
    const [block = fail("NOT_FOUND", `no page with the id ${short(id)}`, []), all, space, user] = await Promise.all([readRecord("block", id), domains(), spaceId(), currentUser()]);
    const known = str(at(block, "format.site_id"));
    const site = known ? await readRecord("site", known) : undefined;
    const siteId = site ? known : randomUUID();
    const text = (flag: string): string | undefined => flagString(parsed, flag);
    const wanted = text("domain")?.replace(/^https?:\/\//, "").replace(/\/$/, "");
    const domain = wanted === undefined ? undefined : (all.find((one) => hostOf(one) === wanted || one.name === wanted) ?? usage(`the workspace has no address '${wanted}'`, all.map(hostOf)));
    const nav = flagList(parsed, "nav");
    const pages = nav.length ? (nav[0] === "none" ? [] : await Promise.all(nav.map((one) => ref_(one)))) : undefined;
    const hides = { breadcrumbs: "hideBreadcrumbs", "search-button": "hideSearch", "share-button": "hideShare", watermark: "hideWatermark" } as const;
    const hidden = Object.fromEntries(Object.entries(hides).flatMap(([flag, key]) => (isOn(parsed, flag) === undefined ? [] : [[key, !isOn(parsed, flag)]])));
    const header = Object.keys(hidden).length || pages ? { header: { ...dict(site?.header), ...hidden, ...(pages ? { customItems: pages.map((blockId) => ({ type: "block", blockId })) } : {}) } } : {};
    const look: Dict = {
      // Without an address the site works, but no list of sites knows it.
      ...(domain ? { domain_id: domain.id } : site?.domain_id || !all[0] ? {} : { domain_id: all[0].id }),
      ...header,
      ...(text("analytics") === undefined ? {} : { google_analytics_id: text("analytics") }),
      ...(isOn(parsed, "search") === undefined ? {} : { is_search_engine_indexing_enabled: isOn(parsed, "search") }),
      ...(text("favicon") === undefined ? {} : { favicon_url: text("favicon") }),
      ...(text("preview") === undefined ? {} : { preview_image_url: text("preview") }),
    };
    const theme = text("theme");
    const settings = { ...(site ? dict(site.settings) : { hideUpsellBanner: true }), ...(theme ? { theme } : {}) };
    const seo = { ...(text("title") === undefined ? {} : { seo_title: text("title") }), ...(text("description") === undefined ? {} : { seo_description: text("description") }) };
    const old = publicItem(block);
    const live = Boolean(old.is_site && old.role !== "none" && site);
    const duplicate = isOn(parsed, "duplicate");
    const item = { ...old, role: old.role === "none" ? "reader" : old.role, is_site: true, ...(duplicate === undefined ? {} : { allow_duplicate: duplicate }) };
    const edited = { last_edited_time: Date.now(), last_edited_by_id: user.id, last_edited_by_table: "notion_user" };
    const changes: Change[] = [
      ...(site ? (Object.keys(look).length || theme ? [{ table: "site" as const, id: siteId, command: "update", args: { ...look, ...(theme ? { settings } : {}), ...edited } }] : []) : [newSite(siteId, block, space, user.id, { ...look, settings })]),
      ...(site && Object.keys(seo).length === 0 ? [] : [{ table: "block" as const, id, path: ["format"], command: "update", args: { ...(site ? {} : { site_id: siteId }), ...seo } }]),
      ...(live && duplicate === undefined ? [] : [setItem(id, item)]),
    ];
    const slug = text("slug") || (text("slug") === undefined ? undefined : usage("a slug cannot be empty", ["Give the words of the address, such as --slug my-guide"]));
    const steps: WriteStep[] = [
      ...(changes.length ? [{ says: live ? "change the site" : "publish the page", operation: "transact", input: { body: await transaction(changes) } }] : []),
      ...(slug === undefined ? [] : [{ says: `give it the address /${slug}`, operation: "share-slug", input: { body: { spaceId: space, blockId: id, slug } } }]),
      ...(isOn(parsed, "search") ? [{ says: "ask for the check that search engines need", operation: "share-scan", input: { body: { pagePointer: { id, table: "block", spaceId: space } } } }] : []),
    ];
    const state = async (): Promise<Record<string, string>> => {
      const [now, its] = await readRecords([{ table: "block", id }, { table: "site", id: siteId }]);
      return siteState(now ?? {}, its, all);
    };
    if (!steps.length) return { target: named("page", id, titleOf(block)), effect: "nothing", operation: "transact", input: { body: await transaction([setItem(id, item)]) }, done: "", first: siteState(block, site, all), noop: () => `the page is published at ${siteAddress(block, site, all)} already` };
    const given = Object.fromEntries(PUBLISH.flatMap(({ name }) => (text(name) === undefined || ["domain", "nav"].includes(name) ? [] : [[name, text(name) || "-"]])));
    return {
      target: named("page", id, titleOf(block)),
      effect: live ? `the site gets: ${Object.entries(given).map(([key, value]) => `${key} ${value}`).join(", ") || "other settings"}` : "everyone on the web can read it and what is below it",
      ...(steps.length === 1 ? { operation: (steps[0] as WriteStep).operation, input: (steps[0] as WriteStep).input } : { steps }),
      done: live ? "changed the site" : "published the page",
      sets: { ...given, ...(domain ? { domain: hostOf(domain) } : {}), ...(pages ? { nav: pages.map(short).join(", ") || "-" } : {}) },
      first: siteState(block, site, all),
      read: state,
      check: `${BIN} share show ${short(id)}`,
      help: live ? [] : [`Undo: \`${BIN} share unpublish ${short(id)}\``],
    };
  },
});
const ref_ = async (text: string): Promise<string> => (await (await import("../../target.ts")).resolve(text)).id;

const unpublish = defineWrite(api, {
  spec: { path: "share unpublish", summary: "Take a published page off the web", positionals: [{ ...PAGE, variadic: true }], notes: ["Its slug and look go with it; the title and description for search engines stay", "A link shared with `share link` stays"], examples: [`${BIN} share unpublish <page>`] },
  plan: async (parsed) => {
    const refs = await Promise.all(parsed.positionals.map((_, i) => targetOf(parsed, i)));
    const read = async (): Promise<Array<Dict | undefined>> => readRecords(refs.map(({ id }) => ({ table: "block", id })));
    const blocks = await read();
    const state = (all: Array<Dict | undefined>): Record<string, string> => Object.fromEntries(refs.map(({ id }, i) => [`site of ${short(id)}`, publicOf(all[i])?.is_site && publicOf(all[i])?.role !== "none" ? "on" : "off"]));
    const changes = blocks.flatMap((block) => {
      const item = publicOf(block);
      return block && item?.is_site ? [setItem(str(block.id), { ...item, is_site: false, ...(item.is_public_share_link ? {} : { role: "none" }) })] : [];
    });
    const first = refs[0] as Ref;
    return {
      target: refs.length === 1 ? named("page", first.id, titleOf(blocks[0])) : plural(refs.length, "page"),
      effect: "its address on the web stops working",
      operation: "transact",
      input: { body: await transaction(changes) },
      done: `unpublished ${plural(changes.length, "page")}`,
      sets: Object.fromEntries(refs.map(({ id }) => [`site of ${short(id)}`, "off"])),
      first: state(blocks),
      read: async () => state(await read()),
      noop: () => (changes.length ? undefined : "not published"),
      check: `${BIN} share show ${short(first.id)}`,
      help: [`Undo: \`${BIN} share publish ${short(first.id)}\``],
    };
  },
});

const KINDS = { sites: "sites", links: "publicShareLinks", forms: "forms" } as const;
const sites: Command = {
  spec: {
    path: "share sites",
    summary: "Everything the workspace has open to the web: sites, pages shared by link, forms",
    flags: [{ name: "type", type: "string", choices: Object.keys(KINDS), desc: "Only one kind (default: all three)" }],
    examples: [`${BIN} share sites`, `${BIN} share sites --type links`],
    screen: "list",
  },
  run: async (parsed) => {
    const only = flagString(parsed, "type") as keyof typeof KINDS | undefined;
    const space = await spaceId();
    const kinds = (Object.keys(KINDS) as Array<keyof typeof KINDS>).filter((kind) => !only || kind === only);
    const [all, ...answers] = await Promise.all([only === "links" ? [] : domains(), ...kinds.map((kind) => api.call("share-published", { body: { spaceId: space, limit: 5000, fetchPublishedMetadata: true, type: KINDS[kind] } }).then(dict))]);
    const rows = answers.flatMap((answer, i) => {
      const mark = kinds[i] === "links" ? "is_public_share_link" : "is_site";
      const edits = dict(answer.publishedEdits);
      // What was published a moment ago has its record in the answer before it has an entry in the log of publishing.
      const ids = [...new Set([...Object.keys(edits), ...recordsOf(answer.recordMap, "block").filter((one) => publicOf(one)?.[mark] === true && publicOf(one)?.role !== "none").map((one) => str(one.id))])];
      return ids.map((id) => {
        const edit = edits[id];
        const block = record(answer.recordMap, "block", id) ?? { id };
        const source = block.collection_id ? record(answer.recordMap, "collection", str(block.collection_id)) : undefined;
        const site = recordsOf(answer.recordMap, "site").find((one) => one.id === at(block, "format.site_id"));
        const item = { ...dict(dict(edit).permission_data), ...publicOf(block) };
        const kind = kinds[i] as keyof typeof KINDS;
        return { id: short(id), title: titleOf(source ?? block), kind: kind.slice(0, -1), can: kind === "forms" ? "fill" : canOf(item.role), since: time(dict(edit).timestamp) || time(item.added_timestamp), expires: time(item.expiration_timestamp) || "never", address: kind === "sites" ? siteAddress(block, site, all) : linkTo(id) };
      });
    });
    return listView({
      name: "pages", noun: "page", view: view(only ? `${only} open to the web` : "sites, links and forms open to the web"), rows, total: rows.length, offset: 0,
      page: "https://app.notion.com/?target=settings", open: `${BIN} share show <id>`, emptyScope: only ? `among the ${only} of this workspace` : "open to the web in this workspace",
      help: [`Turn a link off: \`${BIN} share link <id> --can off\`; take a site down: \`${BIN} share unpublish <id>\``],
    });
  },
};

const requestsList: Command = {
  spec: { path: "share requests", summary: "Who asked for access to a page, a teamspace or the workspace and waits for an answer", examples: [`${BIN} share requests`], screen: "list" },
  run: async () => {
    const space = await spaceId();
    const answer = dict(await api.call("share-requests", { body: { spaceId: space, parentTable: "space", parentId: space, size: 100, status: "pending" } }));
    const requests = strings(answer.accessRequestIds).map((id) => record(answer.recordMap, "access_request", id) ?? { id });
    const people = requests.length ? await users().catch(() => []) : [];
    const rows = requests.map((one) => {
      const pages = dicts(at(one, "attributes.permission_records_and_roles"));
      const user = record(answer.recordMap, "notion_user", str(one.for_actor_id)) ?? people.find((person) => person.id === one.for_actor_id);
      const block = record(answer.recordMap, "block", str(pages[0]?.id, str(at(pages[0], "pointer.id"))));
      return { id: short(str(one.id)), who: str(user?.name, short(str(one.for_actor_id))), asks: str(one.type).replace(/_/g, " "), for: block ? titleOf(block) : "-", can: pages[0] ? canOf(pages[0].role) : "-", when: time(one.created_time), message: str(one.message, "-") };
    });
    return listView({ name: "requests", noun: "request", view: view("requests for access that wait"), rows, total: answer.hasMore ? undefined : rows.length, offset: 0, page: "https://app.notion.com/?target=settings", open: `${BIN} share answer <id> yes`, emptyScope: "waiting for an answer" });
  },
};

const answerRequest = defineWrite(api, {
  spec: {
    path: "share answer",
    summary: "Approve or reject requests for access",
    positionals: [{ name: "request", desc: "Its id from `share requests`", required: true }, { name: "answer", desc: "yes or no", required: true }],
    flags: [{ ...canFlag(false), desc: "What they may do, instead of what they asked for" }].map(({ default: _, ...flag }) => flag),
    examples: [`${BIN} share answer <request> yes --can view`, `${BIN} share answer <request> no`],
  },
  noDiff: "an answered request leaves the list: `notion-axi share requests` shows what still waits",
  plan: async (parsed) => {
    const id = needId(parsed.positionals[0] as string, "a request", `${BIN} share requests`);
    const said = (parsed.positionals[1] as string).toLowerCase();
    const yes = /^(yes|approve|y)$/.test(said) || (!/^(no|reject|deny|n)$/.test(said) && usage(`'${said}' is no answer`, ["Say yes or no"]));
    const can = flagString(parsed, "can") as Can | undefined;
    return {
      target: `request ${short(id)}`,
      effect: yes ? "the person gets access and is told" : "the person gets no access",
      operation: "share-resolve",
      input: { body: { accessRequestId: id, status: yes ? "approved" : "rejected", spaceId: await spaceId(), ...(yes && can ? { permissionRole: CAN[can] } : {}) } },
      done: yes ? "approved the request" : "rejected the request",
      sets: { status: yes ? "approved" : "rejected" },
      check: `${BIN} share requests`,
    };
  },
});

const domainList: Command = {
  spec: { path: "share domains", summary: "The addresses under which this workspace publishes sites", examples: [`${BIN} share domains`], screen: "list" },
  run: async () => {
    const [all, space] = await Promise.all([domains(), spaceId()]);
    const counts = await Promise.all(all.map(async ({ id }) => num(dict(await api.call("share-domain-sites", { body: { spaceId: space, domainId: id } })).publishedSitesCount)));
    return listView({ name: "domains", noun: "domain", view: view("addresses of the workspace"), rows: all.map((one, i) => ({ address: hostOf(one), kind: one.type === "custom" ? "own domain" : "notion.site", sites: counts[i], id: short(one.id) })), total: all.length, offset: 0, page: "https://app.notion.com/?target=settings", open: `${BIN} share sites --type sites`, help: [`Publish on one: \`${BIN} share publish <page> --domain <address>\``] });
  },
};

const domainEdit = defineWrite(api, {
  spec: {
    path: "share domain",
    summary: "Add, rename or delete an address for sites, or set its home page",
    positionals: [{ name: "address", desc: "`name.notion.site`, or a domain you own", required: true }],
    flags: [
      { name: "add", type: "boolean", desc: "Add it" },
      { name: "rename", type: "string", value: "<name>", desc: "Its new name" },
      { name: "home", type: "string", value: "<page|none>", desc: "The page it opens with" },
      { name: "delete", type: "boolean", desc: "Delete it and unpublish its sites" },
      { name: "move-to", type: "string", value: "<address>", desc: "With --delete: publish its sites there instead" },
    ],
    notes: ["A domain you own needs a plan that has it, and a CNAME record at its registrar"],
    examples: [`${BIN} share domain my-guide.notion.site --add`, `${BIN} share domain my-guide.notion.site --home <page>`],
  },
  plan: async (parsed) => {
    const given = (parsed.positionals[0] as string).replace(/^https?:\/\//, "").replace(/\/$/, "").toLowerCase();
    const bare = (name: string): string => name.replace(/\.notion\.site$/, "");
    const [all, space] = await Promise.all([domains(), spaceId()]);
    const find = (name: string): string => (all.find((one) => hostOf(one) === name || one.name === bare(name)) ?? usage(`the workspace has no address '${name}'`, all.map(hostOf))).id;
    const [rename, home, moveTo] = ["rename", "home", "move-to"].map((flag) => flagString(parsed, flag));
    const chosen = [flagBool(parsed, "add"), rename !== undefined, home !== undefined, flagBool(parsed, "delete")].filter(Boolean).length;
    if (chosen !== 1) usage("say one thing to do with it", ["--add, --rename <name>, --home <page>, or --delete"]);
    const own = given.includes(".") && !given.endsWith(".notion.site");
    const [operation, body, effect, done] = flagBool(parsed, "add")
      ? ["share-domain-new", { domainName: bare(given), domainType: own ? "custom" : "default", isAutogenerated: false, isDefault: false }, `sites can be published at ${own ? given : `${bare(given)}.notion.site`}`, "added the address"]
      : rename !== undefined
        ? ["share-domain-name", { domainId: find(given), domainName: bare(rename), isAutogenerated: false }, `it becomes ${bare(rename)}; the old address stops working`, "renamed the address"]
        : home !== undefined
          ? ["share-domain-home", { domainId: find(given), publicHomePage: home === "none" ? null : await ref_(home) }, home === "none" ? "it opens with no page of its own" : "it opens with that page", "set the home page of the address"]
          : moveTo !== undefined
            ? ["share-domain-move", { domainIdToBeDeleted: find(given), domainIdToBeUpdated: find(moveTo) }, `it is deleted; its sites move to ${moveTo}`, "deleted the address and moved its sites"]
            : ["share-domain-delete", { domainId: find(given) }, "it is deleted and its sites are unpublished", "deleted the address"];
    const names = async (): Promise<Record<string, string>> => ({ addresses: (await domains()).map(hostOf).join(", ") || "none" });
    return { target: `address ${given}`, effect: effect as string, operation: operation as string, input: { body: { spaceId: space, ...(body as Dict) } }, done: done as string, ...(home === undefined ? { first: { addresses: all.map(hostOf).join(", ") || "none" }, read: names } : { sets: { home }, read: names }), check: `${BIN} share domains` };
  },
});

const share: Group = {
  name: "share",
  summary: "Who can open a page: people, groups, links, published sites, forms, requests for access",
  subcommands: { show, link, add, set, remove, workspace, restrict, inherit, publish, unpublish, sites, requests: requestsList, answer: answerRequest, domains: domainList, domain: domainEdit },
  fallback: "show",
};

export default share;

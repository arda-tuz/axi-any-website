import { at, defineHandOver, defineWrite, dict, dicts, flagBool, flagList, flagString, head, isDict, listView, moves, plural, str, usage, view, type Act, type Command, type Dict, type Group, type WriteStep } from "axi-site-kit";
import { short } from "../../ids.ts";
import { record, readRecord, time, transaction, type Table } from "../../records.ts";
import { currentUser, currentWorkspace, workspaces } from "../../workspace.ts";
import { asWords, changesOf, rowsOf, stateOf, wanted } from "../workspace/settings.ts";
import { api } from "./api.ts";
import { SETTINGS } from "./own-settings.ts";

const BIN = "notion-axi";
const PAGE = "https://app.notion.com/?target=profile";

/** The person, their settings, and what they set for the workspace in use. These tables are on Notion's main servers, the view is with the workspace. */
async function own(tables: Table[] = ["notion_user", "user_settings", "space_view"]): Promise<{ me: string; view: string; records: Partial<Record<Table, Dict>> }> {
  const [user, space, all] = await Promise.all([currentUser(), currentWorkspace(), tables.includes("space_view") ? workspaces() : []]);
  const main = tables.filter((table) => table !== "space_view");
  const viewId = str(all.find((one) => one.id === space.id)?.view.id);
  const [answer, held] = await Promise.all([
    main.length ? api.call("account-record", { body: { requests: main.map((table) => ({ pointer: { table, id: user.id }, version: -1 })) } }).then(dict) : {},
    viewId ? readRecord("space_view", viewId) : undefined,
  ]);
  return { me: user.id, view: viewId, records: { ...Object.fromEntries(main.map((table) => [table, record(dict(answer).recordMap, table, user.id) ?? {}])), ...(held ? { space_view: held } : {}) } };
}

const emails = async (): Promise<Array<{ email: string; main: boolean; since: string }>> => dicts(dict(await api.call("account-emails", { body: {} })).aliases).map((one) => ({ email: str(one.email), main: one.isPrimary === true, since: time(one.createdTime) || "-" }));

const cookiesOf = (settings: unknown): string => {
  const permission = dict(at(settings, "settings.cookie_consent.permission"));
  return Object.entries(permission).map(([kind, yes]) => `${kind} ${yes ? "on" : "off"}`).join(", ") || "-";
};

const show: Command = {
  spec: { path: "account show", summary: "Your own account: name, addresses, language, how it signs in, and access for Notion's support", examples: [`${BIN} account`], screen: "item" },
  run: async () => {
    const [{ me, records }, addresses, login, support] = await Promise.all([own(["notion_user", "user_settings"]), emails(), api.call("account-login", { body: {} }).then(dict), api.call("account-support", { body: {} }).then(dict)]);
    const user = dict(records.notion_user);
    const settings = records.user_settings;
    const until = support.expiryTime ?? support.expiry_time;
    return {
      ...head(view(`account of '${str(user.name, "-")}'`), { page: PAGE }),
      id: short(me),
      name: str(user.name, "-"),
      picture: str(user.profile_photo, "-"),
      emails: addresses,
      language: str(at(settings, "settings.preferred_locale"), "-"),
      time_zone: str(at(settings, "settings.time_zone"), "-"),
      cookies: cookiesOf(settings),
      sign_in: { password: str(login.passwordStatus, "-"), second_step: dicts(login.mfaOptions).map((one) => str(one.type)).join(", ") || "none", passkeys: dicts(login.passkeys).map((one) => ({ name: str(one.name, "-"), added: time(one.createdAt ?? one.created_time) || "-" })), single_sign_on: str(login.samlSignIn, "-") },
      support_access: until ? `until ${time(until) || String(until)}` : "off",
      ...moves([{ action: "all settings", command: `${BIN} account settings` }, { action: "devices signed in", command: `${BIN} account devices` }, { action: "change the name", command: `${BIN} account profile --name <text>` }]),
    };
  },
};

const settings: Command = {
  spec: { path: "account settings", summary: "Your own settings: language, time zone, week, privacy, start page, notifications", positionals: [{ name: "words", desc: "Only settings about this", variadic: true }], examples: [`${BIN} account settings`, `${BIN} account settings notify`], screen: "list" },
  run: async (parsed) => {
    const { records } = await own(["user_settings", "space_view"]);
    const about = parsed.positionals.join(" ");
    const rows = rowsOf(SETTINGS, records, about);
    return listView({ name: "settings", noun: "setting", view: view("your own settings"), rows, total: rows.length, offset: 0, page: PAGE, open: `${BIN} account set <setting>=<value>`, emptyScope: about ? `about '${about}'` : "", help: ["`start-page` and notifications are for the workspace in use, the rest is for the account", `Theme and links in the desktop app belong to one browser: \`${BIN} account theme\``] });
  },
};

const set = defineWrite(api, {
  spec: { path: "account set", summary: "Change your own settings", positionals: [{ name: "setting=value", desc: "One or several, as `account settings` lists them", required: true, variadic: true }], examples: [`${BIN} account set week-start=monday`, `${BIN} account set notify-email=off start-page=last`] },
  plan: async (parsed) => {
    const asked = wanted(parsed.positionals, SETTINGS, `${BIN} account settings`);
    const tables = [...new Set(asked.map(({ setting }) => setting.table))];
    const before = await own(tables);
    const read = async (): Promise<Record<string, string>> => stateOf(asked, (await own(tables)).records);
    const changes = changesOf(asked, (table) => (table === "space_view" ? before.view : before.me));
    // The page notes that the person chose the language, so that a sign-in elsewhere does not change it.
    for (const change of changes) if ("preferred_locale" in dict(change.args)) (change.args as Dict).preferred_locale_origin = "user_selected";
    const sets = asWords(asked);
    return { target: "your own settings", effect: Object.entries(sets).map(([name, value]) => `${name} becomes ${value}`).join("; "), operation: "transact", input: { body: await transaction(changes) }, done: "changed your settings", sets, first: stateOf(asked, before.records), read, noop: (now) => (Object.entries(sets).every(([name, value]) => now[name] === value) ? "it is so already" : undefined), check: `${BIN} account settings` };
  },
});

const profile = defineWrite(api, {
  spec: { path: "account profile", summary: "Change the name or picture that others see", flags: [{ name: "name", type: "string", value: "<text>", desc: "Your name" }, { name: "picture", type: "string", value: "<address|none>", desc: "Address of a picture, or none" }], examples: [`${BIN} account profile --name "Ann Page"`] },
  plan: async (parsed) => {
    const [name, photo] = [flagString(parsed, "name"), flagString(parsed, "picture")];
    if (name === undefined && photo === undefined) usage("say what changes", ["Give --name or --picture"]);
    if (name !== undefined && !name.trim()) usage("a name is needed");
    if (photo !== undefined && photo !== "none" && !/^https?:/.test(photo)) usage(`'${photo}' is no address of a picture`);
    const read = async (): Promise<Record<string, string>> => {
      const user = dict((await own(["notion_user"])).records.notion_user);
      return { ...(name === undefined ? {} : { name: str(user.name, "-") }), ...(photo === undefined ? {} : { picture: str(user.profile_photo, "none") }) };
    };
    return { target: "your profile", effect: "everybody you share something with sees it", operation: "account-profile", input: { body: { ...(name === undefined ? {} : { name }), ...(photo === undefined ? {} : photo === "none" ? { removeProfilePhoto: true } : { profilePhoto: photo }) } }, done: "changed your profile", sets: { ...(name === undefined ? {} : { name }), ...(photo === undefined ? {} : { picture: photo }) }, read, noop: (now) => (photo === undefined && now.name === name ? "you have this name already" : undefined), check: `${BIN} account` };
  },
});

interface Device {
  id: string;
  name: string;
  here: boolean;
  seen: unknown;
  signedIn: unknown;
  place: string;
  address: string;
}
async function devicesNow(): Promise<Device[]> {
  const answer = dict(await api.call("account-devices", { body: {} }));
  const all = [...(isDict(answer.currentDevice) ? [answer.currentDevice] : []), ...dicts(answer.devices)];
  return all.filter((one, i) => one.revoked !== true && all.findIndex((two) => two.id === one.id) === i).map((one) => ({ id: str(one.id), name: str(one.device_name, "-"), here: one.isCurrentDevice === true, seen: one.last_seen_time, signedIn: one.last_login_at, place: str(one.last_login_geographic_location, "-") || "-", address: str(one.last_login_ip_address, "-") || "-" }));
}
const devices: Command = {
  spec: { path: "account devices", summary: "Where the account is signed in: device, place, address, when it was last used", examples: [`${BIN} account devices`], screen: "list" },
  run: async () => {
    const rows = (await devicesNow()).map((one) => ({ id: short(one.id), device: one.name, this_session: one.here ? "yes" : "", last_used: time(one.seen) || "-", signed_in: time(one.signedIn) || "-", place: one.place, address: one.address }));
    return listView({ name: "devices", noun: "device", view: view("devices signed in"), rows, total: rows.length, offset: 0, page: PAGE, open: `${BIN} account sign-out <id>`, emptyScope: "signed in", help: [`All but this one: \`${BIN} account sign-out --others\``] });
  },
};
const signOut = defineWrite(api, {
  spec: { path: "account sign-out", summary: "Sign devices out of the account, or every other device", positionals: [{ name: "device", desc: "Ids, as `account devices` lists them", variadic: true }], flags: [{ name: "others", type: "boolean", desc: "Every device but this session" }], notes: [`This tool's own session ends with \`${BIN} auth logout\``], examples: [`${BIN} account sign-out <id>`, `${BIN} account sign-out --others`] },
  plan: async (parsed) => {
    const others = flagBool(parsed, "others");
    if (others === parsed.positionals.length > 0) usage("say which devices", ["Give ids, or --others"]);
    const all = await devicesNow();
    const chosen = others ? all.filter((one) => !one.here) : parsed.positionals.map((text) => all.find((one) => short(one.id) === short(text)) ?? usage(`no device has the id '${text}'`, all.map((one) => `${short(one.id)}  ${one.name}, ${time(one.seen)}`)));
    const state = (left: Device[]): Record<string, string> => Object.fromEntries(chosen.map((one) => [`${one.name} ${short(one.id).slice(0, 8)}`, left.some((two) => two.id === one.id) ? "signed in" : "signed out"]));
    const steps: WriteStep[] = others ? [{ says: "sign every other device out", operation: "account-devices-out", input: { body: {} } }] : chosen.map((one) => ({ says: `sign ${one.name} out`, operation: "account-device-out", input: { body: { deviceId: one.id } } }));
    return { target: plural(chosen.length, "device"), effect: "each has to sign in again", steps, done: "signed them out", sets: state([]), first: state(all), read: async () => state(await devicesNow()), noop: () => (chosen.length ? undefined : "no other device is signed in"), check: `${BIN} account devices` };
  },
});

const emailNow = (email: string) => async (): Promise<Record<string, string>> => {
  const one = (await emails()).find((held) => held.email === email);
  return { [email]: one ? (one.main ? "main address" : "address") : "none" };
};
const emailCommand = (path: string, summary: string, operation: "account-email-main" | "account-email-remove", effect: string, after: string): Command =>
  defineWrite(api, {
    spec: { path, summary, positionals: [{ name: "email", desc: "One of the account's addresses", required: true }], notes: [`Another address is added on the page: \`${BIN} ui email\``], examples: [`${BIN} ${path} ann@example.com`] },
    plan: async (parsed) => {
      const email = (parsed.positionals[0] as string).toLowerCase();
      const all = await emails();
      const one = all.find((held) => held.email.toLowerCase() === email) ?? usage(`'${email}' is no address of this account`, all.map((held) => held.email));
      return { target: `address ${one.email}`, effect, operation, input: { body: { email: one.email } }, done: "changed the addresses", sets: { [one.email]: after }, first: { [one.email]: one.main ? "main address" : "address" }, read: emailNow(one.email), noop: (now) => (now[one.email] === after ? "it is so already" : undefined), check: `${BIN} account` };
    },
  });

const KINDS = ["preference", "performance", "targeting"];
const cookies = defineWrite(api, {
  spec: { path: "account cookies", summary: "Which cookies Notion may use besides the necessary ones", flags: [{ name: "allow", type: "list", value: "<preference,performance,targeting|all|none>", desc: "The kinds that are allowed; the others are not", required: true }], examples: [`${BIN} account cookies --allow none`, `${BIN} account cookies --allow preference`] },
  plan: async (parsed) => {
    const given = (flagList(parsed, "allow") ?? []).flatMap((one) => (one === "all" ? KINDS : one === "none" ? [] : [one]));
    for (const one of given) if (!KINDS.includes(one)) usage(`there is no kind of cookie '${one}'`, [`Kinds: ${KINDS.join(", ")}, or all, or none`]);
    const before = await own(["user_settings"]);
    const consent = dict(at(before.records.user_settings, "settings.cookie_consent"));
    const permission = { necessary: true, ...Object.fromEntries(KINDS.map((kind) => [kind, given.includes(kind)])) };
    const state = (from: unknown): Record<string, string> => Object.fromEntries(KINDS.map((kind) => [kind, at(from, kind) === true ? "on" : "off"]));
    const read = async (): Promise<Record<string, string>> => state(at((await own(["user_settings"])).records.user_settings, "settings.cookie_consent.permission"));
    const sets = state(permission);
    return { target: "cookies of the account", effect: `allowed: ${["necessary", ...given].join(", ")}`, operation: "account-cookies", input: { body: { id: str(consent.id, before.me), permission, document_version: str(consent.policy_version, "v10"), userId: before.me } }, done: "changed the cookies", sets, first: state(consent.permission), read, noop: (now) => (Object.keys(sets).every((kind) => now[kind] === sets[kind]) ? "it is so already" : undefined), check: `${BIN} account` };
  },
});

const support = defineWrite(api, {
  spec: { path: "account support", summary: "Let Notion's support look into the account for some days, or stop it", positionals: [{ name: "days", desc: "How many days, or off", required: true }], examples: [`${BIN} account support 7`, `${BIN} account support off`] },
  plan: async (parsed) => {
    const text = parsed.positionals[0] as string;
    const days = text === "off" ? 0 : Number(text);
    if (!Number.isInteger(days) || days < 0 || (days === 0 && text !== "off")) usage(`'${text}' is no number of days`, ["Give a number, or off"]);
    const read = async (): Promise<Record<string, string>> => {
      const now = dict(await api.call("account-support", { body: {} }));
      return { support: Number(now.expiryTime ?? 0) > Date.now() ? "may look" : "off" };
    };
    return { target: "access for Notion's support", effect: days ? `it may look into your pages for ${plural(days, "day")}` : "it may not look into your pages", operation: "account-support-set", input: { body: { expiryTime: Date.now() + days * 86_400_000 } }, done: "changed the access", sets: { support: days ? "may look" : "off" }, read, noop: (now) => (!days && now.support === "off" ? "it is off already" : undefined), check: `${BIN} account` };
  },
});

const remove = defineWrite(api, {
  spec: { path: "account delete", summary: "Delete the account for good, with the workspaces only you are in", examples: [`${BIN} account delete`] },
  noDiff: "the account cannot be read after it",
  plan: async () => {
    const me = await currentUser();
    return { target: `account '${me.name}'`, effect: "it is gone for good, and this session with it", operation: "account-delete", input: { body: {} }, done: "deleted the account", sets: { account: "gone" }, check: `${BIN} auth status` };
  },
});

/** The settings that one browser keeps for itself. */
const LOOKS = "https://app.notion.com/?target=user_settings";
const LOOK = { system: "Use system setting", light: "Light", dark: "Dark" };
const CONTRAST = { system: "Use system setting", standard: "Standard contrast", high: "High contrast" };
const theme = defineHandOver({
  spec: {
    path: "account theme",
    summary: "Theme, contrast, and links in the desktop app: each browser keeps its own",
    flags: [
      { name: "look", type: "string", choices: Object.keys(LOOK), desc: "The theme" },
      { name: "contrast", type: "string", choices: Object.keys(CONTRAST), desc: "The contrast" },
      { name: "desktop-links", type: "string", choices: ["on", "off"], desc: "Open links in the desktop app" },
    ],
    examples: [`${BIN} account theme --look dark`],
  },
  plan: async (parsed) => {
    const look = flagString(parsed, "look") as keyof typeof LOOK | undefined;
    const contrast = flagString(parsed, "contrast") as keyof typeof CONTRAST | undefined;
    const links = flagString(parsed, "desktop-links");
    if (!look && !contrast && !links) usage("say what changes", ["Give --look, --contrast or --desktop-links"]);
    const steps = [
      `Open ${LOOKS} in the browser whose look is to change`,
      ...(look ? [`In the row Theme open the list on the right and choose '${LOOK[look]}'`] : []),
      ...(contrast ? [`In the row High contrast open the list on the right and choose '${CONTRAST[contrast]}'`] : []),
      ...(links ? [`Turn the switch 'Open links in desktop app' ${links}`] : []),
    ];
    const recipe: Act[] = [
      { open: LOOKS },
      ...(look ? ([{ press: /^(Use system setting|Light|Dark)$/, near: "Theme", why: "the list of themes" }, { press: LOOK[look], within: "[role=menu],[role=listbox],[role=dialog]", why: `the theme ${look}` }] as Act[]) : []),
    ];
    return { because: "the browser keeps these itself; Notion's servers do not have them", target: "look of Notion in one browser", page: LOOKS, steps, ...(look && !contrast && !links ? { recipe } : {}), help: ["The page shows the new look at once; no command can read it back"] };
  },
});

const account: Group = {
  name: "account",
  summary: "Your own account: profile, language, notifications, privacy, devices, addresses",
  subcommands: {
    show, settings, set, profile, devices, "sign-out": signOut,
    "email-main": emailCommand("account email-main", "Make another address of the account the main one", "account-email-main", "Notion writes to it, and others see it", "main address"),
    "email-remove": emailCommand("account email-remove", "Remove an address of the account", "account-email-remove", "it no longer opens the account", "none"),
    cookies, support, delete: remove, theme,
  },
  fallback: "show",
};

export default account;

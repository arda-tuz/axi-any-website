import { dict, dicts, flagString, head, isDict, moves, str, usage, view, type Command, type Dict, type Group, type Output } from "axi-site-kit";
import { defineChange } from "../../change.ts";
import { BIN, HOME } from "../../format.ts";
import { defineList, repeat } from "../../listing.ts";
import { loadPerson } from "../../refs.ts";
import { api } from "./api.ts";

/** The settings of a reader (`/settings`): notifications, what the feed shows, the other switches, name and bio. */
const PAGE = `${HOME}/settings`;
const onOff = (value: unknown): string => (value === true ? "on" : value === false ? "off" : str(value, "-"));
const wants = (given: string | undefined): boolean => (given === "on" ? true : given === "off" ? false : usage(`'${given ?? ""}' is neither on nor off`));
const STATE = { name: "state", desc: "on or off", required: true };

const notifications = defineList(
  { path: "settings notifications", summary: "Which notifications come, by e-mail and on the phone", name: "notifications", noun: "notification", per: "all of them", columns: ["email", "push"], examples: [`${BIN} settings notifications`] },
  async () => ({ list: "notifications", view: view("your notifications", "as Substack names them"), ask: () => api.call("notifications"), rows: (page) => Object.entries(page).filter(([, one]) => isDict(one)).map(([id, one]) => ({ id, email: onOff(dict(one).email), push: onOff(dict(one).push) })), page: PAGE, open: `${BIN} settings notify <id> --by email off`, command: `${BIN} settings notifications` }),
);
const notify = defineChange(api, {
  spec: { path: "settings notify", summary: "Turn one notification on or off", positionals: [{ name: "notification", desc: "Its name in `settings notifications`", required: true }, STATE], flags: [{ name: "by", type: "string", value: "<way>", desc: "email (default) or push: on the phone", choices: ["email", "push"] }], examples: [`${BIN} settings notify poll off --by email`] },
  plan: async (parsed) => {
    const [topic = "", given] = parsed.positionals;
    const enabled = wants(given);
    const medium = flagString(parsed, "by") ?? "email";
    const read = async (): Promise<Record<string, string>> => {
      const all = dict(await api.call("notifications"));
      return isDict(all[topic]) ? { [medium]: onOff(dict(all[topic])[medium]) } : usage(`Substack has no notification '${topic}'`, [`Names: ${Object.keys(all).join(", ")}`]);
    };
    const wanted = { [medium]: enabled ? "on" : "off" };
    return { target: `your notification ${topic} by ${medium}`, effect: `turn it ${given}`, operation: "notifications-set", input: { body: { topic, medium, enabled } }, done: `turned it ${given}`, sets: wanted, first: await read(), read, settle: true, noop: (before) => (before[medium] === wanted[medium] ? `it is ${given} already` : undefined), check: `${BIN} settings notifications`, help: [`Undo: \`${BIN} settings notify ${topic} ${enabled ? "off" : "on"} --by ${medium}\``] };
  },
});

const feed: Command = {
  spec: { path: "settings feed", screen: "item", kind: "read", summary: "What your feed shows more and less of", examples: [`${BIN} settings feed`] },
  run: async () => {
    const controls = dict(await api.call("feed-controls"));
    const plain = Object.fromEntries(Object.entries(controls).filter(([, value]) => !Array.isArray(value) && !isDict(value)).map(([name, value]) => [name, typeof value === "boolean" ? onOff(value) : value]));
    const chosen = dicts(controls.interests).filter((one) => one.sentiment);
    return {
      ...head(view("what your feed shows"), { page: `${HOME}/home` }),
      feed: { ...plain, muted_words: phrasesIn(controls).join(", ") || "none", topics_chosen: chosen.length ? chosen.map((one) => `${str(one.name)} (${wishOf(one)})`).join(", ") : `none of ${dicts(controls.interests).length}` } as Output,
      ...moves([{ action: "change one", command: `${BIN} settings feed-set <name> <value>` }, { action: "more or less of a topic", command: `${BIN} settings topics` }, { action: "mute words", command: `${BIN} settings phrase "<words>" on` }, { action: "see whom you mute and block", command: `${BIN} people blocked` }]),
    };
  },
};
const feedSet = defineChange(api, {
  spec: { path: "settings feed-set", summary: "More or less of something in your feed", positionals: [{ name: "name", desc: "A name of `settings feed`, for example video_preference", required: true }, { name: "value", desc: "A number for a preference (5 is the middle), or on / off", required: true }], examples: [`${BIN} settings feed-set video_preference 3`, `${BIN} settings feed-set auto_play_video off`] },
  plan: async (parsed) => {
    const [name = "", given = ""] = parsed.positionals;
    const read = async (): Promise<Dict> => dict(await api.call("feed-controls"));
    const now = await read();
    if (!(name in now) || Array.isArray(now[name])) usage(`the feed has no setting '${name}'`, [`Names: ${Object.entries(now).filter(([, value]) => !Array.isArray(value)).map(([key]) => key).join(", ")}`]);
    const preference = typeof now[name] === "boolean" ? wants(given) : /^\d+$/.test(given) ? Number(given) : usage(`${name} takes a number`);
    const say = (all: Dict): Record<string, string> => ({ [name]: typeof all[name] === "boolean" ? onOff(all[name]) : str(all[name]) });
    return { target: `your feed setting ${name}`, effect: `set it to ${given}`, operation: "feed-controls-set", input: { path: { name }, body: { preference } }, done: `set it to ${given}`, sets: { [name]: given }, first: say(now), read: async () => say(await read()), settle: true, noop: (before) => (before[name] === given ? `it is ${given} already` : undefined), check: `${BIN} settings feed`, help: [`Undo: \`${BIN} settings feed-set ${name} ${say(now)[name]}\``] };
  },
});

const WISH: Record<string, string | null> = { more: "positive", less: "negative", neutral: null };
const wishOf = (topic: Dict): string => (topic.sentiment === "positive" ? "more" : topic.sentiment === "negative" ? "less" : "neutral");
const topics = defineList(
  { path: "settings topics", summary: "The topics of which your feed can show more or less", name: "topics", noun: "topic", per: "all of them", columns: ["name", "wish"], flags: [{ name: "search", type: "string", value: "<word>", desc: "Only topics with this word" }], examples: [`${BIN} settings topics --search design`] },
  async (parsed) => {
    const word = flagString(parsed, "search")?.toLowerCase();
    return { list: `topics ${word ?? ""}`, view: view(`topics for your feed${word ? ` with "${word}"` : ""}`, "those you chose first, then by name"), ask: () => api.call("feed-controls"), rows: (page) => dicts(page.interests).filter((one) => !word || str(one.name).toLowerCase().includes(word)).sort((a, b) => Number(wishOf(a) === "neutral") - Number(wishOf(b) === "neutral") || str(a.name).localeCompare(str(b.name))).map((one) => ({ id: str(one.tagId), name: str(one.name), wish: wishOf(one) })), page: `${HOME}/home`, open: `${BIN} settings topic <id> more|less|neutral`, command: `${BIN} settings topics${repeat(parsed, ["search"])}`, ...(word ? { emptyScope: `with "${word}"` } : {}) };
  },
);
const topic = defineChange(api, {
  spec: { path: "settings topic", summary: "More or less of a topic in your feed", positionals: [{ name: "topic", desc: "Its name or number in `settings topics`", required: true }, { name: "wish", desc: "more, less, or neutral", required: true }], examples: [`${BIN} settings topic "Web Design" more`] },
  plan: async (parsed) => {
    const [given = "", wish = ""] = parsed.positionals;
    if (!(wish in WISH)) usage(`'${wish}' is not more, less or neutral`);
    const find = async (): Promise<Dict> => {
      const all = dicts(dict(await api.call("feed-controls")).interests);
      return all.find((one) => str(one.tagId) === given || str(one.name).toLowerCase() === given.toLowerCase()) ?? usage(`Substack has no topic '${given}'`, [`Run \`${BIN} settings topics --search "<word>"\` for the names`]);
    };
    const now = await find();
    return { target: `the topic ${str(now.name)} in your feed`, effect: `show ${wish}`, operation: "feed-controls-set", input: { path: { name: "interests" }, body: { preference: [{ tagId: now.tagId, sentiment: WISH[wish] }] } }, done: `set it to ${wish}`, sets: { wish }, first: { wish: wishOf(now) }, read: async () => ({ wish: wishOf(await find()) }), settle: true, noop: (before) => (before.wish === wish ? `it is ${wish} already` : undefined), check: `${BIN} settings topics`, help: [`Undo: \`${BIN} settings topic ${str(now.tagId)} ${wishOf(now)}\``] };
  },
});
const phrasesIn = (controls: Dict): string[] => (Array.isArray(controls.hidden_phrases) ? controls.hidden_phrases.map((one) => (isDict(one) ? str(one.phrase ?? one.text) : str(one))) : []);
const phrase = defineChange(api, {
  spec: { path: "settings phrase", summary: "Mute a word or phrase in your feed, or take that back", positionals: [{ name: "words", desc: "The word or phrase", required: true }, STATE], notes: ["on: notes and posts with it stay away from your feed"], examples: [`${BIN} settings phrase "crypto" on`] },
  plan: async (parsed) => {
    const [given = "", state] = parsed.positionals;
    const hidden = wants(state);
    const words = given.trim() || usage("no words to mute");
    const read = async (): Promise<Record<string, string>> => ({ muted: onOff(phrasesIn(dict(await api.call("feed-controls"))).some((one) => one.toLowerCase() === words.toLowerCase())) });
    return { target: `the words "${words}" in your feed`, effect: `mute them: ${state}`, operation: "feed-controls-set", input: { path: { name: "hidden_phrases" }, body: { preference: [{ phrase: words, hidden }] } }, done: hidden ? "muted them" : "no longer muted", sets: { muted: onOff(hidden) }, first: await read(), read, settle: true, noop: (before) => (before.muted === onOff(hidden) ? `that is ${state} already` : undefined), check: `${BIN} settings feed`, help: [`Undo: \`${BIN} settings phrase ${JSON.stringify(words)} ${hidden ? "off" : "on"}\``] };
  },
});

const switches = async (): Promise<Dict> => dict(dict(await api.call("settings-read")).settings);
const other = defineList(
  { path: "settings list", summary: "The other switches of the settings page", name: "settings", noun: "setting", per: "all of them", columns: ["state"], examples: [`${BIN} settings`] },
  async () => ({ list: "settings", view: view("your settings", "as Substack names them"), ask: () => api.call("settings-read"), rows: (page) => Object.entries(dict(page.settings)).map(([id, value]) => ({ id, state: onOff(value) })), page: PAGE, tabs: `notifications: \`${BIN} settings notifications\`, feed: \`${BIN} settings feed\`, subscriptions: \`${BIN} pub list\`, blocked people: \`${BIN} people blocked\``, open: `${BIN} settings set <id> on|off`, command: `${BIN} settings list` }),
);
const set = defineChange(api, {
  spec: { path: "settings set", summary: "Turn one of the other switches on or off", positionals: [{ name: "name", desc: "Its name in `settings list`", required: true }, STATE], examples: [`${BIN} settings set autoPlayVideo off`] },
  plan: async (parsed) => {
    const [name = "", given] = parsed.positionals;
    const value = wants(given);
    const now = await switches();
    if (typeof now[name] !== "boolean") usage(`Substack has no setting '${name}'`, [`Names: ${Object.keys(now).join(", ")}`]);
    return { target: `your setting ${name}`, effect: `turn it ${given}`, operation: "settings-set", input: { body: { settingName: name, settingValue: value } }, done: `turned it ${given}`, sets: { [name]: onOff(value) }, first: { [name]: onOff(now[name]) }, read: async () => ({ [name]: onOff((await switches())[name]) }), settle: true, noop: (before) => (before[name] === onOff(value) ? `it is ${given} already` : undefined), check: `${BIN} settings list`, help: [`Undo: \`${BIN} settings set ${name} ${value ? "off" : "on"}\``] };
  },
});

const profile = defineChange(api, {
  spec: { path: "settings profile", summary: "Change the name or the bio on your profile", flags: [{ name: "bio", type: "string", value: "<text>", desc: 'The new bio, whole; --bio "" empties it' }, { name: "name", type: "string", value: "<name>", desc: "The new name" }], examples: [`${BIN} settings profile --bio "I write about ships"`] },
  plan: async (parsed) => {
    const sets: Record<string, string> = {};
    for (const key of ["bio", "name"]) if (typeof parsed.flags[key] === "string") sets[key] = (parsed.flags[key] as string).trim();
    if (!Object.keys(sets).length) usage("nothing to change", ["Give --bio or --name"]);
    if (sets.name === "") usage("the name cannot be empty");
    const read = async (): Promise<Record<string, string>> => {
      const me = await loadPerson("me");
      return { bio: str(me.bio), name: str(me.name) };
    };
    return { target: `your profile ${api.client().user?.name ?? ""}`.trim(), effect: `set ${Object.entries(sets).map(([key, value]) => `the ${key} to "${value}"`).join(" and ")}`, operation: "profile-set", input: { body: sets }, done: "changed the profile", sets, first: await read(), read, settle: true, noop: (before) => (Object.entries(sets).every(([key, value]) => before[key] === value) ? "it says that already" : undefined), check: `${BIN} people view me`, help: ["Undo: change it back to what stands under `before`"] };
  },
});

const settings: Group = { name: "settings", summary: "Your notifications, what the feed shows, switches, name and bio", subcommands: { list: other, set, notifications, notify, feed, "feed-set": feedSet, topics, topic, phrase, profile }, fallback: "list" };
export default settings;

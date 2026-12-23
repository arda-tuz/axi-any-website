import { decodeEntities, dict, dicts, fail, flagString, head, list as items, moves, plural, str, usage, view, type Command, type Dict, type Group, type Output, type State } from "axi-site-kit";
import { api as shared } from "../../api.ts";
import { defineChange } from "../../change.ts";
import { BIN, HOME, pageOf, who } from "../../format.ts";
import { allProjects, idIn, loadProject, PROJECT } from "../../refs.ts";
import { near } from "../../room.ts";
import { defineRows } from "../../rows.ts";
import { api } from "./api.ts";

const WORDS: Record<string, string> = { collaborators: "people who can edit a project, you not counted (-1: any number)", compileTimeout: "seconds a compile may take", compileGroup: "compile servers", versioning: "whole history, not only the last 24 hours", trackChanges: "tracked changes", gitBridge: "git", github: "GitHub", dropbox: "Dropbox", mendeley: "Mendeley", zotero: "Zotero", papers: "Papers", referencesSearch: "advanced search of references", symbolPalette: "symbol palette", offlineMode: "editing without a connection", aiUsageQuota: "AI assistant" };
const see: Command = {
  spec: { path: "account view", screen: "item", summary: "Who is signed in, the addresses, what the plan allows", examples: [`${BIN} account`] },
  run: async () => {
    const [me, emails, features] = await Promise.all([shared.call("me").then(dict), api.call("emails").then(dicts), api.call("features").then(dict)]);
    return {
      ...head(view("the account"), { page: `${HOME}/user/settings` }),
      account: { name: who({ first_name: me.first_name, last_name: me.last_name }), id: str(me.id), emails: emails.map((one) => `${str(one.email)}${one.default ? " (main)" : ""}${one.confirmedAt ? "" : " (not confirmed)"}`).join(", ") },
      plan_allows: Object.fromEntries(Object.entries(WORDS).filter(([key]) => key in features).map(([key, says]) => [says, typeof features[key] === "boolean" ? (features[key] ? "yes" : "no") : features[key]])),
      ...moves([{ action: "settings of the editor", command: `${BIN} account settings` }, { action: "notices", command: `${BIN} account notifications` }, { action: "own words of the spelling check", command: `${BIN} account words` }, { action: "people you shared projects with", command: `${BIN} account contacts` }], ["change the plan, the password, the addresses, or delete the account: only on the page"]),
    } as Output;
  },
};

/** The settings and the dictionary stand only in the page of the editor, the same in every project. */
const IN = { name: "project", type: "string" as const, value: "<project>", desc: "The project whose page is read (default: the one changed last); the answer is the same in all" };
const meta = (html: string, name: string): unknown => JSON.parse(decodeEntities(new RegExp(`name="${name}"[^>]*content="([^"]*)"`).exec(html)?.[1] ?? "null"));
async function editor(given: string | undefined): Promise<string> {
  const id = given ? (idIn(given) ?? (await loadProject(given)).id) : str((await allProjects()).find((one) => !one.trashed && !one.archived)?.id);
  if (!id) fail("NOT_FOUND", "Overleaf shows this only beside a project, and the account has none", [`Make one: \`${BIN} projects create "<name>"\``]);
  return String(await api.call("editor-page", { path: { project: id } }));
}
/** The settings a person can choose in the editor's menu, by the words of this tool: Overleaf's name, what it is, its values. */
const SETTINGS: Record<string, { key: string; says: string; values: string[] | "number" | "switch" | "theme" }> = {
  theme: { key: "overallTheme", says: "colours of the whole page", values: ["", "light-", "system"] },
  "editor-theme": { key: "editorTheme", says: "colours of the code", values: "theme" },
  "light-theme": { key: "editorLightTheme", says: "colours of the code by day, with theme system", values: "theme" },
  "dark-theme": { key: "editorDarkTheme", says: "colours of the code by night, with theme system", values: "theme" },
  "font-size": { key: "fontSize", says: "size of the code", values: "number" },
  font: { key: "fontFamily", says: "font of the code", values: ["monaco", "lucida", "opendyslexicmono"] },
  "line-height": { key: "lineHeight", says: "space between lines", values: ["compact", "normal", "wide"] },
  keys: { key: "mode", says: "keys of another editor", values: ["none", "vim", "emacs"] },
  "auto-complete": { key: "autoComplete", says: "offers commands while you type", values: "switch" },
  "auto-close": { key: "autoPairDelimiters", says: "closes brackets", values: "switch" },
  "code-check": { key: "syntaxValidation", says: "marks mistakes in the code", values: "switch" },
  "math-preview": { key: "mathPreview", says: "shows a formula while you type it", values: "switch" },
  "pdf-viewer": { key: "pdfViewer", says: "who shows the PDF", values: ["pdfjs", "native"] },
  "dark-pdf": { key: "darkModePdf", says: "PDF with a dark ground", values: "switch" },
  breadcrumbs: { key: "breadcrumbs", says: "path of the file above the code", values: "switch" },
  tabs: { key: "editorTabs", says: "open files as tabs", values: "switch" },
  "steady-cursor": { key: "nonBlinkingCursor", says: "a cursor that does not blink", values: "switch" },
};
const THEMES: Record<string, string> = { "": "dark", "light-": "light", system: "system" };
const shown = (value: unknown): string => (typeof value === "boolean" ? (value ? "on" : "off") : (THEMES[str(value, "?")] ?? String(value ?? "-")));
const choices = (one: (typeof SETTINGS)[string], html: string): string => (one.values === "switch" ? "on, off" : one.values === "number" ? "10 to 24" : one.values === "theme" ? [...dicts(meta(html, "ol-editorThemes")), ...dicts(meta(html, "ol-legacyEditorThemes"))].map((theme) => str(theme.name)).join(", ") : one.values.map(shown).join(", "));
const settings = defineRows(
  { path: "account settings", summary: "The settings of the editor, for all projects, with the values each can take", name: "settings", noun: "setting", key: "setting", columns: ["value", "is", "can_be"], flags: [IN], examples: [`${BIN} account settings`] },
  async (parsed) => {
    const html = await editor(flagString(parsed, "project"));
    const now = dict(meta(html, "ol-userSettings"));
    return { view: view("the settings of the editor", "as this tool names them"), rows: Object.entries(SETTINGS).filter(([, one]) => one.key in now).map(([name, one]) => ({ setting: name, value: shown(now[one.key]), is: one.says, can_be: choices(one, html) })), page: `${HOME}/user/settings`, tabs: `account: \`${BIN} account view\`, own words: \`${BIN} account words\``, open: "nothing: a setting is whole in its row", command: `${BIN} account settings`, help: [`Change one: \`${BIN} account set font-size 14\``, `Settings of one project (compiler, main file): \`${BIN} projects settings <project>\``] };
  },
);
const set = defineChange(api, {
  spec: { path: "account set", summary: "Change a setting of the editor, for all projects", positionals: [{ name: "setting", desc: `${Object.keys(SETTINGS).join(", ")}`, required: true }, { name: "value", desc: "The new value, as `account settings` lists them", required: true }], flags: [IN], examples: [`${BIN} account set font-size 14`] },
  plan: async (parsed) => {
    const [name = "", given = ""] = parsed.positionals;
    const one = SETTINGS[name] ?? usage(`there is no setting '${name}'`, near(name, Object.keys(SETTINGS), "The settings"));
    const html = await editor(flagString(parsed, "project"));
    const allowed = choices(one, html).split(", ");
    const value = one.values === "switch" ? given === "on" : one.values === "number" ? Number(given) : (Object.entries(THEMES).find(([, says]) => name === "theme" && says === given)?.[0] ?? given);
    if (one.values === "number" ? !(Number(value) >= 10 && Number(value) <= 24) : !allowed.includes(given)) usage(`${name} cannot be '${given}'`, [`It can be: ${allowed.join(", ")}`]);
    const state = (page: string): State => ({ [name]: shown(dict(meta(page, "ol-userSettings"))[one.key]) });
    return { target: `the setting ${name} of the editor`, effect: `make it ${given}`, operation: "settings-set", input: { body: { [one.key]: value } }, done: `set ${name} to ${given}`, first: state(html), sets: { [name]: shown(value) }, read: async () => state(await editor(flagString(parsed, "project"))), noop: (before) => (before[name] === shown(value) ? "it is so already" : undefined), check: `${BIN} account settings` };
  },
});

const words = defineRows(
  { path: "account words", summary: "The words you taught the spelling check", name: "words", noun: "word", key: "word", columns: [], flags: [IN], limit: 200, examples: [`${BIN} account words`] },
  async (parsed) => ({ view: view("your own words of the spelling check", "by name"), rows: items(meta(await editor(flagString(parsed, "project")), "ol-learnedWords")).map((one) => ({ word: String(one) })).sort((a, b) => a.word.localeCompare(b.word)), page: `${HOME}/project`, open: "nothing: a word is whole in its row", command: `${BIN} account words`, help: [`Add some: \`${BIN} account learn <word>\``] }),
);
const teach = (add: boolean): Command =>
  defineChange(api, {
    spec: { path: add ? "account learn" : "account unlearn", summary: add ? "Teach the spelling check words, for all projects" : "Take words out of your own words of the spelling check", positionals: [{ name: "word", desc: "The words", required: true, variadic: true }], flags: [IN], examples: [`${BIN} account ${add ? "learn" : "unlearn"} Overleaf arXiv`] },
    plan: async (parsed) => {
      const chosen = [...new Set(parsed.positionals)];
      const state = async (): Promise<State> => {
        const known = items(meta(await editor(flagString(parsed, "project")), "ol-learnedWords")).map(String);
        return Object.fromEntries(chosen.map((one) => [one, known.includes(one) ? "known" : "not known"]));
      };
      const first = await state();
      const wanted = add ? "known" : "not known";
      const steps = chosen.filter((one) => first[one] !== wanted);
      return { target: "your own words of the spelling check", effect: `${add ? "add" : "take out"} ${chosen.join(", ")}`, steps: (steps.length ? steps : chosen.slice(0, 1)).map((one) => ({ says: `${add ? "add" : "take out"} ${one}`, operation: add ? ("word-learn" as const) : ("word-forget" as const), input: { body: { word: one } } })), resumes: true, done: `${add ? "added" : "took out"} ${plural(steps.length, "word")}`, first, sets: Object.fromEntries(chosen.map((one) => [one, wanted])), read: state, noop: () => (steps.length ? undefined : add ? "they are known already" : "they are not among your words"), check: `${BIN} account words` };
    },
  });

/** A notice in words: Overleaf stores a name for each kind and what goes into it. */
const says = (one: Dict): string => {
  const of = dict(one.messageOpts);
  if (one.templateKey === "notification_project_invite") return `${str(of.userName)} would like you to join "${str(of.projectName)}"`;
  if (one.html) return str(one.html).replace(/<[^>]+>/g, "");
  return `${str(one.templateKey).replace(/^notification_/, "").replace(/_/g, " ")}${Object.keys(of).length ? `: ${Object.values(of).filter((value) => typeof value === "string").join(", ")}` : ""}`;
};
const loadNotices = async (): Promise<Dict[]> => dicts(await api.call("notifications"));
const notices = defineRows(
  { path: "account notifications", summary: "The notices above the list of projects: invitations and the like, and what Overleaf tells everybody", name: "notices", noun: "notice", columns: ["says", "do"], examples: [`${BIN} account notifications`] },
  async () => {
    const [mine, everybody] = await Promise.all([loadNotices(), api.call("system-messages").then(dicts)]);
    return {
      view: view("the notices of the account", "as the page has them"),
      rows: [
        ...mine.map((one) => {
          const of = dict(one.messageOpts);
          return { id: str(one._id), says: says(one), do: one.templateKey === "notification_project_invite" ? `${BIN} share accept ${HOME}/project/${str(of.projectId)}/invite/token/${str(of.token)}` : "-" };
        }),
        ...everybody.map((one) => ({ id: str(one._id), says: str(one.content), do: "-" })),
      ],
      page: `${HOME}/project`, open: "nothing: a notice is whole in its row", command: `${BIN} account notifications`, help: mine.length ? [`Put one away: \`${BIN} account dismiss <id>\``] : [],
    };
  },
);
const dismiss = defineChange(api, {
  spec: { path: "account dismiss", summary: "Put a notice away", positionals: [{ name: "id", desc: "The id of the notice", required: true }], examples: [`${BIN} account dismiss 0123456789abcdef01234567`] },
  plan: async (parsed) => {
    const id = parsed.positionals[0] as string;
    const one = (await loadNotices()).find((each) => each._id === id) ?? fail("NOT_FOUND", `there is no notice '${id}'`, [`All of them: \`${BIN} account notifications\``]);
    return { target: `the notice "${says(one)}"`, effect: "put it away", operation: "notification-dismiss", input: { path: { notification: id } }, done: "put it away", first: { notice: "there" }, sets: { notice: "gone" }, read: async () => ({ notice: (await loadNotices()).some((each) => each._id === id) ? "there" : "gone" }), check: `${BIN} account notifications` };
  },
});
const contacts = defineRows(
  { path: "account contacts", summary: "People you have shared projects with, last first: names to invite", name: "contacts", noun: "contact", key: "person", columns: [], more: ["id"], examples: [`${BIN} account contacts`] },
  async () => ({ view: view("people you have shared projects with", "as Overleaf offers them"), rows: dicts(dict(await api.call("contacts")).contacts).map((one) => ({ person: who(one), id: str(one.id) })), page: `${HOME}/project`, open: "nothing: a person is whole in the row", command: `${BIN} account contacts`, help: [`Invite one: \`${BIN} share invite <project> <e-mail> --role edit\``] }),
);

/** Overleaf's names for its e-mails, in the groups of its own dialog. */
const MAILS: Record<string, string[]> = {
  comments: ["commentOnOwnProject", "commentOnInvitedProject"],
  changes: ["trackedChangesOnOwnProject", "trackedChangesOnInvitedProject"],
  replies: ["repliesOnAuthoredThread", "repliesOnParticipatingThread", "mentionsInThread", "commentResolvedOnAuthoredThread", "commentResolvedOnParticipatingThread", "commentReopenedOnAuthoredThread", "commentReopenedOnParticipatingThread", "trackChangesAcceptedOnAuthoredChange", "trackChangesRejectedOnAuthoredChange"],
};
const MAIL_WORDS: Record<string, string> = { all: "all comments, changes and answers", replies: "only what concerns you: answers, mentions, decisions on your changes", off: "none" };
const loadMails = async (id: string): Promise<Dict> => dict(await api.call("mail-prefs", { path: { project: id } }));
const levelOf = (now: Dict): string => (now.muteAllNotifications ? "off for all projects" : ["comments", "changes"].some((kind) => (MAILS[kind] as string[]).some((key) => now[key])) ? "all" : (MAILS.replies as string[]).some((key) => now[key]) ? "replies" : "off");
const mails: Command = {
  spec: { path: "account emails", screen: "item", summary: "Which e-mails a project sends you", positionals: [PROJECT], examples: [`${BIN} account emails "My paper"`] },
  run: async (parsed) => {
    const given = parsed.positionals[0] ?? "";
    const id = idIn(given) ?? (await loadProject(given)).id;
    const now = await loadMails(id);
    return { ...head(view(`the e-mails of project ${id}`), { page: pageOf(id) }), emails: levelOf(now), means: MAIL_WORDS[levelOf(now)] ?? "-", details: Object.fromEntries(Object.entries(now).filter(([key]) => key !== "muteAllNotifications").map(([key, value]) => [key, value ? "yes" : "no"])), ...moves([{ action: "change", command: `${BIN} account email ${id} <all|replies|off>` }]) } as Output;
  },
};
const mail = defineChange(api, {
  spec: { path: "account email", summary: "Choose which e-mails a project sends you", positionals: [PROJECT, { name: "level", desc: "all, replies (only what concerns you) or off", required: true }], examples: [`${BIN} account email "My paper" replies`] },
  plan: async (parsed) => {
    const [given = "", wish = ""] = parsed.positionals;
    if (!(wish in MAIL_WORDS)) usage(`'${wish}' is no choice`, ["Give all, replies or off"]);
    const id = idIn(given) ?? (await loadProject(given)).id;
    const now = await loadMails(id);
    const wanted = Object.fromEntries(Object.entries(MAILS).flatMap(([kind, keys]) => keys.map((key) => [key, wish === "all" || (wish === "replies" && kind === "replies")])));
    return { target: `the e-mails of project ${id}`, effect: `send ${MAIL_WORDS[wish]}`, operation: "mail-prefs-set", input: { path: { project: id }, body: wanted }, done: `set to ${wish}`, first: { emails: levelOf(now) }, sets: { emails: wish }, read: async () => ({ emails: levelOf(await loadMails(id)) }), noop: (before) => (before.emails === wish ? "it is so already" : undefined), check: `${BIN} account emails ${id}` };
  },
});

const account: Group = { name: "account", summary: "The account: plan, settings of the editor, own words, notices, contacts, e-mails", subcommands: { view: see, settings, set, words, learn: teach(true), unlearn: teach(false), notifications: notices, dismiss, contacts, emails: mails, email: mail }, fallback: "view" };
export default account;

import { defineHandOver, flagBool, flagString, list, str, at, usage, type Act, type Command, type CommandSpec, type Group, type Parsed } from "axi-site-kit";
import { link, needId, short } from "../../ids.ts";
import { readRecord } from "../../records.ts";
import { named, resolve, targetOf } from "../../target.ts";
import { placeNames, placeOf, settings } from "./places.ts";

const BIN = "notion-axi";
const PAGE = { name: "page", desc: "Id, link or exact title", required: true };
/** The `...` at the top right of a page: its name differs between the desktop app and the browser, its class does not. */
const MENU: Act = { press: /./, only: ".notion-topbar-more-button", why: "opens the menu of the page" };

const open: Command = defineHandOver({
  spec: {
    path: "ui open",
    summary: "Open a page, a view, a block or a part of Notion in the browser for the person to see",
    positionals: [{ name: "page", desc: `Id, link or exact title, or one of: ${placeNames.join(", ")}`, required: true }],
    flags: [
      { name: "view", type: "string", value: "<view>", desc: "This view of the database" },
      { name: "block", type: "string", value: "<block>", desc: "Scroll to this block" },
    ],
    examples: [`${BIN} ui open <page>`, `${BIN} ui open <database> --view <view>`, `${BIN} ui open imports`],
  },
  plan: async (parsed) => {
    const given = parsed.positionals[0] as string;
    const place = await placeOf(given);
    const [view, block] = [flagString(parsed, "view"), flagString(parsed, "block")];
    const page = place ? undefined : await resolve(given);
    const address = place ?? `${link((page as { id: string }).id)}${view ? `?v=${short(needId(view, "a view", `${BIN} view list <database>`))}` : ""}${block ? `#${short(needId(block, "a block", `${BIN} block list <page>`))}` : ""}`;
    return { because: "nothing is opened yet: only a browser can show it", target: page ? named("page", page.id, page.title) : given, page: address, steps: [`Open ${address}`], recipe: [{ open: address }] };
  },
});

const present: Command = defineHandOver({
  spec: { path: "ui present", summary: "Show a page as slides, full screen; each divider starts a new slide", positionals: [PAGE], examples: [`${BIN} ui present <page>`] },
  plan: async (parsed) => {
    const { id, title } = await targetOf(parsed);
    const block = await readRecord("block", id);
    const slides = list(block?.content).length;
    return {
      because: "not started: a presentation runs in the browser only",
      target: named("page", id, title),
      ...(slides ? {} : { about: { note: "the page is empty: there is nothing to show" } }),
      page: link(id),
      steps: [`Open ${link(id)}`, "Open the menu `...` at the top right", "Type Present into the search box of the menu and press 'Present'", "Go through the slides with the arrow keys, leave with Escape"],
      recipe: [{ open: link(id) }, MENU, { fill: /^Search actions/, text: "Present" }, { press: /^Present/, only: "[role=option],[role=menuitem]", why: "starts the presentation" }, { there: /^(Exit presentation|Next slide|Presentation controls)$/ }],
      help: ["The tab has to be the one in front: Notion starts a presentation only on a page that is seen", `Dividers make the slides: \`${BIN} page edit <page> --append "---"\``],
    };
  },
});

const record: Command = defineHandOver({
  spec: { path: "ui record", summary: "Record a meeting with the microphone into a meeting note; Notion writes transcript and summary", positionals: [{ name: "note", desc: "The meeting note: id, link or exact title", required: true }], examples: [`${BIN} ui record <note>`], notes: [`\`${BIN} meeting create "<title>"\` makes the note first; a recording you have goes through \`meeting transcribe\``] },
  plan: async (parsed) => {
    const { id, title } = await targetOf(parsed);
    const state = str(at(await readRecord("block", id), "type"));
    if (state && state !== "meeting_note_page" && state !== "transcription") usage(`'${title ?? short(id)}' is no meeting note`, [`Run \`${BIN} meeting create "<title>"\` to make one`, `Run \`${BIN} meeting list\` for those you have`]);
    return {
      because: "not recording: only the page can hear the microphone",
      target: named("meeting note", id, title),
      page: link(id),
      steps: [`Open ${link(id)}`, "Press 'Start transcribing'; tell the others that they are recorded", "The person allows the microphone when the browser asks", "Press 'Stop' at the end: the summary comes by itself"],
      recipe: [{ open: link(id) }, { press: /^(Start transcribing|Transcribe)$/, why: "starts the recording" }],
      recipeLeaves: "the person allows the microphone, and presses 'Stop' at the end",
      readBack: `${BIN} meeting show ${short(id)} --transcript`,
    };
  },
});

const draw: Command = defineHandOver({
  spec: { path: "ui draw", summary: "Draw by hand in a page", positionals: [PAGE], examples: [`${BIN} ui draw <page>`], notes: ["Diagrams made of text need no browser: a mermaid code block in `page edit` draws them"] },
  plan: async (parsed) => {
    const { id, title } = await targetOf(parsed);
    return {
      because: "not drawn: strokes come from the page's own canvas only",
      target: named("page", id, title),
      page: link(id),
      steps: [`Open ${link(id)}`, "Click below the last line, type /drawing and press Enter. Notion opens this block to some accounts only: without it take /excalidraw", "Draw, then click outside the canvas"],
      recipe: [{ open: link(id) }],
      recipeLeaves: "the block and the drawing itself",
      readBack: `${BIN} page get ${short(id)}`,
    };
  },
});

interface Service {
  name: string;
  /** Where in the settings, when it is not the list of connections. */
  tab?: "mail-and-calendar";
}

const SERVICES: Record<string, Service> = {
  calendar: { name: "Google Calendar", tab: "mail-and-calendar" },
  "google-calendar": { name: "Google Calendar", tab: "mail-and-calendar" },
  outlook: { name: "Outlook", tab: "mail-and-calendar" },
  gmail: { name: "Gmail", tab: "mail-and-calendar" },
  slack: { name: "Slack" },
  github: { name: "GitHub" },
  "google-drive": { name: "Google Drive" },
  jira: { name: "Jira" },
  linear: { name: "Linear" },
  figma: { name: "Figma" },
  sharepoint: { name: "SharePoint" },
  teams: { name: "Microsoft Teams" },
  discord: { name: "Discord" },
};

const connect: Command = defineHandOver({
  spec: { path: "ui connect", summary: "Connect an outside account to Notion: calendar, mail, Slack, GitHub, Google Drive and more", positionals: [{ name: "service", variadic: true, desc: `${Object.keys(SERVICES).join(", ")}, or the name of another one`, required: true }], examples: [`${BIN} ui connect calendar`, `${BIN} ui connect slack`] },
  plan: async (parsed) => {
    const given = parsed.positionals.join(" ");
    const { name, tab }: Service = SERVICES[given.toLowerCase().replace(/\s+/g, "-")] ?? { name: given };
    const page = await settings(tab ?? "connections");
    const press: Act[] = tab ? [] : [{ fill: /^Search connections/, text: name }, { press: new RegExp(`^(Connect|Manage) ${name.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}$`, "i"), why: "opens the sign-in of the service" }];
    return {
      because: "not connected: the service asks the person to sign in and to agree, in its own window",
      target: name,
      page,
      steps: [`Open ${page}`, tab ? `Press the button that adds or connects an account, choose ${name}` : `Type ${name} into 'Search connections' and press 'Connect' beside it ('Manage' when it is connected)`, `The person signs in at ${name} and agrees`],
      recipe: [{ open: page }, ...press],
      recipeLeaves: tab ? `choosing ${name} and the sign-in, which the person does` : "the sign-in, which the person does",
      readBack: tab === "mail-and-calendar" ? `${BIN} calendar calendars` : `${BIN} workspace connections`,
    };
  },
});

const SOURCES: Record<string, { name: string; file: string }> = {
  asana: { name: "Asana", file: "export the project as CSV" },
  confluence: { name: "Confluence", file: "export the space as HTML (.zip) and add `--from confluence`" },
  evernote: { name: "Evernote", file: "export the notebook as HTML" },
  "google-docs": { name: "Google Docs", file: "download the document as .docx or .md" },
  monday: { name: "Monday.com", file: "export the board as .xlsx" },
  quip: { name: "Quip", file: "export the document as .docx or .html" },
  trello: { name: "Trello", file: "export the board as CSV" },
  workflowy: { name: "Workflowy", file: "export the outline as text" },
  granola: { name: "Granola", file: "copy the notes as markdown" },
};

const bring: Command = defineHandOver({
  spec: { path: "ui import", summary: "Import from another app by signing in to it: Trello, Asana, Evernote, Google Docs and more", positionals: [{ name: "app", variadic: true, desc: Object.keys(SOURCES).join(", "), required: true }], examples: [`${BIN} ui import trello`], notes: [`A file exported from the app needs no browser: \`${BIN} import <file> --to <page>\``] },
  plan: async (parsed) => {
    const given = parsed.positionals.join("-").toLowerCase().replace(/[ .]+/g, "-").replace(/-com$/, "");
    const source = SOURCES[given] ?? usage(`Notion does not import from '${parsed.positionals.join(" ")}' by itself`, [`It knows ${Object.keys(SOURCES).join(", ")}`, `Any other app: export its data as CSV, HTML, markdown or .docx, then \`${BIN} import <file> --to <page>\``]);
    const page = await settings("imports");
    return {
      because: `not imported: ${source.name} asks the person to sign in, in its own window`,
      target: source.name,
      about: { without_a_browser: `${source.file}, then \`${BIN} import <file> --to <page>\`` },
      page,
      steps: [`Open ${page}`, `Under 'Third-party imports' press '${source.name}'`, `The person connects the ${source.name} account`, "Choose what to import and where to, and start it"],
      recipe: [{ open: page }, { press: new RegExp(`^${source.name.replace(".", "\\.")}`), why: "opens the import from this app" }],
      recipeLeaves: "the sign-in, which the person does, and the choice of what to import",
      readBack: `${BIN} import list`,
    };
  },
});

/** What only the person can do in the settings of the account: each opens the window, and leaves codes, passwords and keys to the person. */
const account = (spec: Pick<CommandSpec, "path" | "summary"> & Partial<CommandSpec>, tab: "profile" | "plans" | "ai-usage", words: { because: string; steps: string[]; press?: Act[]; leaves: string; readBack?: string } | ((parsed: Parsed) => { because: string; steps: string[]; press?: Act[]; leaves: string; readBack?: string })): Command =>
  defineHandOver({
    spec: { examples: [`${BIN} ${spec.path}`], ...spec },
    plan: async (parsed) => {
      const { because, steps, press = [], leaves, readBack } = typeof words === "function" ? words(parsed) : words;
      const page = await settings(tab);
      return { because, target: "your account", page, steps: [`Open ${page}`, ...steps], recipe: [{ open: page }, ...press], recipeLeaves: leaves, ...(readBack ? { readBack } : {}) };
    },
  });

const email = account({ path: "ui email", summary: "Change the email address of the account" }, "profile", {
  because: "not changed: Notion sends codes to the old and the new address, which the person reads",
  steps: ["Press 'Change email' (or 'Manage emails', to add a second address)", "The person asks for the code, types it in, gives the new address and its code"],
  press: [{ press: /^(Change email|Manage emails)$/, why: "opens the window for the address" }],
  leaves: "the codes and the new address, which the person types",
  readBack: `${BIN} account show`,
});

const password = account({ path: "ui password", summary: "Set, change or remove the password of the account" }, "profile", {
  because: "not changed: a password is typed by the person alone, never handed to a tool",
  steps: ["Press 'Change password' or 'Add password'; Notion shows neither while signing in with a password is turned off, which two-factor authentication turns on again", "The person types the old and the new password"],
  press: [{ press: /^(Change password|Add password)$/, why: "opens the window for the password" }],
  leaves: "the passwords, which the person types",
});

const passkey = account({ path: "ui passkey", summary: "Add a passkey for signing in, or delete one" }, "profile", {
  because: "not added: the passkey is made by the person's own device",
  steps: ["Press 'Add passkey' (or 'Manage passkeys', to delete one)", "The person confirms with fingerprint, face or PIN"],
  press: [{ press: /^(Add passkey|Manage passkeys)$/, why: "opens the window for passkeys" }],
  leaves: "the confirmation on the device, which the person gives",
});

const twoStep = account({ path: "ui two-step", summary: "Turn two-factor authentication on or off" }, "profile", {
  because: "not changed: the code comes from the person's phone",
  steps: ["Press 'Add verification method' beside Two-factor authentication, or the method that is on", "The person types the password and the code, and keeps the backup codes"],
  press: [{ press: /^Add verification method$/, why: "opens the choice of a second step" }],
  leaves: "password, code and backup codes are the person's",
});

const plan = account(
  { path: "ui plan", summary: "Change the plan, or add AI credits", flags: [{ name: "credits", type: "boolean", desc: "The page with AI credits" }], examples: [`${BIN} ui plan`, `${BIN} ui plan --credits`] },
  "plans",
  {
    because: "nothing was bought or changed: the person chooses and pays on the page",
    steps: ["The person chooses the plan and pays"],
    leaves: "the choice and the payment, which are the person's",
    readBack: `${BIN} workspace plan`,
  },
);

const buy: Command = {
  ...plan,
  run: (parsed) => (flagBool(parsed, "credits") ? credits.run(parsed) : plan.run(parsed)),
};
const credits = account({ path: "ui plan", summary: "Add AI credits" }, "ai-usage", {
  because: "nothing was bought: the person chooses and pays on the page",
  steps: ["The person adds credits and pays"],
  leaves: "the choice and the payment, which are the person's",
  readBack: `${BIN} agent credits`,
});

const APPS: Record<string, { name: string; page: string }> = {
  notion: { name: "the Notion app", page: "https://www.notion.com/desktop" },
  calendar: { name: "Notion Calendar", page: "https://www.notion.com/product/calendar/download" },
  clipper: { name: "the web clipper", page: "https://www.notion.com/web-clipper" },
};

const app: Command = defineHandOver({
  spec: { path: "ui app", summary: "Install the desktop app, Notion Calendar or the web clipper", positionals: [{ name: "app", desc: "notion (default), calendar or clipper" }], examples: [`${BIN} ui app`, `${BIN} ui app clipper`] },
  plan: async (parsed) => {
    const given = parsed.positionals[0] ?? "notion";
    const { name, page } = APPS[given] ?? usage(`no app '${given}'`, [`It is one of ${Object.keys(APPS).join(", ")}`]);
    return { because: "not installed: the person downloads and installs it", target: name, page, steps: [`Open ${page}`, "The person downloads and installs it"], recipe: [{ open: page }], recipeLeaves: "the download and the installation, which the person does" };
  },
});

const group: Group = {
  name: "ui",
  summary: "What only a browser can do: show a page, present, record a meeting, connect accounts, sign-in and payment settings",
  subcommands: { open, present, record, draw, connect, import: bring, email, password, passkey, "two-step": twoStep, plan: buy, app },
};

export default group;

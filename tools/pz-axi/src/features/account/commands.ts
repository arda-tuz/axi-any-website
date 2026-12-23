import { readFileSync, statSync } from "node:fs";
import { basename, extname, resolve } from "node:path";
import {
  asOf,
  count,
  defineWrite,
  deleteSession,
  dict,
  dicts,
  empty,
  fail,
  flagBool,
  flagInt,
  flagString,
  formatBytes,
  head,
  listView,
  moves,
  num,
  plural,
  readSession,
  readStdinText,
  savedDefault,
  str,
  strings,
  usage,
  view,
  type Command,
  type Dict,
  type FlagSpec,
  type Group,
  type Output,
  type Parsed,
  type State,
  type WritePlan,
} from "axi-site-kit";
import { accountUrl, classMenuUrl, joinUrl, marked, tabLine } from "../../around.ts";
import { BIN, classId } from "../../piazza.ts";
import { site } from "../../site.ts";
import { api } from "./api.ts";
import {
  activeClasses,
  classLabel,
  colorKey,
  colorName,
  COLORS,
  compactMode,
  configOf,
  darkMode,
  emailPrefs,
  emailSummary,
  emailWord,
  inactiveClasses,
  isActive,
  isInstructor,
  menuClasses,
  movedPositions,
  NEW_VALUES,
  networkOf,
  networkSectionShown,
  networksOf,
  newPosts,
  onOff,
  otherEmails,
  pushOn,
  pushPrefs,
  readUser,
  roleWord,
  statusWord,
  UPDATE_VALUES,
  type EmailPrefs,
  type User,
} from "./user.ts";

/**
 * The account: the Account Settings page (Personal Settings, Class & Email Settings, Interface
 * Settings, and in the installed app Push Notifications), the class menu of the top bar (its
 * classes, order and badges, its manage view), the user menu (dark and compact mode, Report Bug,
 * Log Out), Join Another Class, the Piazza Network, the financial contribution prompt.
 *
 * Every read is the account page's `window.USER` (one request). A write sends what the page sends
 * and shows the result from the site's own data: from the answer when `user.update` returns the
 * account, else from one read of the page after it.
 */

const isDryRun = (parsed: Parsed): boolean => flagBool(parsed, "dry-run");
const SETTINGS = `${BIN} account settings`;
const CLASSES = `${BIN} account classes`;
const positional = (parsed: Parsed, index: number): string => String(parsed.positionals[index] ?? "").trim();

function onOffArg(text: string, what: string): boolean {
  if (text === "on") return true;
  if (text === "off") return false;
  return usage(`${what} is on or off, not '${text}'`);
}

const CLASS_TARGET = { name: "class", desc: "The class: its id, as in https://piazza.com/class/<id> (`pz-axi account classes` lists them)", required: true };

/** The saved class when the command needs one and none was given; undefined when none is saved. */
const savedClass = (): string | undefined => savedDefault(site, "class")?.value;

// ---------------------------------------------------------------------------------------------
// Reads

interface ClassBox {
  class: string;
  course: string;
  term: string;
  email_notifications: string;
  new_post_option: string;
  auto_follow: string;
  theme: string;
}

/** The option the page shows next to the chosen radio: the hours of Smart Digest, the posts of Real Time. */
const newPostOption = (prefs: EmailPrefs): string => (prefs.new === "auto_throttle" ? `${prefs.throttle} ${prefs.throttle === 1 ? "hour" : "hours"}` : prefs.new === "realtime" ? (prefs.instructorOnly ? "Instructor posts" : "All posts") : "");

function classBox(user: User, network: Dict): ClassBox {
  const nid = str(network.id);
  const prefs = emailPrefs(user, nid);
  return {
    class: nid,
    course: `${str(network.course_number)}: ${str(network.name)}`,
    term: str(network.term),
    email_notifications: emailSummary(prefs),
    new_post_option: newPostOption(prefs),
    auto_follow: prefs.autoFollow ? "yes" : "no",
    theme: colorName(colorKey(user, nid)),
  };
}

const inactiveRow = (network: Dict) => ({ course_no: str(network.course_number), course_name: str(network.name), term: str(network.term), class: str(network.id) });

const settings: Command = {
  spec: {
    path: "account settings",
    screen: "item",
    summary: "The Account Settings page: Personal Settings (name, preferred and other emails, profile picture), Class & Email Settings (each active class with its email notifications and theme), Interface Settings (dark and compact mode)",
    flags: [{ name: "inactive", type: "boolean", desc: "Also list the inactive classes, as the page's Show Inactive Classes table does (by COURSE No.)" }],
    notes: ["One request (the account page). Push Notifications and the Piazza Network are printed as the page has them: the installed app shows the first, and the page hides the second for some accounts (it says so)"],
    examples: [`${BIN} account settings`, `${BIN} account settings --inactive`],
  },
  run: async (parsed) => {
    const user = await readUser();
    const active = activeClasses(user);
    const inactive = inactiveClasses(user);
    const others = otherEmails(user);
    const photo = str(user.photo_url);
    const out: Output = {
      ...head(view("Account Settings of the signed-in account", "the page's sections in its order"), { page: accountUrl }),
      personal_settings: {
        full_name: str(user.name),
        preferred_email: str(user.email),
        other_emails: others.length ? others : "none",
        profile_picture: photo || "none (the page offers Upload)",
      },
      class_and_email_settings: {
        count: count(active.length, active.length, "active class", "active classes"),
        classes: active.length ? active.map((network) => classBox(user, network)) : empty("active class", "in this account", "active classes"),
      },
    };
    if (flagBool(parsed, "inactive")) {
      out.inactive_classes = inactive.length ? { count: count(inactive.length, inactive.length, "inactive class", "inactive classes"), rows: inactive.map(inactiveRow) } : empty("inactive class", "in this account", "inactive classes");
    } else {
      out.inactive_classes = inactive.length ? `${plural(inactive.length, "inactive class", "inactive classes")}: \`${SETTINGS} --inactive\` lists them (Show Inactive Classes)` : "none";
    }
    out.push_notifications = `${onOff(pushOn(user))} (Enable Push Notifications; the installed app shows this switch)`;
    const careers = dict(dict(configOf(user).email_prefs).careers);
    out.piazza_network = networkSectionShown(user)
      ? { in_piazza_network: configOf(user).published === true ? "yes" : "no", event_digests: careers.no_events === true ? "off" : "on" }
      : "the page does not show the Piazza Network section to this account (it is a professor in one of its classes)";
    out.interface_settings = { dark_mode: onOff(darkMode(user)), compact_mode: onOff(compactMode(user)) };
    const push = pushOn(user) ? "off" : "on";
    const inNetwork = configOf(user).published === true;
    return {
      ...out,
      ...moves(
        [
          { action: "Personal Settings: change the name or the preferred email", command: `${BIN} account name --name "<name>"` },
          { action: "Add Another Email", command: `${BIN} account add-email <email>` },
          ...(others.length ? [{ action: "Other Emails, Unlink", command: `${BIN} account remove-email <email>` }] : []),
          { action: "Change Password", command: `${BIN} account password` },
          { action: "Profile Picture, Upload", command: `${BIN} account photo <file>` },
          ...(photo ? [{ action: "Profile Picture, Remove", command: `${BIN} account remove-photo` }] : []),
          ...(networksOf(user).length
            ? [
                { action: "Edit Notifications of a class", command: `${BIN} account notifications <class> --new <realtime|digest|smart|none>` },
                { action: "Theme of a class", command: `${BIN} account color <class> <colour>` },
                { action: "Drop Class", command: `${BIN} account drop <class>` },
              ]
            : []),
          { action: "Join Another Class", command: `${BIN} account find-classes "<text>"` },
          { action: `turn push notifications ${push}`, command: `${BIN} account push ${push}` },
          ...(networkSectionShown(user)
            ? [
                { action: inNetwork ? "leave the Piazza Network" : "join the Piazza Network", command: `${BIN} account network ${inNetwork ? "leave" : "join"}` },
                { action: `turn Event Digests ${careers.no_events === true ? "on" : "off"}`, command: `${BIN} account network event-digests ${careers.no_events === true ? "on" : "off"}` },
              ]
            : []),
          { action: darkMode(user) ? "Enable Light Mode" : "Enable Dark Mode", command: `${BIN} account theme ${darkMode(user) ? "light" : "dark"}` },
          { action: compactMode(user) ? "Exit Compact Mode" : "Enable Compact Mode", command: `${BIN} account compact ${compactMode(user) ? "off" : "on"}` },
          { action: "open the class menu", command: CLASSES },
        ],
      ),
    };
  },
};

const classes: Command = {
  spec: {
    path: "account classes",
    screen: "list",
    summary: "The class menu of the top bar (Class selection): the account's classes in the menu's order, with term, new posts (the badge), status and role; --inactive adds the inactive ones (Show inactive classes)",
    flags: [{ name: "inactive", type: "boolean", desc: "Show the inactive classes too, as the menu's Show inactive classes does" }],
    notes: ["One request (the account page). The top bar's badge is the sum of the new posts of the active classes"],
    examples: [CLASSES, `${CLASSES} --inactive`],
  },
  run: async (parsed) => {
    const user = await readUser();
    const all = flagBool(parsed, "inactive");
    const shown = menuClasses(user, all);
    const listed = menuClasses(user, false);
    const hidden = networksOf(user).length - listed.length;
    const total = listed.reduce((sum, network) => sum + newPosts(user, str(network.id)), 0);
    const rows = shown.map((network) => {
      const nid = str(network.id);
      return { id: nid, course_number: str(network.course_number), name: str(network.name), term: str(network.term), new_posts: newPosts(user, nid), status: statusWord(network), role: roleWord(user, nid) };
    });
    const out = listView({
      name: "classes",
      noun: "class",
      view: view(all ? "the class menu with Show inactive classes on" : "the class menu (Class selection)", "in the menu's order"),
      page: classMenuUrl,
      tabs: hidden > 0 ? tabLine([{ name: "active classes", command: CLASSES }, { name: `with the ${plural(hidden, "inactive class", "inactive classes")}`, command: `${CLASSES} --inactive` }], all ? `with the ${plural(hidden, "inactive class", "inactive classes")}` : "active classes") : "active classes (this one): the account has no inactive ones",
      open: `${BIN} feed --class <id>`,
      rows,
      total: rows.length,
      offset: 0,
      extra: { new_posts: `${total} (the top bar's badge: new posts in the active classes)` },
      help: rows.length ? [`Run \`${BIN} config set class <id>\` to work in one of them without --class`, `Run \`${BIN} account move-class <id> --to <position>\` to reorder the menu (Manage class dropdown)`] : [],
    });
    // The noun's own plural is "classes".
    if (rows.length) out.count = count(rows.length, rows.length, "class", "classes");
    else out.classes = empty("class", all ? "in this account" : "active in this account", "classes");
    return out;
  },
};

const messages: Command = {
  spec: {
    path: "account messages",
    screen: { none: "a number, as the top bar's notice asks for it: `careers messages` is the screen" },
    summary: "How many messages from employers this account has not read (the top bar's notice \"You have a new message from an employer\")",
    notes: ["One request. The messages themselves are read on the careers dashboard: https://piazza.com/careers/dashboard#/messages/"],
    examples: [`${BIN} account messages`],
  },
  run: async () => {
    const unread = num(await api.call("account-unread-messages"), 0);
    return {
      view: view("unread messages from employers", "a count, as the top bar asks for it"),
      as_of: asOf(),
      unread: unread > 0 ? plural(unread, "unread message", "unread messages") : "no unread messages from employers",
      help: ["Messages from employers are read on https://piazza.com/careers/dashboard#/messages/"],
    };
  },
};

// ---------------------------------------------------------------------------------------------
// Interface settings: dark mode, compact mode, push notifications (the whole account)

const ACCOUNT_TARGET = "the signed-in account (every class)";

const theme = defineWrite(api, {
  spec: {
    path: "account theme",
    summary: "Dark or light mode of the interface (the user menu's Enable Dark Mode / Enable Light Mode; Account Settings, Interface Settings, Dark Mode)",
    positionals: [{ name: "mode", desc: "dark or light", required: true }],
    notes: ["Two requests: the change, then the account page to show it"],
    examples: [`${BIN} account theme dark`, `${BIN} account theme light --dry-run`],
  },
  plan: async (parsed) => {
    const mode = positional(parsed, 0);
    if (mode !== "dark" && mode !== "light") usage(`the mode is dark or light, not '${mode}'`);
    const dark = mode === "dark";
    return {
      target: ACCOUNT_TARGET,
      effect: dark ? "turn dark mode on (Enable Dark Mode)" : "turn dark mode off (Enable Light Mode)",
      operation: dark ? "account-set" : "account-unset",
      input: { body: dark ? { stat: "dark_mode", val: 1 } : { stat: "dark_mode" } },
      done: dark ? "turned dark mode on" : "turned dark mode off (light mode)",
      sets: { dark_mode: onOff(dark) },
      read: async () => ({ dark_mode: onOff(darkMode(await readUser())) }),
      check: SETTINGS,
      help: [`Run \`${BIN} account theme ${dark ? "light" : "dark"}\` to undo it`],
    };
  },
});

const compact = defineWrite(api, {
  spec: {
    path: "account compact",
    summary: "Compact mode of the interface: smaller elements (the user menu's Enable Compact Mode / Exit Compact Mode; Account Settings, Interface Settings)",
    positionals: [{ name: "state", desc: "on or off", required: true }],
    notes: ["Two requests: the change, then the account page to show it"],
    examples: [`${BIN} account compact on`, `${BIN} account compact off --dry-run`],
  },
  plan: async (parsed) => {
    const on = onOffArg(positional(parsed, 0), "compact mode");
    return {
      target: ACCOUNT_TARGET,
      effect: on ? "turn compact mode on (Enable Compact Mode)" : "turn compact mode off (Exit Compact Mode)",
      operation: "account-set",
      input: { body: { stat: "feed.compact_mode", val: on ? 1 : 0 } },
      done: on ? "turned compact mode on" : "turned compact mode off",
      sets: { compact_mode: onOff(on) },
      read: async () => ({ compact_mode: onOff(compactMode(await readUser())) }),
      check: SETTINGS,
      help: [`Run \`${BIN} account compact ${on ? "off" : "on"}\` to undo it`],
    };
  },
});

const push = defineWrite(api, {
  spec: {
    path: "account push",
    summary: "Push notifications of the installed app on or off (Account Settings, Push Notifications, Enable Push Notifications); employer message pushes follow the same switch",
    positionals: [{ name: "state", desc: "on or off", required: true }],
    notes: [
      "Two requests: the change, then the account page to show it",
      "Only the installed app (a phone or a desktop web app) shows the switch; a browser tab does not. Registering a device for pushes needs the device's own push token, which only the app has",
      "Per class, the app's New Posts and Followed pushes are saved with the email notifications: `pz-axi account notifications <class> --push-new <on|off> --push-followed <on|off>`",
    ],
    examples: [`${BIN} account push off`, `${BIN} account push on --dry-run`],
  },
  plan: async (parsed) => {
    const on = onOffArg(positional(parsed, 0), "push notifications");
    return {
      target: ACCOUNT_TARGET,
      effect: on ? "turn push notifications on" : "turn push notifications off",
      operation: "account-push-settings",
      input: { body: { no_qa_push: !on, no_career_msg_push: !on } },
      done: on ? "turned push notifications on" : "turned push notifications off",
      sets: { push_notifications: onOff(on) },
      read: async () => ({ push_notifications: onOff(pushOn(await readUser())) }),
      check: SETTINGS,
      help: [`Run \`${BIN} account push ${on ? "off" : "on"}\` to undo it`],
    };
  },
});

// ---------------------------------------------------------------------------------------------
// One class: its theme colour, its email notifications

/** The page's custom colour for a hue: `hsl(<hue>, 75%, 40%)`, darker by 5% until white text on it has a contrast of 5. */
export function customColor(hue: number): string {
  const luminance = (r: number, g: number, b: number): number => {
    const [x, y, z] = [r, g, b].map((v) => {
      const c = v / 255;
      return c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
    }) as [number, number, number];
    return 0.2126 * x + 0.7152 * y + 0.0722 * z;
  };
  const contrast = (h: number, s: number, l: number): number => {
    const sat = s / 100;
    const light = l / 100;
    const c = (1 - Math.abs(2 * light - 1)) * sat;
    const x = c * (1 - Math.abs(((h / 60) % 2) - 1));
    const m = light - c / 2;
    const [r, g, b] = h < 60 ? [c, x, 0] : h < 120 ? [x, c, 0] : h < 180 ? [0, c, x] : h < 240 ? [0, x, c] : h < 300 ? [x, 0, c] : [c, 0, x];
    const lum = luminance(Math.round(255 * (r + m)), Math.round(255 * (g + m)), Math.round(255 * (b + m)));
    const white = luminance(255, 255, 255);
    return (Math.max(lum, white) + 0.05) / (Math.min(lum, white) + 0.05);
  };
  let light = 40;
  while (light > 0 && contrast(hue, 75, light) < 5) light -= 5;
  return `hsl(${hue}, 75%, ${light}%)`;
}

const color = defineWrite(api, {
  spec: {
    path: "account color",
    summary: "The colour of a class's top bar (Theme): default-blue, dark-green, purple, grey, brown, green, classic-blue, mauve, or custom with --hue (the colour picker's Pick Custom Color)",
    positionals: [CLASS_TARGET, { name: "colour", desc: `One of ${COLORS.map((one) => one.word).join(", ")}, or custom (with --hue)`, required: true }],
    flags: [{ name: "hue", type: "int", value: "<0-360>", desc: "With custom: the hue of the slider; the page darkens it until white text reads on it" }],
    notes: ["Three requests: the account page (the colour now; the same colour is not sent again, as on the page), the change, the account page again", "Default Blue is saved as an empty colour, as the page saves it"],
    examples: [`${BIN} account color <id> dark-green`, `${BIN} account color <id> default-blue`, `${BIN} account color <id> custom --hue 200 --dry-run`],
  },
  plan: async (parsed) => {
    const nid = classId(positional(parsed, 0));
    const word = positional(parsed, 1).toLowerCase();
    const hue = flagInt(parsed, "hue");
    let key: string;
    if (word === "custom") {
      if (hue === undefined || hue < 0 || hue > 360) usage("custom takes --hue <0-360>, the hue of the colour", [`Run \`${BIN} account color ${nid} custom --hue 200\``]);
      key = `custom:${customColor(hue)}`;
    } else {
      const known = COLORS.find((one) => one.word === word || one.name.toLowerCase() === word || (one.key !== "" && one.key === word));
      if (!known) usage(`'${word}' is not a colour of the picker`, [`Use one of: ${COLORS.map((one) => one.word).join(", ")}, custom --hue <0-360>`]);
      if (hue !== undefined) usage("--hue goes with custom only");
      key = known.key;
    }
    const base = { target: `the top bar colour of class ${nid}`, effect: `colour the top bar of class ${nid} ${colorName(key)}`, operation: "account-topbar-color", input: { body: { network_id: nid, color: key } }, done: `coloured the top bar of class ${nid} ${colorName(key)}` };
    if (isDryRun(parsed)) return base;
    let first: User | undefined = await readUser();
    const network = networkOf(first, nid);
    const stateOf = (user: User): State => ({ theme: colorName(colorKey(user, nid)) });
    const was = colorName(colorKey(first, nid));
    return {
      ...base,
      target: `the top bar colour of ${classLabel(network)} (class ${nid})`,
      read: async () => {
        if (first) {
          const user = first;
          first = undefined;
          return stateOf(user);
        }
        return stateOf(await readUser());
      },
      sets: { theme: colorName(key) },
      noop: (before) => (before.theme === colorName(key) ? `the top bar of class ${nid} is already ${colorName(key)}` : undefined),
      check: SETTINGS,
      help: [`Run \`${BIN} account color ${nid} ${COLORS.find((one) => one.name === was)?.word ?? "default-blue"}\` to put back ${was}`],
    };
  },
});

const ONOFF = ["on", "off"] as const;
const NOTIFICATION_FLAGS: FlagSpec[] = [
  { name: "new", type: "string", value: "<realtime|digest|smart|none>", choices: Object.keys(NEW_VALUES), desc: "For new Questions or Notes: Real Time, Daily Digest, Smart Digest or No Emails" },
  { name: "hours", type: "int", value: "<1-6>", desc: "Smart Digest: at most one email every this many hours" },
  { name: "posts", type: "string", value: "<all|instructor>", choices: ["all", "instructor"], desc: "Real Time: All posts, or Instructor posts only" },
  { name: "followed", type: "string", value: "<realtime|none>", choices: Object.keys(UPDATE_VALUES), desc: "For updates to Questions or Notes you follow: Real Time or No Emails" },
  { name: "auto-follow", type: "string", value: "<on|off>", choices: ONOFF, desc: "Automatically follow every question and note" },
  { name: "push-new", type: "string", value: "<on|off>", choices: ONOFF, desc: "The installed app's push for New Posts of this class (sent with the emails, as the app does)" },
  { name: "push-followed", type: "string", value: "<on|off>", choices: ONOFF, desc: "The installed app's push for Followed posts of this class" },
];

/** The Edit Notifications form as the page fills it: the summary line, the two selects (shown for every option, usable for the chosen one) and the checkbox. */
function notificationsState(user: User, nid: string, withPush: boolean): State {
  const prefs = emailPrefs(user, nid);
  const state: State = {
    email_notifications: emailSummary(prefs),
    real_time_posts: prefs.instructorOnly ? "Instructor posts" : "All posts",
    smart_digest_every: plural(prefs.throttle, "hour", "hours"),
    auto_follow: prefs.autoFollow ? "yes" : "no",
  };
  if (withPush) {
    const pushes = pushPrefs(user, nid);
    state.push = [pushes.new && "New Posts", pushes.updates && "Followed"].filter(Boolean).join(" • ") || "Disabled";
  }
  return state;
}

const notifications = defineWrite(api, {
  spec: {
    path: "account notifications",
    summary: "Change the email notifications of one class (Account Settings, Class & Email Settings, Edit Notifications, Save): new posts (Real Time, Daily Digest, Smart Digest, No Emails), followed posts, follow everything",
    positionals: [CLASS_TARGET],
    flags: NOTIFICATION_FLAGS,
    notes: [
      "Two requests: the account page (the form starts from the saved settings, as the page's does), then the save, whose answer is the account",
      "What is not given keeps its saved value; the same settings again are not sent (no-op)",
    ],
    examples: [`${BIN} account notifications <id> --new digest`, `${BIN} account notifications <id> --new smart --hours 2`, `${BIN} account notifications <id> --followed none --auto-follow on --dry-run`],
  },
  plan: async (parsed) => {
    const nid = classId(positional(parsed, 0));
    const asked = {
      new: flagString(parsed, "new"),
      hours: flagInt(parsed, "hours"),
      posts: flagString(parsed, "posts"),
      followed: flagString(parsed, "followed"),
      autoFollow: flagString(parsed, "auto-follow"),
      pushNew: flagString(parsed, "push-new"),
      pushFollowed: flagString(parsed, "push-followed"),
    };
    if (Object.values(asked).every((value) => value === undefined)) usage("say what to change: --new, --hours, --posts, --followed, --auto-follow, --push-new or --push-followed", [`Run \`${SETTINGS}\` to see the settings now`]);
    if (asked.hours !== undefined && (asked.hours < 1 || asked.hours > 6)) usage(`--hours is 1 to 6 (Smart Digest), not ${asked.hours}`);
    const withPush = asked.pushNew !== undefined || asked.pushFollowed !== undefined;
    /** The form as the page saves it: every field, the saved value where nothing was asked (a placeholder in a dry run, which reads nothing). */
    const body = (prefs: EmailPrefs | undefined, pushes: { new: boolean; updates: boolean } | undefined): Dict => {
      const saved = "<the saved value, read when sent>";
      const one: Dict = {
        auto_follow: asked.autoFollow !== undefined ? (asked.autoFollow === "on" ? "follow" : false) : prefs ? (prefs.autoFollow ? "follow" : false) : saved,
        new: (asked.new !== undefined ? NEW_VALUES[asked.new] : prefs?.new) ?? saved,
        throttle: asked.hours ?? prefs?.throttle ?? saved,
        updates: (asked.followed !== undefined ? UPDATE_VALUES[asked.followed] : prefs?.updates) ?? saved,
      };
      if (asked.posts !== undefined ? asked.posts === "instructor" : prefs?.instructorOnly) one.new_inst = true;
      else if (asked.posts === undefined && !prefs) one.new_inst = "<true when Instructor posts is saved, else not sent>";
      const out: Dict = { email_prefs: { [nid]: one } };
      if (withPush) out.push_prefs = { [nid]: { new: asked.pushNew !== undefined ? asked.pushNew === "on" : (pushes?.new ?? saved), updates: asked.pushFollowed !== undefined ? asked.pushFollowed === "on" : (pushes?.updates ?? saved) } };
      return out;
    };
    const words = [
      asked.new && `new posts: ${emailWord(NEW_VALUES[asked.new] ?? "")}`,
      asked.hours !== undefined && `Smart Digest every ${plural(asked.hours, "hour", "hours")}`,
      asked.posts && `Real Time for ${asked.posts === "instructor" ? "Instructor posts" : "All posts"}`,
      asked.followed && `followed posts: ${emailWord(UPDATE_VALUES[asked.followed] ?? "")}`,
      asked.autoFollow && `follow every question and note: ${asked.autoFollow}`,
      asked.pushNew && `push for New Posts: ${asked.pushNew}`,
      asked.pushFollowed && `push for Followed: ${asked.pushFollowed}`,
    ].filter(Boolean);
    const base = { target: `the notifications of class ${nid}`, effect: `save the notifications of class ${nid}: ${words.join(", ")}`, operation: "account-update", done: `saved the notifications of class ${nid}` };
    if (isDryRun(parsed)) return { ...base, input: { body: body(undefined, undefined) } };
    const user = await readUser();
    const network = networkOf(user, nid);
    const saved = emailPrefs(user, nid);
    const savedPush = pushPrefs(user, nid);
    const sent = body(saved, savedPush);
    const before = notificationsState(user, nid, withPush);
    // The same command with the saved value of each field asked: the fields not asked are sent as saved anyway.
    const wordOf = (values: Record<string, string>, value: string): string | undefined => Object.entries(values).find(([, one]) => one === value)?.[0];
    const undo = [
      asked.new !== undefined && wordOf(NEW_VALUES, saved.new) && `--new ${wordOf(NEW_VALUES, saved.new)}`,
      asked.hours !== undefined && `--hours ${saved.throttle}`,
      asked.posts !== undefined && `--posts ${saved.instructorOnly ? "instructor" : "all"}`,
      asked.followed !== undefined && wordOf(UPDATE_VALUES, saved.updates) && `--followed ${wordOf(UPDATE_VALUES, saved.updates)}`,
      asked.autoFollow !== undefined && `--auto-follow ${onOff(saved.autoFollow)}`,
      asked.pushNew !== undefined && `--push-new ${onOff(savedPush.new)}`,
      asked.pushFollowed !== undefined && `--push-followed ${onOff(savedPush.updates)}`,
    ].filter(Boolean);
    // What the page would show once the save is in: the same as now means there is nothing to send.
    const wanted = notificationsState({ config: { email_prefs: sent.email_prefs, push_prefs: sent.push_prefs ?? {} } }, nid, withPush);
    let first = true;
    return {
      ...base,
      target: `the notifications of ${classLabel(network)} (class ${nid})`,
      input: { body: sent },
      read: async () => {
        if (first) {
          first = false;
          return before;
        }
        return notificationsState(await readUser(), nid, withPush);
      },
      after: (answer) => (dict(answer).config ? notificationsState(dict(answer), nid, withPush) : undefined),
      sets: wanted,
      noop: (state) => (JSON.stringify(state) === JSON.stringify(wanted) ? `the notifications of class ${nid} are already so (${state.email_notifications})` : undefined),
      check: SETTINGS,
      help: [`Run \`${BIN} account notifications ${nid} ${undo.join(" ")}\` to put back what was saved`, `Run \`${SETTINGS}\` to see every class's notifications`],
    };
  },
});

// ---------------------------------------------------------------------------------------------
// The class menu: its order (Manage class dropdown) and Make inactive

const menuOrder = (user: User): string => menuClasses(user, false).map((network) => str(network.course_number)).join(", ");

const moveClass = defineWrite(api, {
  spec: {
    path: "account move-class",
    needs: ["to"],
    summary: "Move a class to another place in the class menu (Manage class dropdown: drag a class by its handle); the order is saved for the account",
    positionals: [CLASS_TARGET],
    flags: [{ name: "to", type: "int", value: "<position>", desc: "The class's new place in the menu: 1 is the top" }],
    notes: [
      "Three requests: the account page (the menu's order now), the change, the account page again",
      "The page saves the place of every class its manage view lists (the active and temp inactive ones), so the saved order names those classes only; a class moved to its own place is not sent (no-op)",
    ],
    examples: [`${BIN} account move-class <id> --to 2`, `${BIN} account move-class <id> --to 1 --dry-run`],
  },
  plan: async (parsed) => {
    const nid = classId(positional(parsed, 0));
    const to = flagInt(parsed, "to");
    if (to === undefined || to < 1) usage("--to <position> says where the class goes: 1 is the top of the menu", [`Run \`${CLASSES}\` to see the menu's order`]);
    const base = { target: "the class menu of the signed-in account", effect: `move class ${nid} to place ${to} of the class menu`, operation: "account-set", done: `moved class ${nid} to place ${to} of the class menu` };
    if (isDryRun(parsed)) return { ...base, input: { body: { stat: "class_list", val: "<the place of every class the manage view lists, after the move; computed from the menu when sent>" } } };
    const user = await readUser();
    const network = networkOf(user, nid);
    const ids = menuClasses(user, false).map((one) => str(one.id));
    const from = ids.indexOf(nid);
    if (from === -1) fail("VALIDATION_ERROR", `class ${nid} is inactive: the manage view of the class menu lists the active classes only, so it has no place to move to`, [`Run \`${CLASSES}\` to see the classes the menu orders`]);
    if (to > ids.length) usage(`the class menu has ${plural(ids.length, "place", "places")}: --to is 1 to ${ids.length}`);
    const stateOf = (now: User): State => ({ place: `${menuClasses(now, false).findIndex((one) => str(one.id) === nid) + 1} of ${menuClasses(now, false).length}`, menu_order: menuOrder(now) });
    let first = true;
    return {
      ...base,
      target: `the class menu of the signed-in account (${str(network.course_number)}, class ${nid})`,
      input: { body: { stat: "class_list", val: movedPositions(ids, from, to - 1) } },
      read: async () => {
        if (first) {
          first = false;
          return stateOf(user);
        }
        return stateOf(await readUser());
      },
      sets: { place: `${to} of ${ids.length}` },
      noop: () => (from === to - 1 ? `class ${nid} is already at place ${to} of the class menu` : undefined),
      check: CLASSES,
      help: [`Run \`${BIN} account move-class ${nid} --to ${from + 1}\` to put it back at place ${from + 1}`],
    };
  },
});

const makeInactive = defineWrite(api, {
  spec: {
    path: "account make-inactive",
    summary: "Make a class inactive (the class menu's Manage class dropdown, Make inactive; an instructor's classes only): students and instructors can no longer post in it",
    positionals: [CLASS_TARGET],
    notes: [
      "Three requests: the account page (the class and the account's role in it), the change, the account page again",
      "The page asks first: \"Are you sure you want to inactivate <course number>?\". An instructor makes the class active again in its Manage Class settings",
    ],
    examples: [`${BIN} account make-inactive <class> --dry-run`, `${BIN} account make-inactive <class>`],
  },
  plan: async (parsed) => {
    const nid = classId(positional(parsed, 0));
    const base = {
      target: `class ${nid}`,
      effect: `make class ${nid} inactive (no one can post in it until an instructor makes it active again)`,
      operation: "account-make-inactive",
      input: { body: { status: "inactive", id: nid, config: { inactive_private: false, inactive_block: false } } },
      done: `made class ${nid} inactive`,
    };
    if (isDryRun(parsed)) return base;
    const user = await readUser();
    const network = networkOf(user, nid);
    if (!isInstructor(user, nid)) fail("FORBIDDEN", `only an instructor of ${str(network.course_number)} can make it inactive: the manage view offers Make inactive on an instructor's classes only`, [`Run \`${CLASSES}\` to see the account's role in each class`]);
    const stateOf = (now: User): State => ({ status: statusWord(networkOf(now, nid)) });
    let first = true;
    return {
      ...base,
      target: `${classLabel(network)} (class ${nid})`,
      read: async () => {
        if (first) {
          first = false;
          return stateOf(user);
        }
        return stateOf(await readUser());
      },
      sets: { status: "inactive" },
      noop: (before) => (before.status !== "active" ? `class ${nid} is already ${before.status}` : undefined),
      check: CLASSES,
    };
  },
});

// ---------------------------------------------------------------------------------------------
// Personal Settings: name and preferred email, other emails, password, profile picture

/** The page's check of an email address (Personal Settings and Add Another Email). */
const validEmail = (text: string): boolean => /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(text.trim());

/** The first line of stdin: a password, never an argument (it would stay in the shell's history). */
async function passwordFromStdin(): Promise<string> {
  const line = (await readStdinText()).split(/\r?\n/)[0] ?? "";
  if (!line) usage("no password came on stdin: pipe it in (`... --password-stdin < file`), it is never an argument");
  return line;
}

const PASSWORD_FLAG: FlagSpec = { name: "password-stdin", type: "boolean", desc: "Read the account's password from the first line of stdin (the page asks for it here)" };
/** Personal Settings as the page shows them; `email_change` is the site's own field of a save's answer: an email waiting for its confirmation link. */
const personalState = (user: User): State => ({
  full_name: str(user.name),
  preferred_email: str(user.email),
  other_emails: otherEmails(user).join(", ") || "none",
  email_waiting_for_confirmation: str(user.email_change) || "none",
});

const name = defineWrite(api, {
  spec: {
    path: "account name",
    summary: "Change the account's full name or preferred email (Account Settings, Personal Settings, Save); a new preferred email asks for the password and gets a confirmation link",
    flags: [{ name: "name", type: "string", value: "<full name>", desc: "The new full name (\"Your real name please!\")" }, { name: "email", type: "string", value: "<email>", desc: "The new preferred email: where notifications go" }, PASSWORD_FLAG],
    notes: [
      "Two requests: the account page (the name and email that stay), then the save, whose answer is the account",
      "An email that is not yet one of the account's gets a confirmation link: \"Any classes associated with that address will be added to this account\"",
    ],
    examples: [`${BIN} account name --name "Ada Lovelace" --dry-run`, `${BIN} account name --email ada@example.edu --password-stdin < password.txt`],
  },
  plan: async (parsed) => {
    const newName = flagString(parsed, "name");
    const newEmail = flagString(parsed, "email");
    if (newName === undefined && newEmail === undefined) usage("say what to change: --name <full name> or --email <email>", [`Run \`${SETTINGS}\` to see them now`]);
    if (newName !== undefined && !newName.trim()) usage("Please enter your full name.");
    if (newEmail !== undefined && !validEmail(newEmail)) usage("Please enter valid email address as your preferred email.");
    const parts = [newName !== undefined && `full name "${newName}"`, newEmail !== undefined && `preferred email ${newEmail}`].filter(Boolean).join(" and ");
    const base = { target: "the personal settings of the signed-in account", effect: `save ${parts}`, operation: "account-update", done: `saved ${parts}` };
    if (isDryRun(parsed)) {
      const now = "<as saved, read when sent>";
      return { ...base, input: { body: { addEmail: "", email: newEmail ?? now, name: newName ?? now, old_pass: newEmail !== undefined ? "<the password, from stdin, when the email changes>" : "" } } };
    }
    const user = await readUser();
    const email = newEmail ?? str(user.email);
    const changes = email.trim() !== str(user.email).trim();
    if (changes && !flagBool(parsed, "password-stdin")) usage("a new preferred email asks for the account's password, as the page does: pass it on stdin with --password-stdin");
    const oldPass = changes ? await passwordFromStdin() : "";
    let first = true;
    return {
      ...base,
      input: { body: { addEmail: "", email, name: newName ?? str(user.name), old_pass: oldPass } },
      read: async () => {
        if (first) {
          first = false;
          return personalState(user);
        }
        return personalState(await readUser());
      },
      after: (answer) => (dict(answer).id ? personalState(dict(answer)) : undefined),
      sets: { full_name: (newName ?? str(user.name)).trim() },
      noop: (before) => (before.full_name === (newName ?? str(user.name)) && !changes ? "the name and preferred email are already so" : undefined),
      check: SETTINGS,
      help: changes && !strings(user.emails).includes(email) ? [`The site sends a confirmation link to ${email}; the classes of that address join this account once it is confirmed`] : [],
    };
  },
});

const addEmail = defineWrite(api, {
  spec: {
    path: "account add-email",
    summary: "Add another email to the account, which merges the accounts of that email into this one (Account Settings, Add Another Email); the site sends a confirmation link to it",
    positionals: [{ name: "email", desc: "The email to add", required: true }],
    flags: [PASSWORD_FLAG],
    notes: ["Two requests: the account page (its emails, and whether it signs in with a school login, which asks no password), then the request", "The email joins the account only once its confirmation link is opened"],
    examples: [`${BIN} account add-email ada@example.org --dry-run`, `${BIN} account add-email ada@example.org --password-stdin < password.txt`],
  },
  noDiff: `Piazza's account page lists an email only once its link is opened: \`${BIN} account settings\` shows it then`,
  plan: async (parsed) => {
    const email = positional(parsed, 0);
    if (!validEmail(email)) usage("You must enter a valid email.");
    const base = { target: "the emails of the signed-in account", effect: `add ${email} to this account (merge its account into this one)`, operation: "account-update", done: `asked to add ${email}: the site sends a confirmation link to it` };
    if (isDryRun(parsed)) return { ...base, input: { body: { addEmail: email, old_pass: "<the password, from stdin; not sent for an account that signs in with a school login>" } } };
    const user = await readUser();
    if (strings(user.emails).includes(email)) fail("VALIDATION_ERROR", `${email} is already an email of this account`, [`Run \`${SETTINGS}\` to see its emails`]);
    const sso = Boolean(user.sso);
    if (!sso && !flagBool(parsed, "password-stdin")) usage("adding an email asks for the account's password, as the page does: pass it on stdin with --password-stdin");
    return {
      ...base,
      input: { body: sso ? { addEmail: email } : { addEmail: email, old_pass: await passwordFromStdin() } },
      sets: { email_waiting_for_confirmation: email },
      after: (answer) => (dict(answer).id ? { email_waiting_for_confirmation: str(dict(answer).email_change) || "none" } : undefined),
      check: SETTINGS,
      help: [`Open the link the site sends to ${email}; then \`${SETTINGS}\` lists it under other emails`],
    };
  },
});

const removeEmail = defineWrite(api, {
  spec: {
    path: "account remove-email",
    summary: "Unlink another email from the account (Account Settings, Other Emails, Unlink: \"You will no longer be able to sign in with this email.\")",
    positionals: [{ name: "email", desc: "One of the account's other emails (not the preferred one)", required: true }],
    notes: ["Two requests: the account page (its emails), then the request, whose answer is the account"],
    examples: [`${BIN} account remove-email ada@example.org --dry-run`, `${BIN} account remove-email ada@example.org`],
  },
  plan: async (parsed) => {
    const email = positional(parsed, 0);
    const base = { target: "the emails of the signed-in account", effect: `unlink ${email} from this account (it can no longer sign in with it)`, operation: "account-remove-email", input: { body: { email } }, done: `unlinked ${email}` };
    if (isDryRun(parsed)) return base;
    const user = await readUser();
    if (email === str(user.email)) fail("VALIDATION_ERROR", `${email} is the preferred email: the page unlinks the other emails only`, [`Run \`${BIN} account name --email <another email> --password-stdin\` to make another one preferred first`]);
    if (!otherEmails(user).includes(email)) fail("NOT_FOUND", `${email} is not one of this account's other emails`, [`Run \`${SETTINGS}\` to see its emails`]);
    let first = true;
    return {
      ...base,
      read: async () => {
        if (first) {
          first = false;
          return personalState(user);
        }
        return personalState(await readUser());
      },
      after: (answer) => (dict(answer).id ? personalState(dict(answer)) : undefined),
      noop: () => undefined,
      check: SETTINGS,
      help: [`Run \`${BIN} account add-email ${email} --password-stdin\` to add it again (it needs its confirmation link again)`],
    };
  },
});

const password = defineWrite(api, {
  spec: {
    path: "account password",
    summary: "Change the account's password (Account Settings, Change Password, Save Password)",
    notes: [
      "The passwords come on stdin, never as arguments (they would stay in the shell's history): the old one on the first line, the new one on the second; a third line, if given, must repeat the new one",
      "One request; nothing shows a password afterwards, so the result is what the site accepted",
    ],
    examples: [`${BIN} account password --dry-run`, `${BIN} account password < passwords.txt`],
  },
  noDiff: "Piazza never shows a password, so there is nothing to compare",
  plan: async (parsed) => {
    const base = { target: "the password of the signed-in account", effect: "change the password (Save Password)", operation: "account-update", done: "changed the password" };
    if (isDryRun(parsed)) return { ...base, input: { body: { old_pass: "<the old password: line 1 of stdin>", pass: "<the new password: line 2 of stdin>" } } };
    const lines = (await readStdinText()).split(/\r?\n/);
    const missing = [!lines[0] && "Old Password", !lines[1] && "New Password"].filter(Boolean);
    if (missing.length) usage(`Please fill in ${missing.join(", ")}: the old password on line 1 of stdin, the new one on line 2`);
    if (lines[2] && lines[2] !== lines[1]) usage("New Passwords must match.");
    return { ...base, input: { body: { old_pass: lines[0] as string, pass: lines[1] as string } }, sets: { password: "changed" }, help: ["Your password was successfully changed: sign in with the new one from now on"] };
  },
});

const PHOTO_TYPES: Record<string, string> = { ".jpg": "image/jpeg", ".jpeg": "image/jpeg", ".png": "image/png", ".gif": "image/gif", ".webp": "image/webp", ".bmp": "image/bmp" };
const photoState = (user: User): State => ({ profile_picture: str(user.photo_url) || "none" });

const photo = defineWrite(api, {
  spec: {
    path: "account photo",
    summary: "Upload a profile picture (Account Settings, Profile Picture, Upload): an image file of at most 5 MB",
    positionals: [{ name: "file", desc: "The image file (jpg, png, gif, webp, bmp)", required: true }],
    notes: ["One request: the upload, whose answer is the account with its new picture"],
    examples: [`${BIN} account photo ./avatar.png --dry-run`, `${BIN} account photo ./avatar.jpg`],
  },
  plan: async (parsed) => {
    const path = resolve(positional(parsed, 0));
    let size: number;
    try {
      size = statSync(path).size;
    } catch {
      return fail("VALIDATION_ERROR", `no file at ${path}`);
    }
    const type = PHOTO_TYPES[extname(path).toLowerCase()];
    if (!type) usage(`${basename(path)} is not an image the page takes (jpg, png, gif, webp, bmp)`);
    if (size > 5 * 1024 * 1024) usage(`${basename(path)} is ${formatBytes(size)}: the page takes a picture of at most 5 MB`);
    const uid = str(readSession(site)?.user?.id) || (isDryRun(parsed) ? "<the account's user id, read when sent>" : str((await readUser()).id));
    const file = basename(path);
    return {
      target: "the profile picture of the signed-in account",
      effect: `upload ${file} (${formatBytes(size)}) as the profile picture`,
      operation: "account-upload-photo",
      input: { query: { uid, ret_user_info: "true" }, body: { name: file, uid }, files: { photo: { name: file, data: readFileSync(path), type } } },
      done: `uploaded ${file} as the profile picture`,
      after: (answer) => (dict(answer).id ? photoState(dict(answer)) : undefined),
      read: async () => photoState(await readUser()),
      check: SETTINGS,
      help: [`Run \`${BIN} account remove-photo\` to remove it`],
    };
  },
});

const removePhoto = defineWrite(api, {
  spec: {
    path: "account remove-photo",
    summary: "Remove the profile picture (Account Settings, Profile Picture, Remove; the page offers it only when there is one)",
    notes: ["Two requests: the account page (is there a picture), then the removal; one more to show the result when the answer does not carry the account"],
    examples: [`${BIN} account remove-photo --dry-run`, `${BIN} account remove-photo`],
  },
  plan: async (parsed) => {
    const base = { target: "the profile picture of the signed-in account", effect: "remove the profile picture", operation: "account-remove-photo", input: { body: { nid: savedClass() ?? "" } }, done: "removed the profile picture" };
    if (isDryRun(parsed)) return base;
    const user = await readUser();
    let first = true;
    return {
      ...base,
      read: async () => {
        if (first) {
          first = false;
          return photoState(user);
        }
        return photoState(await readUser());
      },
      after: (answer) => (dict(answer).id ? photoState(dict(answer)) : undefined),
      noop: (before) => (before.profile_picture === "none" ? "the account has no profile picture" : undefined),
      check: SETTINGS,
      help: [`Run \`${BIN} account photo <file>\` to upload one`],
    };
  },
});

// ---------------------------------------------------------------------------------------------
// Classes: drop one, find and join one

const drop = defineWrite(api, {
  spec: {
    path: "account drop",
    summary: "Drop a class (Account Settings, Drop Class: \"You will no longer be able to view or post to this class.\")",
    positionals: [CLASS_TARGET],
    notes: ["Three requests: the account page (the class), the request, the account page again", "Joining it again goes through `pz-axi account join` (its access code, when it has one)"],
    examples: [`${BIN} account drop <class> --dry-run`, `${BIN} account drop <class>`],
  },
  plan: async (parsed) => {
    const nid = classId(positional(parsed, 0));
    const base = { target: `class ${nid}`, effect: `drop class ${nid}: the account can no longer view or post to it`, operation: "account-drop", input: { body: { nid } }, done: `dropped class ${nid}` };
    if (isDryRun(parsed)) return base;
    const user = await readUser();
    const network = networkOf(user, nid);
    const stateOf = (now: User): State => ({ in_this_account: networksOf(now).some((one) => str(one.id) === nid) ? "yes" : "no" });
    let first = true;
    return {
      ...base,
      target: `${classLabel(network)} (class ${nid})`,
      read: async () => {
        if (first) {
          first = false;
          return stateOf(user);
        }
        return stateOf(await readUser());
      },
      noop: () => undefined,
      check: CLASSES,
      help: [`Run \`${BIN} account find-classes "${str(network.course_number)}"\` to find it again on its school's join page`],
    };
  },
});

/** The school whose join page a command reads: --school, else the school of the saved class, else of the first active class. */
async function schoolOf(parsed: Parsed, user?: User): Promise<{ school: string; user: User }> {
  const given = flagString(parsed, "school");
  const account = user ?? (await readUser());
  if (given) return { school: given, user: account };
  const saved = savedClass();
  const network = networksOf(account).find((one) => str(one.id) === saved) ?? networksOf(account).find(isActive) ?? networksOf(account)[0];
  const school = str(network?.school_ext);
  if (!school) fail("VALIDATION_ERROR", "the account's classes name no school, so there is no join page to read", ["Pass --school <the school's part of https://piazza.com/signup/<school>>"]);
  return { school, user: account };
}

/** The school's join page (Join Another Class, https://piazza.com/signup/<school>): its classes, email domains and terms. */
interface JoinPage {
  school: string;
  /** Every course of the school's catalog; those on Piazza carry their classes by term. */
  catalog: Dict[];
  schoolEmails: string[];
  /** The page's selected term (its current term) and the terms its term select offers. */
  term: string;
  terms: string[];
}

/** One request: the data the page ships (its classes and email domains), and from the same HTML its term and term choices. */
async function joinPage(school: string): Promise<JoinPage> {
  const { data, response } = await api.client().exchange("account-signup-page", { path: { school } });
  const page = dict(data);
  const html = response.text;
  const select = /<select id="term_select"[^>]*>([\s\S]*?)<\/select>/.exec(html)?.[1] ?? "";
  const options = [...select.matchAll(/<option([^>]*)>([\s\S]*?)<\/option>/g)].filter((option) => !/select_term_option/.test(option[1] ?? ""));
  const terms = options.map((option) => (option[2] ?? "").trim()).filter(Boolean);
  const selected = options.find((option) => /\bselected\b/.test(option[1] ?? ""));
  const term = /selectedTerm = "([^"]*)"/.exec(html)?.[1] ?? (selected?.[2] ?? "").trim();
  return { school, catalog: dicts(dict(page.classes).result), schoolEmails: strings(page.school_emails), term, terms };
}

/** A class of the join page in one term: the course of the catalog and its entry for that term. */
interface Offer {
  course: Dict;
  entry: Dict;
  term: string;
}

/** The page's test that a class of a term has instructors: a `prof` other than "None". */
const hasInstructors = (entry: Dict): boolean => str(entry.prof).length > 0 && str(entry.prof) !== "None";
/** The page's `doesClassNeedCode`: the class joins with a code and has students. */
const needsCode = (entry: Dict): boolean => /code/.test(str(entry.auto_join)) && num(entry.cnt, 0) > 0;
/** The page's `doesClassSupportInstructorJoin`: "no-profs" classes take students only. */
const takesInstructors = (entry: Dict): boolean => !/no-profs/.test(str(entry.auto_join));
const quote = (text: string): string => text.replace(/[.*+?^${}()|[\]\\-]/g, "\\$&");

/**
 * The page's class search (`filterClassSearch`) for one term: the text is split into words (a number
 * stuck to letters is split off: "cs101" is "cs 101"), each word must be in a word of
 * "<course number>: <name>", the class must have instructors that term, and the classes the account
 * already has that term are left out. The order is the page's: most enrolled first, then by the
 * name as the page shows it (the matched words in bold).
 */
function searchClasses(page: JoinPage, term: string, text: string, have: Set<string>): Offer[] {
  const spaced = text.replace(/([^0-9 ]+)([0-9])/, "$1 $2");
  const words = text ? spaced.split(/\s/).map((word) => new RegExp(quote(word), "i")) : [];
  const bold = text ? new RegExp(`(${spaced.split(/\s/).map(quote).join("|")})`, "ig") : undefined;
  const shown = (offer: Offer): string => {
    const name = `${str(offer.course.cn)}: ${str(offer.course.n)}`;
    return bold ? name.replace(bold, "<strong>$&</strong>") : name;
  };
  const found = page.catalog
    .filter((course) => !have.has(`${str(course.cn)}_${term}`))
    .filter((course) => {
      const tokens = `${str(course.cn)}: ${str(course.n)}`.split(/\s/);
      return words.every((word) => tokens.some((token) => word.test(token)));
    })
    .map((course) => ({ course, entry: dict(dict(course.terms)[term]), term }))
    .filter((offer) => Object.keys(offer.entry).length > 0 && hasInstructors(offer.entry));
  return found.sort((a, b) => {
    const [x, y] = [num(a.entry.cnt, 0), num(b.entry.cnt, 0)];
    if (x && y) return y - x;
    if (y) return 1;
    if (x) return -1;
    const [p, q] = [shown(a), shown(b)];
    return p > q ? 1 : p < q ? -1 : 0;
  });
}

const offerRow = (offer: Offer) => ({
  id: str(offer.entry.id),
  course: `${str(offer.course.cn)}: ${str(offer.course.n)}`,
  enrolled: num(offer.entry.cnt, 0) > 0 ? `${num(offer.entry.cnt, 0)} Enrolled` : "",
  instructors: str(offer.entry.prof),
  access_code: needsCode(offer.entry) ? "asked" : "not asked",
  roles: takesInstructors(offer.entry) ? "student, ta, professor" : "student",
});

/** The account's classes of a term at the school, as the page lists them above the search ("Already joined as ..."). */
function joinedThere(user: User, page: JoinPage, term: string): Dict[] {
  return networksOf(user).filter((network) => str(network.term) === term && str(network.school_ext) === page.school);
}
const joinedWord = (user: User, nid: string): string => {
  const level = num(dict(user.can_admin)[nid], 0);
  return level > 5 ? "Professor" : level > 0 ? "Teaching Assistant" : "Student";
};

function pickTerm(page: JoinPage, given: string | undefined): string {
  if (given === undefined) return page.term;
  const term = page.terms.find((one) => one.toLowerCase() === given.trim().toLowerCase());
  if (!term) usage(`the join page has no term '${given}'`, [`Use one of: ${page.terms.join(", ")}`]);
  return term;
}

const SCHOOL_FLAG: FlagSpec = { name: "school", type: "string", value: "<school>", desc: "The school of the join page (https://piazza.com/signup/<school>); default: the school of the saved class" };

const findClasses: Command = {
  spec: {
    path: "account find-classes",
    screen: "list",
    summary: "Search the school's join page (Join Another Class) for a class to join, in one term: the classes with instructors, most enrolled first, with whether they ask an access code; the account's own classes of that term are listed apart, as the page does",
    positionals: [{ name: "text", desc: "Words of the course number or name, as typed in the page's search (\"cs 101\"); none lists every class of the term", required: false }],
    flags: [{ name: "term", type: "string", value: "<term>", desc: "Another term of the page's term select (default: the page's own term)" }, SCHOOL_FLAG],
    notes: [
      "Two requests, one after the other: the account page (its school and classes), the school's join page",
      "The search is the page's: every word of the text is found in a word of \"<number>: <name>\", without regard to case, as the browser compares letters: `bil` does not find `BİL` (İ is another letter than I), so type the class's own letters",
    ],
    examples: [`${BIN} account find-classes "math 101"`, `${BIN} account find-classes "math" --term "Fall 2026"`],
  },
  run: async (parsed) => {
    const { school, user } = await schoolOf(parsed);
    const page = await joinPage(school);
    const term = pickTerm(page, flagString(parsed, "term"));
    const text = positional(parsed, 0);
    const joined = joinedThere(user, page, term);
    const found = searchClasses(page, term, text, new Set(joined.map((network) => `${str(network.course_number)}_${term}`)));
    const scope = `${text ? `matching "${text}" ` : ""}in ${term} at school ${school}`;
    const words = `${text ? ` ${JSON.stringify(text)}` : ""}${flagString(parsed, "school") ? ` --school ${school}` : ""}`;
    const out = listView({
      name: "classes",
      noun: "class",
      view: view(`the join page of school ${school}, ${term}`, "most enrolled first, as the page's search orders them"),
      page: joinUrl(school),
      tabs: `terms ${marked(page.terms, term)}: \`${BIN} account find-classes${words} --term "<term>"\``,
      open: `nothing: a class opens once the account has joined it (\`${BIN} account join <id>\`, with --code <access code> where one is asked)`,
      rows: found.map(offerRow),
      total: found.length,
      offset: 0,
    });
    return {
      ...out,
      ...(found.length ? { count: count(found.length, found.length, "class", "classes") } : { classes: empty("class", scope, "classes") }),
      already_joined: joined.length ? joined.map((network) => ({ class: str(network.id), course: `${str(network.course_number)}: ${str(network.name)}`, as: joinedWord(user, str(network.id)) })) : "none",
    };
  },
};

const ROLES: Record<string, "nids" | "nids_ta" | "nids_prof"> = { student: "nids", ta: "nids_ta", professor: "nids_prof" };

/** The page's email for the join (`findUsersSchoolEmail`): the preferred one when the school names no domain or the class takes any email, else the first of the account's emails at the school's domain. */
function joinEmail(user: User, page: JoinPage, entry: Dict): string | undefined {
  if (!page.schoolEmails.length || /free-email|code/.test(str(entry.auto_join))) return str(user.email);
  return strings(user.emails).find((email) => {
    const parts = email.split("@");
    return parts.length === 2 && page.schoolEmails.some((domain) => (parts[1] ?? "").includes(domain));
  });
}

const join = defineWrite(api, {
  spec: {
    path: "account join",
    summary: "Join a class found on the school's join page (Join Another Class), as a student, a TA or a professor; a class with students that joins by code asks for its access code",
    positionals: [{ name: "class", desc: "The class's id as `account find-classes` lists it", required: true }],
    flags: [
      { name: "role", type: "string", value: "<student|ta|professor>", choices: Object.keys(ROLES), desc: "The role in the class; default student" },
      { name: "code", type: "string", value: "<access code>", desc: "The class's access code, when it asks for one (the site checks it first)" },
      { name: "email", type: "string", value: "<email>", desc: "The email to join with; default: the one the page picks (the account's email at the school's domain)" },
      SCHOOL_FLAG,
    ],
    notes: ["Four requests, five with --code, one after the other: the account page, the school's join page, the access code check, the join, the account page again"],
    examples: [`${BIN} account join <class> --dry-run`, `${BIN} account join <class> --code <access code>`],
  },
  plan: async (parsed) => {
    const nid = classId(positional(parsed, 0));
    const role = flagString(parsed, "role") ?? "student";
    const key = ROLES[role] ?? usage(`the role is student, ta or professor, not '${role}'`);
    const code = flagString(parsed, "code");
    const lists = (email: string, uid: string): Dict => ({ email, nids: key === "nids" ? [nid] : [], nids_ta: key === "nids_ta" ? [nid] : [], nids_prof: key === "nids_prof" ? [nid] : [], codes: code ? { [nid]: code } : {}, uid });
    const as = role === "ta" ? "a TA" : `a ${role}`;
    const base = { target: `class ${nid}`, effect: `join class ${nid} as ${as}`, operation: "account-join", done: `joined class ${nid} as ${as}` };
    if (isDryRun(parsed)) return { ...base, input: { body: lists(flagString(parsed, "email") ?? "<the email the join page picks, read when sent>", "<the account's user id, read when sent>") } };
    const { school, user } = await schoolOf(parsed);
    if (networksOf(user).some((one) => str(one.id) === nid)) fail("VALIDATION_ERROR", `class ${nid} is already one of this account's classes`, [`Run \`${CLASSES} --inactive\` to see them`]);
    const page = await joinPage(school);
    const offer = page.catalog.flatMap((course) => Object.entries(dict(course.terms)).map(([term, entry]) => ({ course, entry: dict(entry), term }))).find((one) => str(one.entry.id) === nid);
    if (!offer) fail("NOT_FOUND", `class ${nid} is not on the join page of school ${school}`, [`Run \`${BIN} account find-classes\` to see the classes one can join`]);
    const label = `${str(offer.course.cn)}: ${str(offer.course.n)}, ${offer.term}`;
    if (needsCode(offer.entry) && !code) usage(`${label} asks for an access code: pass --code <access code>`);
    if (key !== "nids" && !takesInstructors(offer.entry)) fail("FORBIDDEN", `${label} takes students only through the join page`, ["Run the command with --role student, or ask its instructors to add you"]);
    const email = flagString(parsed, "email") ?? joinEmail(user, page, offer.entry);
    if (!email) fail("VALIDATION_ERROR", `the join page asks for an email at the school's domain (${page.schoolEmails.join(", ")}), and the account has none`, ["Pass --email <your school email>"]);
    if (code) {
      const checked = dict(await api.call("account-verify-codes", { body: { codes: { [nid]: code } } }));
      if (strings(checked.invalid_codes).includes(nid)) fail("VALIDATION_ERROR", `the access code is not the one of ${label}`, ["Ask the class's instructors for its access code"]);
    }
    const stateOf = (now: User): State => ({ in_this_account: networksOf(now).some((one) => str(one.id) === nid) ? "yes" : "no" });
    return {
      ...base,
      target: `${label} (class ${nid})`,
      input: { body: lists(email, str(user.id)) },
      sets: { in_this_account: "yes" },
      read: async () => stateOf(await readUser()),
      check: CLASSES,
      help: [`Run \`${BIN} config set class ${nid}\` to work in it`],
    };
  },
});

// ---------------------------------------------------------------------------------------------
// The Piazza Network (careers)

const networkState = (user: User): State => ({
  in_piazza_network: configOf(user).published === true ? "yes" : "no",
  event_digests: dict(dict(configOf(user).email_prefs).careers).no_events === true ? "off" : "on",
});

const careers = defineWrite(api, {
  spec: {
    path: "account network",
    summary: "The Piazza Network (Account Settings, Piazza Network Preferences, Save): join it (accepting its terms: employers in the network can then find the profile), leave it, or turn its Event Digests emails on or off",
    positionals: [{ name: "action", desc: "join, leave, or event-digests", required: true }, { name: "state", desc: "With event-digests: on or off", required: false }],
    flags: [{ name: "event-digests", type: "string", value: "<on|off>", choices: ONOFF, desc: "With join: the Event Digests emails too (default: as saved)" }],
    notes: [
      "The requests are the page's, one after the other: join reads the account, accepts the terms, opts in and saves the event digests as they are (or as --event-digests says); leave opts out and turns the event digests off; event-digests reads the account and saves the switch when it changes. Then the account page shows the result",
      "On the page, the Event Digests switch is checked when the digests are turned off (it shows the saved \"no events\" mark as it is); this command says on for digests that are sent",
      "The page hides this section from an account that is a professor in one of its classes",
    ],
    examples: [`${BIN} account network join --dry-run`, `${BIN} account network event-digests off`, `${BIN} account network leave`],
  },
  plan: async (parsed): Promise<WritePlan> => {
    const action = positional(parsed, 0);
    if (action !== "join" && action !== "leave" && action !== "event-digests") usage(`the action is join, leave or event-digests, not '${action}'`);
    const target = "the Piazza Network settings of the signed-in account";
    const dryRun = isDryRun(parsed);
    let first: User | undefined;
    const read = async (): Promise<State> => {
      if (first) {
        const user = first;
        first = undefined;
        return networkState(user);
      }
      return networkState(await readUser());
    };
    // The page's first request goes out before the kit's own (the plan's): --diff takes its "before" from a read made here.
    if (action === "leave") {
      if (!dryRun && flagBool(parsed, "diff")) first = await readUser();
      if (!dryRun) await api.call("account-opt-out", { body: {} });
      return { target, effect: "leave the Piazza Network: opt out (sent first), then turn its event digests off, as the page does", operation: "account-event-emails", input: { body: { turn_off: true } }, done: "left the Piazza Network and turned its event digests off", sets: { in_piazza_network: "no", event_digests: "off" }, read, check: SETTINGS, help: [`Run \`${BIN} account network join\` to join it again`] };
    }
    const asked = action === "event-digests" ? positional(parsed, 1) : flagString(parsed, "event-digests");
    const wanted = asked === undefined || asked === "" ? undefined : onOffArg(asked, "event digests");
    if (action === "event-digests" && wanted === undefined) usage("event-digests takes on or off");
    if (action === "event-digests") {
      const on = wanted as boolean;
      const plan: WritePlan = { target, effect: `turn the Event Digests emails ${onOff(on)}`, operation: "account-event-emails", input: { body: { turn_off: !on } }, done: `turned the Event Digests emails ${onOff(on)}`, read, check: SETTINGS };
      if (dryRun) return plan;
      first = await readUser();
      return { ...plan, noop: (before) => (before.event_digests === onOff(on) ? `the Event Digests emails are already ${onOff(on)}` : undefined) };
    }
    const saved = dryRun ? undefined : await readUser();
    first = saved;
    const off = wanted !== undefined ? !wanted : dict(dict(configOf(saved ?? {}).email_prefs).careers).no_events === true;
    if (saved && configOf(saved).published === true) fail("VALIDATION_ERROR", "the account is already in the Piazza Network", [`Run \`${SETTINGS}\` to see its settings`]);
    if (!dryRun) {
      await api.call("account-accept-tos", { body: {} });
      await api.call("account-opt-in", { body: {} });
    }
    return {
      target,
      effect: `join the Piazza Network: accept its terms and opt in (sent first; employers in the network can then see the profile), then save the Event Digests emails ${onOff(!off)}`,
      operation: "account-event-emails",
      input: { body: { turn_off: wanted === undefined && dryRun ? "<as saved, read when sent>" : off } },
      done: "joined the Piazza Network (its terms accepted)",
      sets: { in_piazza_network: "yes", event_digests: onOff(!off) },
      read,
      // No no-op: this only makes the kit take "before" from the read made above, before the page's first requests.
      noop: () => undefined,
      check: SETTINGS,
      help: [`Run \`${BIN} account network leave\` to leave it`],
    };
  },
});

// ---------------------------------------------------------------------------------------------
// The user menu: Log Out, Report Bug; the contribution prompt; deleting the account

const logout = defineWrite(api, {
  spec: {
    path: "account logout",
    summary: "Log out of Piazza (the user menu's Log Out): the session ends on the site, for every tool and browser that shares it, and the stored session is deleted",
    notes: ["One request. Signing in again: `pz-axi auth login`, or `pz-axi auth import --browser <browser>` from a signed-in browser"],
    examples: [`${BIN} account logout --dry-run`, `${BIN} account logout`],
  },
  noDiff: "the session it would read with is the one that ends",
  plan: async () => ({
    target: "the session of the signed-in account",
    effect: "log out: the session ends on the site for everything that shares it",
    operation: "account-logout",
    input: { body: {} },
    done: "logged out of Piazza and deleted the stored session",
    sets: { session: "ended" },
    after: () => {
      deleteSession(site);
      return undefined;
    },
    help: [`Run \`${BIN} auth login\` or \`${BIN} auth import --browser <browser>\` to sign in again`],
  }),
});

const bugReport = defineWrite(api, {
  spec: {
    path: "account bug-report",
    summary: "Report a bug to Piazza (the user menu's Report Bug, Report a Bug to Piazza, Submit): it reaches the Piazza team",
    positionals: [{ name: "details", desc: "What went wrong", required: true }],
    flags: [{ name: "email", type: "string", value: "<email>", desc: "Where Piazza answers; default: the account's preferred email" }, { name: "class", type: "string", value: "<id>", desc: "The class it happened in; default: the saved class" }],
    notes: ["One request, two without --email (the account page gives the preferred email)"],
    examples: [`${BIN} account bug-report "deneme: the page does not load" --dry-run`, `${BIN} account bug-report "deneme" --email ada@example.org --class <id>`],
  },
  noDiff: "a report goes to the Piazza team, and nothing this tool reads shows it afterwards",
  plan: async (parsed) => {
    const details = positional(parsed, 0);
    if (!details) usage("say what went wrong: the details are the report");
    const given = flagString(parsed, "class");
    const nid = given ? classId(given) : (savedClass() ?? "");
    const email = flagString(parsed, "email") ?? (isDryRun(parsed) ? "<the preferred email, read when sent>" : str((await readUser()).email));
    return {
      target: "the Piazza team",
      effect: `report a bug to Piazza${nid ? ` from class ${nid}` : ""}, answered at ${email}`,
      operation: "account-bug-report",
      input: { body: { details, email, nid } },
      done: "reported the bug to Piazza (Thanks for your feedback!)",
      sets: { report: "sent to the Piazza team" },
    };
  },
});

const contribute = defineWrite(api, {
  spec: {
    path: "account contribute",
    needs: ["amount"],
    summary: "Make a financial contribution for a class (the class page's contribution prompt): pay an amount in USD at Piazza's payment provider, or ask for an invoice",
    positionals: [CLASS_TARGET],
    flags: [{ name: "amount", type: "int", value: "<USD>", desc: "The amount: one of the prompt's buttons, or a custom amount of at least the class's minimum" }, { name: "invoice", type: "boolean", desc: "Send me an invoice instead of paying now" }],
    notes: [
      "Two requests: the account page (the class's term, school and amounts), then the request; the answer is a checkout session at the payment provider, which the page opens to pay, or the invoice it sent",
      "The page shows the prompt (\"We're asking you to make a financial contribution ...\") on the class page of a class whose licensing asks for it; this command refuses the others",
    ],
    examples: [`${BIN} account contribute <class> --amount 2 --dry-run`, `${BIN} account contribute <class> --amount 10 --invoice --dry-run`],
  },
  noDiff: "it starts a payment or asks for an invoice, and nothing this tool reads shows either afterwards",
  plan: async (parsed) => {
    const nid = classId(positional(parsed, 0));
    const amount = flagInt(parsed, "amount");
    const invoice = flagBool(parsed, "invoice");
    if (amount === undefined || amount < 1) usage("--amount <USD> says how much to contribute");
    const base = { target: `the contribution for class ${nid}`, effect: `${invoice ? "ask for an invoice of" : "pay"} ${amount} USD for class ${nid}`, operation: "account-licence", done: invoice ? `asked for an invoice of ${amount} USD` : `started a payment of ${amount} USD` };
    if (isDryRun(parsed)) return { ...base, input: { body: { term: "<the class's term, read when sent>", sid: "<the class's school id, read when sent>", nid, redirect: nid, amount, invoice } } };
    const user = await readUser();
    const network = networkOf(user, nid);
    const licensing = dict(network.licensing);
    if (licensing.show_contribution !== true) fail("VALIDATION_ERROR", `the page asks no contribution for ${str(network.course_number)}: its school has a licence, or the prompt is off`, [`Run \`${CLASSES}\` to see the classes`]);
    const amounts = { amount1: 1, amount2: 2, amount3: 4, ...dict(licensing.donations) } as Dict;
    const presets = [num(amounts.amount1), num(amounts.amount2), num(amounts.amount3)];
    const minimum = num(amounts.amountMin, 8) || 8;
    if (!presets.includes(amount) && amount < minimum) usage(`Amount should be at least ${minimum} USD (or one of the prompt's buttons: ${presets.join(", ")} USD)`);
    return {
      ...base,
      target: `the contribution for ${classLabel(network)} (class ${nid})`,
      input: { body: { term: str(network.term), sid: str(network.school_id), nid, redirect: nid, amount, invoice } },
      after: (answer) => {
        const payments = dict(dict(dict(answer).license).payments);
        const payment = dict(Object.values(payments)[0]);
        const stripe = dict(payment.stripe);
        if (stripe.session_id) return { payment: `checkout session ${str(stripe.session_id)} at the payment provider: the class page's prompt opens it to pay` };
        if (stripe.invoice_id) return { payment: `invoice ${str(stripe.invoice_id)} sent: the prompt goes away once it is paid` };
        return undefined;
      },
    };
  },
});

const DELETE_ARTICLE = "https://support.piazza.com/support/solutions/articles/48000616709-student-delete-your-account";

const deleteAccount: Command = {
  spec: {
    path: "account delete",
    screen: { none: "how to ask for it by email: Piazza has no page that deletes an account" },
    summary: "How to delete the account: Piazza has no button or request for it; its help article (Student: Delete your Account) says to email Piazza's support. Prints the way and the account it is about; deletes nothing",
    notes: ["One request (the account page: which account, and its preferred email to write from). Nothing is deleted: Piazza's support does it on request"],
    examples: [`${BIN} account delete`],
  },
  run: async () => {
    const user = await readUser();
    const active = networksOf(user).filter(isActive).length;
    return {
      result: "nothing was deleted: Piazza deletes an account only when asked by email",
      account: `${str(user.name)} (${str(user.email)}), in ${plural(networksOf(user).length, "class", "classes")} (${active} active)`,
      how: `email help@piazza.com from ${str(user.email)} and ask them to delete the account ("Please contact help@piazza.com to have your account deleted.", the help article Student: Delete your Account)`,
      article: DELETE_ARTICLE,
      help: [`Run \`${BIN} account drop <class>\` to leave a class instead`, `Run \`${BIN} account logout\` to end the session`],
    };
  },
};

const account: Group = {
  name: "account",
  summary: "The account: Account Settings (name, emails, password, picture, each class's email notifications and theme, dark and compact mode, push), the class menu (order, new posts, make inactive), joining and dropping classes, the Piazza Network, Log Out, Report Bug, the contribution prompt",
  subcommands: {
    settings,
    classes,
    messages,
    theme,
    compact,
    push,
    color,
    notifications,
    "move-class": moveClass,
    "make-inactive": makeInactive,
    name,
    "add-email": addEmail,
    "remove-email": removeEmail,
    password,
    photo,
    "remove-photo": removePhoto,
    drop,
    "find-classes": findClasses,
    join,
    network: careers,
    logout,
    "bug-report": bugReport,
    contribute,
    delete: deleteAccount,
  },
  fallback: "settings",
};

export default account;

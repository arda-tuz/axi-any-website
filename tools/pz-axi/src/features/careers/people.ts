import { defineWrite, dict, dicts, fail, flagBool, flagInt, flagList, head, listView, moves, num, place, str, strings, usage, view, type Command, type Dict, type Output, type State } from "axi-site-kit";
import { site } from "../../site.ts";
import { tabLine } from "../../around.ts";
import { BIN } from "../../piazza.ts";
import { api } from "./api.ts";
import { careersTabs, DASHBOARD, PROFILE_CMD, readDashboard, type Dashboard } from "./network.ts";
import { INDICATORS, profileView } from "./profile.ts";

/**
 * careers-network, careers-student and careers-connect: the Network tab of the profile screen
 * (student_profile_network.js) and the profile dialog a name there opens (student_profile.js). They show
 * other students, so they were not run on the site: built from the page's code, tested against the fake.
 * The page's counters (`generic.event_to_requests`) are never sent.
 */

const TABS: Record<string, string> = { all: "All", classes: "Classes", "worked-at": "Worked At", added: "Added by me" };
/** The page's names of the tabs in its request. */
const FROM: Record<string, string> = { all: "all", classes: "classes", "worked-at": "worked_at", added: "explicit" };
const MONTHS = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"];

/** `getConnectionStatus`: in a tab of the network everybody is a connection; in a search, by requests and what is shared. */
function connection(me: Dict, student: Dict, inTab: boolean): string {
  const connect = dict(me.connect);
  const id = str(student.user_id);
  const shares = Object.keys(dict(me.all_classes)).some((nid) => nid in dict(student.all_classes));
  if (inTab || shares || strings(connect.confirmed).includes(id)) return "connected";
  if (strings(connect.requestsSent).includes(id)) return "asked by the account";
  if (strings(connect.requestsReceived).includes(id)) return "waits for the account's answer";
  return "none";
}

function card(student: Dict, me: Dict, inTab: boolean): Output {
  const a = dict(student.academics);
  return {
    id: str(student.user_id),
    name: str(student.name),
    school: str(student.school),
    program: [str(a.program), MONTHS[num(a.grad_month) - 1], str(a.grad_year)].filter(Boolean).join(" "),
    major: str(a.major),
    badges: strings(student.tags).map((tag) => (tag.startsWith("diversity_") && tag !== "diversity_women" ? undefined : INDICATORS[tag]?.[0].trim())).filter(Boolean).join(", "),
    connection: connection(me, student, inTab),
  };
}

/** One field of the search: the site's query language, `@field "a" | "b"` (`constructQuery`). */
const SEARCH: Array<{ flag: string; field: string; desc: string; tag?: (text: string, me: Dict) => string }> = [
  { flag: "name", field: "name", desc: "Name" },
  { flag: "keyword", field: "resume", desc: "Keyword (in the resume)" },
  { flag: "worked-at", field: "worked_at", desc: "Worked at: a company" },
  { flag: "school", field: "school", desc: "School: a school's id, or `mine`", tag: (text, me) => (["mine", str(me.school).toLowerCase()].includes(text.toLowerCase()) ? str(me.school_id) : text) },
  { flag: "major", field: "academics", desc: "Major" },
  { flag: "program", field: "academics", desc: "Program: Undergraduate, Masters or PhD" },
  { flag: "grad-year", field: "academics", desc: "Graduation year" },
  { flag: "class", field: "classes", desc: "Class: a course number of the account's own classes, or a word", tag: (text, me) => classTag(text, me) },
  { flag: "prof", field: "classes", desc: "Taken class with: a professor's name" },
  { flag: "skill", field: "tmp_field", desc: "Has skill" },
  { flag: "badge", field: "tags", desc: "Has badge: its name or tag", tag: (text) => Object.entries(INDICATORS).find(([tag, [name]]) => tag === text || name.trim().toLowerCase() === text.toLowerCase())?.[0] ?? text },
];

function classTag(text: string, me: Dict): string {
  const own = Object.entries(dict(me.all_classes)).find(([nid, value]) => nid === text || str(dict(value).num).toLowerCase() === text.toLowerCase());
  return own ? `network_${own[0]}` : text;
}

const LIMIT = 30;

export const network: Command = {
  spec: {
    path: "careers network",
    screen: "list",
    summary: "The Network tab of the profile: the students of the account's Piazza network by tab, or a search of the network or of all of Piazza",
    flags: [
      { name: "tab", type: "string", value: `<${Object.keys(TABS).join("|")}>`, choices: Object.keys(TABS), desc: "All (default), Classes, Worked At, Added by me" },
      ...SEARCH.map((one) => ({ name: one.flag, type: "repeat" as const, value: "<text>", desc: `Search: ${one.desc}; repeat for "or"` })),
      { name: "all-piazza", type: "boolean" as const, desc: "Search all of Piazza, not only the account's network" },
      { name: "page", type: "int" as const, value: "<n>", desc: `The next students, ${LIMIT} at a time (default 1)` },
    ],
    examples: [`${BIN} careers network`, `${BIN} careers network --tab classes`, `${BIN} careers network --skill Python --grad-year 2027 --all-piazza`],
    notes: [
      "Two requests at the same time: the network's page, and student_careers.get_my_network or a search; a further page is one more (student_careers.get_profiles_for_referrals). Different fields of a search are joined with \"and\"",
      "It shows other students: pass on only what the user asked for",
    ],
  },
  run: async (parsed) => {
    const asked = SEARCH.map((one) => ({ ...one, values: flagList(parsed, one.flag).map((text) => text.trim()).filter(Boolean) })).filter((one) => one.values.length);
    const wide = flagBool(parsed, "all-piazza");
    const tab = typeof parsed.flags.tab === "string" ? parsed.flags.tab : undefined;
    const page = flagInt(parsed, "page") ?? 1;
    if (!Number.isInteger(page) || page < 1) usage("--page is a number from 1 on");
    if (tab && asked.length) usage("--tab shows a part of the network and a search looks through all of it: give one of them");
    if (wide && !asked.length) usage("--all-piazza needs something to search for", ["Give --name, --school, --major, --skill, ..."]);
    if (asked.some((one) => one.values.some((text) => text.includes('"')))) usage('a search text cannot hold a " (the site\'s search has no way to write it)');
    const search = asked.length > 0;
    let dashboard: Dashboard;
    let answer: Dict;
    if (search) {
      dashboard = await readDashboard();
      const query = asked.map((one) => ` @${one.field} "${one.values.map((text) => (one.tag ? one.tag(text, dashboard.profile) : text)).join('" | "')}" `).join("");
      answer = dict(await api.call(wide ? "careers-search-all" : "careers-search-network", { body: { query } }));
    } else {
      const [d, a] = await Promise.all([readDashboard(), api.call("careers-network", { body: { from: FROM[tab ?? "all"], dont_ignore: true } })]);
      dashboard = d;
      answer = dict(a);
    }
    const first = dicts(answer.list);
    const rest = strings(answer.uids);
    const total = num(answer.total) > 1000 ? num(answer.total) : first.length + rest.length;
    const shown = page === 1 ? first : dicts(rest.length > (page - 2) * LIMIT ? await api.call("careers-profiles", { body: { uids: rest.slice((page - 2) * LIMIT, (page - 1) * LIMIT), common_classes_only: true } }) : []);
    const more = rest.length > (page - 1) * LIMIT;
    const said = asked.map((one) => `${one.flag} ${one.values.join(" or ")}`).join(" and ");
    const again = [...asked.flatMap((one) => one.values.map((text) => `--${one.flag} ${/^[\w.+-]+$/.test(text) ? text : `"${text}"`}`)), ...(wide ? ["--all-piazza"] : []), ...(tab ? [`--tab ${tab}`] : [])].join(" ");
    const tabs = Object.entries(TABS).map(([key, name]) => ({ name, command: `${BIN} careers network --tab ${key}` }));
    const out = listView({
      name: "students",
      noun: "student",
      view: view(search ? `Search results in ${wide ? "all of Piazza" : "the account's Piazza network"}` : `Network, ${TABS[tab ?? "all"]}`, search ? said : "in the order of the site"),
      page: `${DASHBOARD}#/my_profile`,
      tabs: `${tabLine(tabs, search ? "" : TABS[tab ?? "all"])}; ${careersTabs("Network")}`,
      open: `${BIN} careers student <id>`,
      rows: shown.map((one) => card(one, dashboard.profile, !search)),
      total,
      offset: page === 1 ? 0 : first.length + (page - 2) * LIMIT,
      help: more ? [`Run \`${`${BIN} careers network ${again}`.trim()} --page ${page + 1}\` for the next ones`] : [],
    });
    if (!shown.length) out.students = search ? "No results found. Please modify your search." : "none";
    return out;
  },
};

async function readStudent(id: string, asCompany: boolean): Promise<Dict> {
  const student = dict(await api.call("careers-student", { body: { user_id: id, asCompany } }));
  if (!student.user_id && !student.name) fail("NOT_FOUND", `the network shows no student ${id}`, [`Run \`${BIN} careers network\` for the students and their ids`]);
  return student;
}

export const student: Command = {
  spec: {
    path: "careers student",
    screen: "item",
    summary: "One student's network profile as the page's dialog shows it; without an id the account's own, as a student or a company sees it (View Profile As)",
    positionals: [{ name: "id", desc: "The student's id from `careers network` (default: the account itself)", required: false }],
    flags: [{ name: "as-company", type: "boolean", desc: "As a company sees it, not as a student" }],
    examples: [`${BIN} careers student`, `${BIN} careers student --as-company`, `${BIN} careers student kabc123def456`],
    notes: ["Two requests: the network's page, then user_profile.get_public_profile_student. Whether the site counts it as a view of the profile is not known"],
  },
  run: async (parsed) => {
    const asCompany = flagBool(parsed, "as-company");
    const dashboard = await readDashboard();
    const me = str(dashboard.profile.user_id);
    const id = String(parsed.positionals[0] ?? "").trim() || me;
    const profile = await readStudent(id, asCompany);
    const shown = profileView({ ...dashboard, profile }, new Date());
    // What only the owner's own screen has.
    for (const own of ["privacy_settings", "company_preferences", "blocked_companies"]) delete shown[own];
    // The dialog shows the resume to students only with this tag.
    shown.resume = !asCompany && !strings(profile.tags).includes("citizen_of_community") ? "not shown to students" : profile.resume ? str(profile.resume) : "none";
    const link = connection(dashboard.profile, profile, false);
    const asOther = `${BIN} careers student${id === me ? "" : ` ${id}`}${asCompany ? "" : " --as-company"}`;
    return {
      ...head(view(`${id === me ? "The account's own profile" : `Profile of ${str(profile.name)}`}, as a ${asCompany ? "company" : "student"} sees it`, "the dialog's sections in its order"), { page: `${DASHBOARD}#/my_profile` }),
      ...shown,
      ...(id === me ? {} : { connection: link }),
      ...place(site, id),
      ...moves([
        ...(id === me ? [{ action: "open the screen that edits it", command: PROFILE_CMD }] : []),
        ...(id !== me && link === "none" ? [{ action: "Connect: ask the student (they get the request)", command: `${BIN} careers connect ${id}` }] : []),
        ...(id !== me && link === "waits for the account's answer" ? [{ action: "accept the request to connect", command: `${BIN} careers connect ${id}` }] : []),
        { action: `see it as a ${asCompany ? "student" : "company"} does`, command: asOther },
      ]),
    };
  },
};

export const connect = defineWrite(api, {
  spec: {
    path: "careers connect",
    summary: "Ask a student to connect, or accept the request they sent (the card's Connect button)",
    positionals: [{ name: "id", desc: "The student's id from `careers network`", required: true }],
    examples: [`${BIN} careers connect kabc123def456 --dry-run`],
    notes: ["Three requests: the network's page (who asked whom already), the student's profile (the name), then user_profile.connect_with_student {user_id}; then the page again for the result", "This reaches people: the student gets the request. The page has no way to take it back"],
  },
  plan: async (parsed) => {
    const id = String(parsed.positionals[0]).trim();
    const dashboard = await readDashboard();
    if (id === str(dashboard.profile.user_id)) usage("that is the account itself");
    const other = await readStudent(id, false);
    const name = `${str(other.name)} (${id})`;
    const state = (d: Dashboard): State => ({ connection: connection(d.profile, other, false) });
    const received = state(dashboard).connection === "waits for the account's answer";
    let first: Dashboard | undefined = dashboard;
    return {
      target: `${name} in the Piazza Employer Network`,
      effect: received ? `accept the request of ${name} to connect` : `ask ${name} to connect: the student gets the request`,
      operation: "careers-connect",
      input: { body: { user_id: id } },
      done: received ? `accepted the request of ${name}` : `asked ${name} to connect`,
      read: async () => {
        const d = first ?? (await readDashboard());
        first = undefined;
        return state(d);
      },
      sets: { connection: received ? "connected" : "asked by the account" },
      noop: (before) => (before.connection === "connected" || before.connection === "asked by the account" ? `${name}: ${before.connection === "connected" ? "connected already" : "asked already"}` : undefined),
      check: `${BIN} careers student ${id}`,
    };
  },
});

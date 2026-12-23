import { defineWrite, dict, dicts, fail, flagString, listView, num, str, usage, view, type Command, type Dict, type FlagSpec, type Output, type State } from "axi-site-kit";
import { classTabs, classUrl } from "../../around.ts";
import { inClass, readClassPage } from "../../class-page.ts";
import { BIN, CLASS_FLAG, classOf, when } from "../../piazza.ts";
import { firstThen, isDryRun } from "../../post.ts";
import { api } from "./api.ts";

/**
 * teammate-search: the requests of the class's "Search for Teammates!" post and what the page does
 * with them. From the qa bundle, checked live on the test class:
 *
 * - The post reads `network.get_groups {network_id}`: every request of the class ({_id, user_id,
 *   status 1 open / 0 closed, seekers "1" one student / more a group, name, email, teammates,
 *   about_me or about_us, created_at, responses {id: {user_id, name, email, date, response_text}}}),
 *   shown open first, then the newest, under "N open searches:" (which counts every request).
 * - The author of a request gets the Open/Closed switch (`network.update_group_status {group_id,
 *   status}`) and, while it is open, Edit (`network.update_group {group_id, group}`, the whole
 *   request). Anyone may respond to an open request (`network.add_response {group_id, response}`,
 *   answer {response_id}); the author of a response may delete it (`network.delete_response`).
 * - "+ add new post" posts a request (`network.add_group {network_id, group}`, answer {group_id}).
 *   The site has no way to delete a request: it can only be closed.
 * - Instructors also see "Make Post Public/Private" and "Mark all requests as closed": the
 *   instr-groups rows.
 */

const REQUEST_ARG = { name: "request", desc: "The request's id, as `class-extra teammates` lists it", required: true };

const NAME_RULE = /^[A-Za-z '-.\u00E0-\u00FC]{2,30}$/;
const EMAIL_RULE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

interface Request {
  raw: Dict;
  id: string;
  mine: boolean;
  open: boolean;
  group: boolean;
}

async function requests(nid: string): Promise<Dict[]> {
  const answer = dict(await api.call("class-extra-teammates", { body: { network_id: nid } }));
  // The page's order: open first, then the newest.
  return [...dicts(answer.groups)].sort((a, b) => num(b.status) - num(a.status) || str(b.created_at).localeCompare(str(a.created_at)));
}

const requestOf = (raw: Dict, me: string): Request => ({ raw, id: str(raw._id), mine: str(raw.user_id) === me, open: num(raw.status) > 0, group: num(raw.seekers) > 1 });

const aboutOf = (request: Request): string => str(request.group ? request.raw.about_us : request.raw.about_me);

const responsesOf = (raw: Dict): Array<[string, Dict]> => Object.keys(dict(raw.responses)).sort().map((id) => [id, dict(dict(raw.responses)[id])]);

function requestRow(request: Request, me: string): Output {
  const raw = request.raw;
  const responses = responsesOf(raw);
  return {
    id: request.id,
    status: request.open ? "Open" : "Closed",
    seeking: request.group ? "many students" : "one student",
    name: str(raw.name),
    email: str(raw.email),
    ...(request.group && str(raw.teammates) ? { teammates: `with ${str(raw.teammates)}` } : {}),
    about: aboutOf(request),
    posted: when(raw.created_at),
    mine: request.mine ? "yes: the Open/Closed switch and Edit are yours" : "no",
    responses: responses.length
      ? responses.map(([id, one]) => ({ response: id, name: str(one.name), email: str(one.email), date: str(one.date), text: str(one.response_text), mine: str(one.user_id) === me ? "yes" : "no" }))
      : "0 responses",
  };
}

export const teammates: Command = {
  spec: {
    path: "class-extra teammates",
    screen: "list",
    summary: "The class's teammate-search requests (the post \"Search for Teammates!\"): open or closed, one student or a group, who, about, and every response",
    flags: [CLASS_FLAG],
    examples: [`${BIN} class-extra teammates`, `${BIN} class-extra teammates --class <id>`],
    notes: ["Two requests at the same time: the requests (network.get_groups) and the class page (kept 10 minutes: whose requests and responses are the account's). It opens no post, so nothing becomes read"],
  },
  run: async (parsed) => {
    const nid = classOf(parsed).value;
    const [list, info] = await Promise.all([requests(nid), readClassPage(nid)]);
    const me = info.me.id;
    const c = inClass(parsed);
    const add = `Run \`${BIN} class-extra teammate-add --about <text>${c}\` to post a request (it cannot be deleted afterwards, only closed)`;
    return listView({
      name: "requests",
      noun: "request",
      view: view(`teammate-search requests of class ${nid}`, "open first, then the newest, as the post lists them"),
      page: classUrl(nid),
      tabs: classTabs(parsed, "", info.instructor),
      open: `nothing: a request is whole here with its responses; \`${BIN} class-extra teammate-respond <id> --text <text>${c}\` responds to an open one (as the account's own name and email unless --name/--email)`,
      rows: list.map((raw) => requestRow(requestOf(raw, me), me)),
      total: list.length,
      offset: 0,
      emptyScope: `in the teammate search of class ${nid}`,
      extra: {
        about: "Need to form teams? Create a post below to initiate a search and we\u2019ll notify you via email when others respond.",
        ...(list.length ? { heading: list.length === 1 ? "1 open search:" : `${list.length} open searches:` } : {}),
      },
      help: [
        ...(list.some((raw) => str(raw.user_id) === me) ? [`Run \`${BIN} class-extra teammate-status <id> <open|closed>${c}\` or \`class-extra teammate-edit <id> ...\` on the account's own request`] : []),
        add,
      ],
    });
  },
};

// ---------------------------------------------------------------------------------------------

const ONE_FLAG: FlagSpec = { name: "seeking", type: "string", value: "<one|group>", choices: ["one", "group"], desc: "one: \"I'm one student looking for more people to work with.\" (the default); group: \"I'm from a group looking for more students.\"" };
const NAME_FLAG: FlagSpec = { name: "name", type: "string", value: "<text>", desc: "*Name (default: the account's own name, as the page fills it in)" };
const EMAIL_FLAG: FlagSpec = { name: "email", type: "string", value: "<address>", desc: "*Email (default: the account's own address, as the page fills it in)" };
const ABOUT_FLAG: FlagSpec = { name: "about", type: "string", value: "<text>", desc: "*About Me (one student) or *About Us (a group): at least 10 characters" };
const TEAMMATES_FLAG: FlagSpec = { name: "teammates", type: "string", value: "<text>", desc: "Teammates: who else is in the group (a group's request)" };

/** The page's checks of *Name and *Email (a name of 2 to 30 of these characters; an address). */
function checkPerson(name: string | undefined, email: string | undefined): void {
  if (name !== undefined && !NAME_RULE.test(name)) usage(`Please enter a valid name: 2 to 30 letters (A-Z, a-z, \u00e0-\u00fc), spaces and '()*+,-. (the page's rule), not "${name}"`, ["Give one with --name"]);
  if (email !== undefined && !EMAIL_RULE.test(email)) usage(`Please enter a valid email, not "${email}"`, ["Give one with --email"]);
}

const AS_IT_IS = "<as it is, read when sent>";

function requestState(raw: Dict | undefined): State {
  if (!raw) return { request: "gone" };
  const group = num(raw.seekers) > 1;
  return {
    status: num(raw.status) > 0 ? "Open" : "Closed",
    seeking: group ? "many students" : "one student",
    about: str(group ? raw.about_us : raw.about_me),
    teammates: str(raw.teammates) || "-",
    responses: String(Object.keys(dict(raw.responses)).length),
  };
}

/** One request, freshly read, for the plans: refuses an unknown id. */
async function oneRequest(nid: string, id: string): Promise<{ raw: Dict; me: string; info: Awaited<ReturnType<typeof readClassPage>> }> {
  const [list, info] = await Promise.all([requests(nid), readClassPage(nid)]);
  const raw = list.find((one) => str(one._id) === id);
  if (!raw) fail("NOT_FOUND", `class ${nid} has no teammate-search request ${id}${list.length ? `; its requests: ${list.map((one) => str(one._id)).join(", ")}` : ": it has none"}`, [`Run \`${BIN} class-extra teammates --class ${nid}\``]);
  return { raw, me: info.me.id, info };
}

export const teammateAdd = defineWrite(api, {
  spec: {
    path: "class-extra teammate-add",
    summary: "Post a teammate-search request (\"+ add new post\"): as one student or as a group, with a few words about you; the site has no way to delete it afterwards, only to close it",
    flags: [CLASS_FLAG, ONE_FLAG, NAME_FLAG, EMAIL_FLAG, ABOUT_FLAG, TEAMMATES_FLAG],
    examples: [`${BIN} class-extra teammate-add --about "deneme: looking for a project partner" --dry-run`, `${BIN} class-extra teammate-add --seeking group --teammates "deneme" --about "deneme: two of us, one more wanted" --name "Deneme Kisi" --email deneme@example.com`],
    notes: [
      "Requests: the class page (kept 10 minutes: the account's name and email, the defaults), then the request; its answer is the new request's id, so nothing is read after it",
      "Everyone in the class who opens the post sees the request, and responders are told to expect email",
    ],
  },
  noDiff: `a new request has no state before it: \`${BIN} class-extra teammates\` shows it`,
  plan: async (parsed) => {
    const nid = classOf(parsed).value;
    const about = flagString(parsed, "about")?.trim() ?? "";
    if (about.length < 10) usage("Please enter a bit more about your team (--about, at least 10 characters)");
    const group = flagString(parsed, "seeking") === "group";
    const teammatesText = flagString(parsed, "teammates") ?? "";
    const dry = isDryRun(parsed);
    checkPerson(flagString(parsed, "name"), flagString(parsed, "email"));
    const info = dry ? undefined : await readClassPage(nid);
    const name = flagString(parsed, "name") ?? info?.me.name ?? "<the account's name, read when sent>";
    const email = flagString(parsed, "email") ?? info?.me.email ?? "<the account's email, read when sent>";
    if (info) checkPerson(name, email);
    const request: Dict = { status: 1, seekers: group ? 5 : 1, name, email, teammates: teammatesText, ...(group ? { about_us: about } : { about_me: about }) };
    return {
      target: `the teammate search of class ${nid}`,
      effect: `post a teammate-search request as ${group ? "a group" : "one student"} (${name}, ${email}); it cannot be deleted afterwards`,
      operation: "class-extra-teammate-add",
      input: { body: { network_id: nid, group: request } },
      after: (answer) => {
        const id = str(dict(answer).group_id);
        return id ? { request: id, ...requestState({ ...request, _id: id, responses: {} }) } : undefined;
      },
      done: `posted a teammate-search request in class ${nid}`,
      check: `${BIN} class-extra teammates --class ${nid}`,
      help: [`Run \`${BIN} class-extra teammates --class ${nid}\` to see it`, `Run \`${BIN} class-extra teammate-status <request> closed --class ${nid}\` to close it (the site cannot delete it)`],
    };
  },
});

export const teammateEdit = defineWrite(api, {
  spec: {
    path: "class-extra teammate-edit",
    summary: "Edit the account's own open teammate-search request (Edit, Update): one student or a group, About, Teammates",
    positionals: [REQUEST_ARG],
    flags: [CLASS_FLAG, ONE_FLAG, ABOUT_FLAG, TEAMMATES_FLAG],
    examples: [`${BIN} class-extra teammate-edit <request> --about "deneme: still looking"`, `${BIN} class-extra teammate-edit <request> --seeking group --teammates "deneme" --dry-run`],
    notes: [
      "Requests: the requests and the class page (at the same time), the update, then the requests again",
      "The page sends the whole request (also its name and email, which its edit form does not show); what the flags leave out stays as it is",
    ],
  },
  plan: async (parsed) => {
    const nid = classOf(parsed).value;
    const id = String(parsed.positionals[0]);
    const aboutFlag = flagString(parsed, "about")?.trim();
    const seeking = flagString(parsed, "seeking");
    const teammatesFlag = flagString(parsed, "teammates");
    if (aboutFlag === undefined && seeking === undefined && teammatesFlag === undefined) usage("say what to change: --about, --seeking or --teammates");
    if (aboutFlag !== undefined && aboutFlag.length < 10) usage("Please enter a bit more about your team (--about, at least 10 characters)");
    if (isDryRun(parsed)) {
      return {
        target: `teammate-search request ${id} of class ${nid}`,
        effect: `edit request ${id}`,
        operation: "class-extra-teammate-edit",
        input: {
          body: {
            group_id: id,
            group: {
              seekers: seeking ? (seeking === "group" ? 5 : 1) : AS_IT_IS,
              status: 1,
              [seeking ? (seeking === "group" ? "about_us" : "about_me") : "<about_us for a group, about_me for one student>"]: aboutFlag ?? AS_IT_IS,
              teammates: teammatesFlag ?? AS_IT_IS,
              name: AS_IT_IS,
              email: AS_IT_IS,
            },
          },
        },
        done: "",
      };
    }
    const { raw, me } = await oneRequest(nid, id);
    if (str(raw.user_id) !== me) fail("FORBIDDEN", `request ${id} is not the account's own: the page offers Edit only to its author`, [`Run \`${BIN} class-extra teammates --class ${nid}\``]);
    if (!(num(raw.status) > 0)) fail("FORBIDDEN", `request ${id} is closed: the page offers Edit only on an open request`, [`Run \`${BIN} class-extra teammate-status ${id} open --class ${nid}\` to open it first`]);
    const group = seeking ? seeking === "group" : num(raw.seekers) > 1;
    const about = aboutFlag ?? str(num(raw.seekers) > 1 ? raw.about_us : raw.about_me);
    if (about.length < 10) usage("Please enter a bit more about your team (--about, at least 10 characters)");
    // As the page's Update: status 1, seekers 5 or 1, the text in about_us or about_me (the other one is left out).
    const request: Dict = { seekers: group ? 5 : 1, status: 1, ...(group ? { about_us: about } : { about_me: about }), teammates: teammatesFlag ?? str(raw.teammates), name: str(raw.name), email: str(raw.email) };
    const before = requestState(raw);
    return {
      target: `teammate-search request ${id} of class ${nid}`,
      effect: `edit request ${id}: ${group ? "a group" : "one student"}, about "${about}"${teammatesFlag !== undefined ? `, teammates "${teammatesFlag}"` : ""}`,
      operation: "class-extra-teammate-edit",
      input: { body: { group_id: id, group: request } },
      read: firstThen(before, async () => requestState((await requests(nid)).find((one) => str(one._id) === id))),
      sets: { about: about, seeking: group ? "many students" : "one student", teammates: str(request.teammates) || "-" },
      noop: (now) => (now.about === about && now.seeking === (group ? "many students" : "one student") && now.teammates === (str(request.teammates) || "-") ? `request ${id} already reads so` : undefined),
      done: `edited request ${id}`,
      check: `${BIN} class-extra teammates --class ${nid}`,
      help: [`Run \`${BIN} class-extra teammates --class ${nid}\``],
    };
  },
});

export const teammateStatus = defineWrite(api, {
  spec: {
    path: "class-extra teammate-status",
    summary: "Mark the account's own teammate-search request open or closed (its Open/Closed switch)",
    positionals: [REQUEST_ARG, { name: "status", desc: "open or closed", required: true }],
    flags: [CLASS_FLAG],
    examples: [`${BIN} class-extra teammate-status <request> closed`, `${BIN} class-extra teammate-status <request> open --class <id>`],
    notes: ["Requests: the requests and the class page (at the same time), the change, then the requests again", "A closed request takes no responses and cannot be edited until it is opened again"],
  },
  plan: async (parsed) => {
    const nid = classOf(parsed).value;
    const id = String(parsed.positionals[0]);
    const word = String(parsed.positionals[1]).toLowerCase();
    if (word !== "open" && word !== "closed") usage(`the status is open or closed, not "${parsed.positionals[1]}"`);
    const status = word === "open" ? 1 : 0;
    if (isDryRun(parsed)) {
      return { target: `teammate-search request ${id} of class ${nid}`, effect: `mark request ${id} ${word}`, operation: "class-extra-teammate-status", input: { body: { group_id: id, status } }, done: "" };
    }
    const { raw, me } = await oneRequest(nid, id);
    if (str(raw.user_id) !== me) fail("FORBIDDEN", `request ${id} is not the account's own: the page shows its author alone the Open/Closed switch`, [`Run \`${BIN} class-extra teammates --class ${nid}\``]);
    return {
      target: `teammate-search request ${id} of class ${nid}`,
      effect: `mark request ${id} ${word === "open" ? "Open" : "Closed"}`,
      operation: "class-extra-teammate-status",
      input: { body: { group_id: id, status } },
      read: firstThen(requestState(raw), async () => requestState((await requests(nid)).find((one) => str(one._id) === id))),
      sets: { status: status ? "Open" : "Closed" },
      noop: (now) => (now.status === (status ? "Open" : "Closed") ? `request ${id} is already ${now.status}` : undefined),
      done: `marked request ${id} ${word}`,
      check: `${BIN} class-extra teammates --class ${nid}`,
      help: [`Run \`${BIN} class-extra teammates --class ${nid}\``],
    };
  },
});

export const teammateRespond = defineWrite(api, {
  spec: {
    path: "class-extra teammate-respond",
    needs: ["text"],
    summary: "Respond to an open teammate-search request (Write your response..., Respond): with a name and email, the account's own unless given",
    positionals: [REQUEST_ARG],
    flags: [CLASS_FLAG, { name: "text", type: "string", value: "<text>", desc: "The response: at least 10 characters (required)" }, NAME_FLAG, EMAIL_FLAG],
    examples: [`${BIN} class-extra teammate-respond <request> --text "deneme: I am interested" --name "Deneme Kisi" --email deneme@example.com`, `${BIN} class-extra teammate-respond <request> --text "deneme: interested" --dry-run`],
    notes: [
      "Requests: the requests and the class page (at the same time), then the response; its answer is the response's id, so nothing is read after it",
      "The page tells responders: You'll be notified via email when there are responses to this thread.",
    ],
  },
  plan: async (parsed) => {
    const nid = classOf(parsed).value;
    const id = String(parsed.positionals[0]);
    const text = flagString(parsed, "text") ?? "";
    if (text.length < 10) usage("Surely you've got more to say..? (--text, at least 10 characters)");
    checkPerson(flagString(parsed, "name"), flagString(parsed, "email"));
    const now = new Date();
    const date = `${now.getMonth() + 1}/${now.getDate()}/${now.getFullYear() % 100}`;
    if (isDryRun(parsed)) {
      return {
        target: `teammate-search request ${id} of class ${nid}`,
        effect: `respond to request ${id}`,
        operation: "class-extra-teammate-respond",
        input: { body: { group_id: id, response: { user_id: "<id of the signed-in account>", date, email: flagString(parsed, "email") ?? "<the account's email, read when sent>", name: flagString(parsed, "name") ?? "<the account's name, read when sent>", response_text: text } } },
        done: "",
      };
    }
    const { raw, me, info } = await oneRequest(nid, id);
    if (!(num(raw.status) > 0)) fail("FORBIDDEN", `request ${id} is closed: the page offers Respond only on an open request`, [`Run \`${BIN} class-extra teammates --class ${nid}\``]);
    const name = flagString(parsed, "name") ?? info.me.name;
    const email = flagString(parsed, "email") ?? info.me.email;
    checkPerson(name, email);
    const response = { user_id: me, date, email, name, response_text: text };
    const count0 = Object.keys(dict(raw.responses)).length;
    return {
      target: `teammate-search request ${id} of class ${nid}`,
      effect: `respond to request ${id} as ${name} (${email})`,
      operation: "class-extra-teammate-respond",
      input: { body: { group_id: id, response } },
      // What the write changes: the request's count of responses, and the new response's id (the site answers {response_id}).
      after: (answer): State | undefined => {
        const rid = str(dict(answer).response_id);
        return rid ? { responses: String(count0 + 1), response: rid } : undefined;
      },
      // Only when the answer lacks the response's id (or for --diff): the count as the site keeps it.
      read: async (): Promise<State> => {
        const now = (await requests(nid)).find((one) => str(one._id) === id);
        return now ? { responses: String(Object.keys(dict(now.responses)).length) } : { request: "gone" };
      },
      done: `responded to request ${id} (it had ${count0} response${count0 === 1 ? "" : "s"})`,
      check: `${BIN} class-extra teammates --class ${nid}`,
      help: [`Run \`${BIN} class-extra teammates --class ${nid}\``, `Run \`${BIN} class-extra teammate-unrespond ${id} <response> --class ${nid}\` to delete the response`],
    };
  },
});

export const teammateUnrespond = defineWrite(api, {
  spec: {
    path: "class-extra teammate-unrespond",
    summary: "Delete the account's own response to a teammate-search request (the response's Delete)",
    positionals: [REQUEST_ARG, { name: "response", desc: "The response's id, as `class-extra teammates` lists it", required: true }],
    flags: [CLASS_FLAG],
    examples: [`${BIN} class-extra teammate-unrespond <request> <response>`, `${BIN} class-extra teammate-unrespond <request> <response> --dry-run`],
    notes: ["Requests: the requests and the class page (at the same time), the deletion, then the requests again"],
  },
  plan: async (parsed) => {
    const nid = classOf(parsed).value;
    const id = String(parsed.positionals[0]);
    const rid = String(parsed.positionals[1]);
    if (isDryRun(parsed)) {
      return { target: `response ${rid} to teammate-search request ${id} of class ${nid}`, effect: `delete response ${rid}`, operation: "class-extra-teammate-unrespond", input: { body: { group_id: id, response_id: rid } }, done: "" };
    }
    const { raw, me } = await oneRequest(nid, id);
    const response = dict(raw.responses)[rid];
    const state = (request: Dict | undefined): State => ({ response: request && dict(request.responses)[rid] !== undefined ? "there" : "gone" });
    if (response !== undefined && str(dict(response).user_id) !== me) fail("FORBIDDEN", `response ${rid} is not the account's own: the page offers Delete only to its author`, [`Run \`${BIN} class-extra teammates --class ${nid}\``]);
    let used = false;
    return {
      target: `response ${rid} to teammate-search request ${id} of class ${nid}`,
      effect: `delete response ${rid}${response !== undefined ? ` by ${str(dict(response).name)}` : ""}`,
      operation: "class-extra-teammate-unrespond",
      input: { body: { group_id: id, response_id: rid } },
      read: async () => {
        if (!used) {
          used = true;
          return state(raw);
        }
        return state((await requests(nid)).find((one) => str(one._id) === id));
      },
      noop: (now) => (now.response === "gone" ? `request ${id} has no response ${rid}` : undefined),
      done: `deleted response ${rid}`,
      check: `${BIN} class-extra teammates --class ${nid}`,
      help: [`Run \`${BIN} class-extra teammates --class ${nid}\``],
    };
  },
});

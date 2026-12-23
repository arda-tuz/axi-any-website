import { dict, dicts, fail, flagBool, flagString, isAxiError, str, usage, view, type Command, type Dict, type Group, type State } from "axi-site-kit";
import { defineChange } from "../../change.ts";
import { BIN, HOME, level, pageOf, projectName, when, who } from "../../format.ts";
import { ofProject, openRoom, PROJECT } from "../../refs.ts";
import { near, Room } from "../../room.ts";
import { defineRows } from "../../rows.ts";
import { api } from "./api.ts";

const ROLES: Record<string, string> = { edit: "readAndWrite", review: "review", view: "readOnly" };
const ROLE = { name: "role", type: "string" as const, value: "<edit|review|view>", desc: "What the person may do" };
const role = (given = ""): string => ROLES[given.toLowerCase()] ?? usage(`'${given}' is no role`, ["Give edit, review or view"]);
const LINKS = { edit: "anyone with the link can edit", view: "anyone with the link can view" };

/** Answers that only the owner gets: everybody else sees none. */
const ownerOnly = async (ask: Promise<unknown>): Promise<Dict | undefined> => {
  try {
    return dict(await ask);
  } catch (error) {
    if (isAxiError(error) && (error.code === "FORBIDDEN" || error.code === "NOT_FOUND")) return undefined;
    throw error;
  }
};
interface Person { id: string; person: string; role: string; state: string; since: string }
interface Sharing { room: Room; people: Person[]; link: "on" | "off"; links: { edit: string; view: string } | undefined; owned: boolean }
async function sharing(id: string): Promise<Sharing> {
  const path = { project: id };
  const [room, members, invites, tokens, requests] = await Promise.all([Room.open(id), ownerOnly(api.call("members", { path })), ownerOnly(api.call("invites", { path })), ownerOnly(api.call("link-tokens", { path })), ownerOnly(api.call("access-requests", { path }))]);
  const row = (one: Dict, state: string): Person => ({ id: str(one._id) || str(one.id), person: who(one), role: level(one.privileges ?? one.privilegeLevel ?? one.requestedPrivilegeLevel), state, since: when(one.createdAt ?? one.requestedAt) });
  const [edit, look] = [str(tokens?.readAndWrite), str(tokens?.readOnly)];
  return {
    room,
    owned: room.level === "owner",
    people: [
      { ...row(dict(room.project.owner), "member"), role: "owner" },
      ...(members ? dicts(members.members) : dicts(room.project.members)).map((one) => row(one, "member")),
      ...dicts(invites?.invites).map((one) => row(one, `invited, ${str(one.expires) ? `until ${when(one.expires)}` : "no answer yet"}`)),
      ...dicts(requests?.editAccessRequests).map((one) => row({ ...dict(one.user), ...one, _id: str(dict(one.user)._id) || str(one.user_id) || str(one._id) }, "asks for more rights")),
    ],
    link: str(room.project.publicAccesLevel) === "tokenBased" ? "on" : "off",
    links: edit && look ? { edit: `${HOME}/${edit}`, view: `${HOME}/read/${look}` } : undefined,
  };
}

const list = defineRows(
  { path: "share list", summary: "Who may open a project: people, open invitations, requests, and the links", name: "people", noun: "person", nouns: "people", columns: ["person", "role", "state"], more: ["since"], positionals: [PROJECT], examples: [`${BIN} share list "My paper"`] },
  async (parsed) => {
    const { id, answer } = await ofProject(parsed.positionals[0] ?? "", sharing);
    return {
      view: view(`the people of ${answer.room.name}`, "the owner first"),
      rows: answer.people.map((one) => ({ ...one })),
      page: pageOf(id),
      tabs: `the project: \`${BIN} projects view ${id}\`, chat: \`${BIN} chat list ${id}\``,
      open: "nothing: a person is whole in the row",
      command: `${BIN} share list ${id}`,
      extra: { link: answer.link === "off" ? "off: only the people below can open it" : (answer.links ? { [LINKS.edit]: answer.links.edit, [LINKS.view]: answer.links.view } : "on: only the owner sees the links") },
      help: answer.owned ? [`Invite somebody: \`${BIN} share invite ${id} <e-mail> --role edit\``, `Links ${answer.link === "on" ? "off" : "on"}: \`${BIN} share link ${id} ${answer.link === "on" ? "off" : "on"}\``] : [`Only the owner changes this; ask for more rights: \`${BIN} share ask ${id}\``],
    };
  },
);

const EMAIL = { name: "person", desc: "The e-mail address, or the id that `share list` prints", required: true };
async function find(given: string | undefined, person: string, among: (one: Person) => boolean, what: string): Promise<{ id: string; one: Person; all: Sharing; state: () => Promise<State> }> {
  const { id, answer } = await ofProject(given ?? "", sharing);
  const text = person.trim().toLowerCase();
  const fits = (one: Person): boolean => one.id === text || one.person.toLowerCase() === text || one.person.toLowerCase().includes(`<${text}>`) || one.person.toLowerCase() === text;
  const one = answer.people.filter(among).find(fits) ?? fail("NOT_FOUND", `${answer.room.name} has no ${what} '${person}'`, [...near(person, answer.people.filter(among).map((each) => each.person), "There are"), `Everybody: \`${BIN} share list ${id}\``]);
  return { id, one, all: answer, state: async () => stateOf((await sharing(id)).people.find((each) => each.id === one.id)) };
}
const stateOf = (one: Person | undefined): State => ({ role: one?.role ?? "none", state: one?.state ?? "not in the project" });
const invited = (one: Person): boolean => one.state.startsWith("invited");
const member = (one: Person): boolean => one.state === "member" && one.role !== "owner";
const asks = (one: Person): boolean => one.state.startsWith("asks");

const REFUSED: Record<string, string> = { cannot_invite_self: "you cannot invite yourself", cannot_invite_non_user: "this Overleaf invites only people who have an account" };
const invite = defineChange(api, {
  noDiff: "`overleaf-axi share list <project>` shows who is in it",
  spec: { path: "share invite", summary: "Invite somebody to a project by e-mail", positionals: [PROJECT, { name: "email", desc: "The address the invitation goes to", required: true }], flags: [{ ...ROLE, required: true }], notes: ["Overleaf sends an e-mail at once", "The free plan allows one person besides the owner who can edit or review; those who only view are not counted"], examples: [`${BIN} share invite "My paper" ada@example.org --role edit`] },
  plan: async (parsed) => {
    const email = parsed.positionals[1] as string;
    const wish = flagString(parsed, "role") as string;
    const privileges = role(wish);
    const { id, answer } = await ofProject(parsed.positionals[0] ?? "", sharing);
    const state = (all: Sharing): State => stateOf(all.people.find((one) => one.person.toLowerCase().includes(email.toLowerCase())));
    return {
      target: `${answer.room.name}`, effect: `invite ${email}, who then ${level(privileges)}`, operation: "invite-send", input: { path: { project: id }, body: { email, privileges } }, done: `invited ${email}`,
      after: (made) => {
        const { invite: sent, error } = dict(made);
        if (!sent) fail("OVERLEAF_ERROR", `Overleaf sent no invitation: ${REFUSED[str(error)] ?? "the plan of the project's owner allows no more people with this role"}`, ["`--role view` is free on every plan"]);
        return { id: str(dict(sent)._id), role: level(dict(sent).privileges ?? privileges), state: "invited" };
      },
      whole: true, first: state(answer), noop: (before) => (before.state !== "not in the project" ? `${email} is there already: ${before.role}, ${before.state}` : undefined), check: `${BIN} share list ${id}`, help: [`Take it back: \`${BIN} share uninvite ${id} ${email}\``],
    };
  },
});
const uninvite = defineChange(api, {
  spec: { path: "share uninvite", summary: "Take an invitation back that nobody has accepted yet", positionals: [PROJECT, EMAIL], examples: [`${BIN} share uninvite "My paper" ada@example.org`] },
  plan: async (parsed) => {
    const { id, one, all, state } = await find(parsed.positionals[0], parsed.positionals[1] as string, invited, "open invitation for");
    return { target: `the invitation of ${one.person} to ${all.room.name}`, effect: "take it back", operation: "invite-revoke", input: { path: { project: id, invite: one.id } }, done: "took the invitation back", first: stateOf(one), sets: stateOf(undefined), read: state, check: `${BIN} share list ${id}` };
  },
});
const resend = defineChange(api, {
  noDiff: "it sends an e-mail; nothing on the page changes",
  spec: { path: "share resend", summary: "Send an invitation once more", positionals: [PROJECT, EMAIL], examples: [`${BIN} share resend "My paper" ada@example.org`] },
  plan: async (parsed) => {
    const { id, one, all } = await find(parsed.positionals[0], parsed.positionals[1] as string, invited, "open invitation for");
    return { target: `the invitation of ${one.person} to ${all.room.name}`, effect: "send the e-mail again", operation: "invite-again", input: { path: { project: id, invite: one.id } }, done: "sent the invitation again", check: `${BIN} share list ${id}` };
  },
});
const setRole = defineChange(api, {
  spec: { path: "share role", summary: "Change what a person may do in a project", positionals: [PROJECT, EMAIL], flags: [{ ...ROLE, required: true }], examples: [`${BIN} share role "My paper" ada@example.org --role view`] },
  plan: async (parsed) => {
    const wanted = role(flagString(parsed, "role"));
    const { id, one, all, state } = await find(parsed.positionals[0], parsed.positionals[1] as string, member, "member");
    return { target: `${one.person} in ${all.room.name}`, effect: `make it "${level(wanted)}"`, operation: "member-role", input: { path: { project: id, user: one.id }, body: { privilegeLevel: wanted } }, done: "changed the role", first: stateOf(one), sets: { role: level(wanted) }, read: state, noop: (before) => (before.role === level(wanted) ? "it is so already" : undefined), check: `${BIN} share list ${id}` };
  },
});
const remove = defineChange(api, {
  spec: { path: "share remove", summary: "Take a person out of a project", positionals: [PROJECT, EMAIL], examples: [`${BIN} share remove "My paper" ada@example.org`] },
  plan: async (parsed) => {
    const { id, one, all, state } = await find(parsed.positionals[0], parsed.positionals[1] as string, member, "member");
    return { target: `${one.person} in ${all.room.name}`, effect: "take the person out", operation: "member-remove", input: { path: { project: id, user: one.id } }, done: "took the person out", first: stateOf(one), sets: stateOf(undefined), read: state, check: `${BIN} share list ${id}` };
  },
});
const transfer = defineChange(api, {
  spec: { path: "share transfer", summary: "Make a member the owner of a project; you stay in it and can edit", positionals: [PROJECT, EMAIL], notes: ["Only the new owner can give it back"], examples: [`${BIN} share transfer "My paper" ada@example.org`] },
  plan: async (parsed) => {
    const { id, one, all, state } = await find(parsed.positionals[0], parsed.positionals[1] as string, member, "member");
    return { target: all.room.name, effect: `make ${one.person} its owner`, operation: "owner-change", input: { path: { project: id }, body: { user_id: one.id } }, done: `${one.person} is the owner now`, first: stateOf(one), sets: { role: "owner" }, read: state, check: `${BIN} share list ${id}` };
  },
});
const link = defineChange(api, {
  spec: { path: "share link", summary: "Turn the two links of a project on or off: one to edit, one to view", positionals: [PROJECT, { name: "state", desc: "on or off", required: true }], notes: ["Off: whoever came in over a link is out again; on again, the links are the same"], examples: [`${BIN} share link "My paper" on`] },
  plan: async (parsed) => {
    const [given = "", wish = ""] = parsed.positionals;
    if (wish !== "on" && wish !== "off") usage(`'${wish}' is neither on nor off`);
    const { id, answer } = await ofProject(given, sharing);
    const state = (one: Sharing): State => ({ link: one.link, edit: one.link === "on" ? (one.links?.edit ?? "-") : "-", view: one.link === "on" ? (one.links?.view ?? "-") : "-" });
    return { target: answer.room.name, effect: `turn its links ${wish}`, operation: "link-switch", input: { path: { project: id }, body: { publicAccessLevel: wish === "on" ? "tokenBased" : "private" } }, done: `turned the links ${wish}`, first: state(answer), sets: { link: wish }, read: async () => state(await sharing(id)), noop: (before) => (before.link === wish ? `they are ${wish} already` : undefined), check: `${BIN} share list ${id}`, help: [`Undo: \`${BIN} share link ${id} ${wish === "on" ? "off" : "on"}\``] };
  },
});

const ask = defineChange(api, {
  noDiff: "the request goes to the project's owner; the page shows nothing of it to you",
  spec: { path: "share ask", summary: "Ask the owner of a project to be allowed to edit or review it", positionals: [PROJECT], flags: [{ ...ROLE, default: "edit" }], notes: ["The owner gets an e-mail"], examples: [`${BIN} share ask "Their paper"`] },
  plan: async (parsed) => {
    const wanted = role(flagString(parsed, "role"));
    const room = await openRoom(parsed.positionals[0] ?? "");
    const id = str(room.project._id);
    return { target: `${room.name} of ${who(room.project.owner)}`, effect: `ask to be somebody who ${level(wanted)}`, operation: "access-ask", input: { path: { project: id }, body: { privilegeLevel: wanted } }, done: "asked the owner", check: `${BIN} projects view ${id}`, ...(room.level === "owner" ? { first: { role: "owner" }, noop: () => "it is your own project" } : {}) };
  },
});
const settle = (yes: boolean): Command =>
  defineChange(api, {
    spec: { path: yes ? "share grant" : "share decline", summary: yes ? "Grant a request for more rights in your project" : "Decline a request for more rights in your project", positionals: [PROJECT, EMAIL], flags: [...(yes ? [{ ...ROLE, default: "edit" }] : []), { name: "quiet", type: "boolean" as const, desc: "No e-mail to the person" }], examples: [`${BIN} share ${yes ? "grant" : "decline"} "My paper" ada@example.org`] },
    plan: async (parsed) => {
      const { id, one, all } = await find(parsed.positionals[0], parsed.positionals[1] as string, asks, "request of");
      const told = { notify: !flagBool(parsed, "quiet"), source: "share-modal" };
      const wanted = yes ? role(flagString(parsed, "role")) : "";
      return { target: `the request of ${one.person} in ${all.room.name}`, effect: yes ? `grant it: the person ${level(wanted)}` : "decline it", operation: yes ? "access-grant" : "access-decline", input: { path: { project: id, user: one.id }, body: yes ? { privilegeLevel: wanted, ...told } : told }, done: yes ? "granted it" : "declined it", first: { request: "open" }, sets: { request: "settled" }, read: async () => ({ request: (await sharing(id)).people.some((each) => asks(each) && each.id === one.id) ? "open" : "settled" }), check: `${BIN} share list ${id}` };
    },
  });
const accept = defineChange(api, {
  noDiff: "`overleaf-axi projects list` shows the project once you are in it",
  spec: { path: "share accept", summary: "Accept an invitation to somebody else's project", positionals: [{ name: "invitation", desc: "The address in the invitation's e-mail, or the one that `account notifications` prints", required: true }], examples: [`${BIN} share accept https://www.overleaf.com/project/<id>/invite/token/<token>`] },
  plan: async (parsed) => {
    const found = /project\/([0-9a-f]{24})\/invite\/token\/([\w-]+)/.exec(parsed.positionals[0] as string);
    if (!found) usage("that is no address of an invitation", ["It looks like https://www.overleaf.com/project/<id>/invite/token/<token>"]);
    const [, project = "", token = ""] = found as RegExpExecArray;
    return { target: projectName(project, "of somebody else"), effect: "join it", operation: "invite-accept", input: { path: { project, token } }, done: "joined the project", check: `${BIN} projects view ${project}`, help: [`Leave it again: \`${BIN} projects leave ${project}\``] };
  },
});

const share: Group = { name: "share", summary: "Who may open a project: people and their roles, invitations, links, requests, the owner", subcommands: { list, invite, uninvite, resend, role: setRole, remove, link, transfer, ask, grant: settle(true), decline: settle(false), accept }, fallback: "list" };
export default share;

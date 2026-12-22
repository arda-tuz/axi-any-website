import { dict, fail, flagBool, flagString, str, usage, type Command, type Parsed, type State } from "axi-site-kit";
import { defineChange, noWayBack, wayBack } from "../../change.ts";
import { called, shell } from "../../format.ts";
import { variables } from "../../graphql.ts";
import { settled } from "../../pace.ts";
import { handleOf, PERSON, readUser } from "../../person.ts";
import { site } from "../../site.ts";
import { api } from "./api.ts";
import { allMine, findList, LIST, naming, readList, type TheList } from "./one.ts";

/** Changing lists: make, edit and delete an own one, put people in and out, follow somebody else's. */
const BIN = "x-axi";
const NAME_MAX = 25;
const ABOUT_MAX = 100;

const length = (text: string): number => [...text].length;
function nameOf(given: string): string {
  const name = given.trim();
  if (!name || length(name) > NAME_MAX) usage(`a list's name has 1 to ${NAME_MAX} characters, this one ${length(name)}`);
  return name;
}
function aboutOf(given: string): string {
  const about = given.trim();
  if (length(about) > ABOUT_MAX) usage(`a list's description has at most ${ABOUT_MAX} characters, this one ${length(about)}`);
  return about;
}
async function ownList(parsed: Parsed, verb: string): Promise<TheList> {
  const list = await readList(parsed.positionals[0] ?? "");
  if (!list.own) usage(`${naming(list)} is not yours: only its owner can ${verb} it`);
  return list;
}
const state = (list: TheList | undefined): State => (list ? { name: list.name, about: list.about || "-", visibility: list.visibility } : {});
const PUBLIC = { name: "public", type: "boolean", desc: "Everybody can find, read and follow it, and X tells the people you put into it" } as const;

export const create = defineChange(api, {
  spec: {
    path: "lists create",
    summary: "Create a list: private, unless --public is given",
    positionals: [{ name: "name", desc: `Its name, at most ${NAME_MAX} characters`, required: true }],
    flags: [{ name: "about", type: "string", value: "<text>", desc: `Its description, at most ${ABOUT_MAX} characters` }, PUBLIC],
    notes: ["Nobody but you sees a private list, not even the people in it. X's own page makes a list public unless its switch is turned"],
    examples: [`${BIN} lists create "Space people"`, `${BIN} lists create "Space people" --about "Agencies and astronauts" --public`],
  },
  plan: async (parsed) => {
    const name = nameOf(parsed.positionals[0] ?? "");
    const about = aboutOf(flagString(parsed, "about") ?? "");
    const isPrivate = !flagBool(parsed, "public");
    const there = (await allMine()).find((list) => list.name === name);
    let id = "";
    return {
      target: "your lists",
      effect: `create the ${isPrivate ? "private" : "public"} list ${name}`,
      operation: "lists-create",
      input: { body: variables("ListCreate", { name, description: about || null, isPrivate }) },
      done: `created the list ${name}`,
      sets: { name, visibility: isPrivate ? "private" : "public" },
      first: there ? ({ id: there.id } as State) : {},
      noop: () => (there ? `you have a list ${name} already, id ${there.id}` : undefined),
      // The answer names the new list; only a read proves that it exists.
      after: (answer) => void (id = str(dict(dict(answer).list_create_v2).rest_id)),
      // `settle` cannot tell that a new item is not there yet, so the waiting is done here.
      read: async () => {
        const made = id ? await settled(() => findList(id), (list) => list !== undefined) : undefined;
        return made ? { id, ...state(made) } : {};
      },
      check: `${BIN} lists`,
      help: [`Run \`${BIN} lists add ${shell(name)} <@name>\` to put somebody into it`, `Undo: \`${BIN} lists delete ${shell(name)}\``],
    };
  },
});

export const edit = defineChange(api, {
  spec: {
    path: "lists edit",
    summary: "Change the name, the description or the visibility of an own list; what you do not name stays",
    positionals: [LIST],
    flags: [
      { name: "name", type: "string", value: "<text>", desc: `The new name, at most ${NAME_MAX} characters` },
      { name: "about", type: "string", value: "<text>", desc: `The new description, at most ${ABOUT_MAX} characters; "" removes it` },
      PUBLIC,
      { name: "private", type: "boolean", desc: "Only you see it" },
    ],
    notes: ["The banner picture stays as it is; it is changed on the page only"],
    examples: [`${BIN} lists edit "Space people" --name "Space"`, `${BIN} lists edit 1000000000000000001 --private`],
  },
  plan: async (parsed) => {
    const [name, about, open, closed] = [flagString(parsed, "name"), flagString(parsed, "about"), flagBool(parsed, "public"), flagBool(parsed, "private")];
    if (open && closed) usage("a list is either --public or --private");
    if (name === undefined && about === undefined && !open && !closed) usage("nothing to change: give --name, --about, --public or --private");
    const [newName, newAbout] = [name === undefined ? undefined : nameOf(name), about === undefined ? undefined : aboutOf(about)];
    const list = await ownList(parsed, "edit");
    // X replaces the whole object, so what stays is sent as well.
    const wanted: TheList = { ...list, name: newName ?? list.name, about: newAbout ?? list.about, visibility: open ? "public" : closed ? "private" : list.visibility };
    const same = (now: TheList | undefined): boolean => JSON.stringify(state(now)) === JSON.stringify(state(wanted));
    return {
      target: naming(list),
      effect: `make it ${JSON.stringify(state(wanted))}`,
      operation: "lists-update",
      input: { body: variables("listEditSlotUpdateMutation", { listId: list.id, name: wanted.name, description: wanted.about || null, isPrivate: wanted.visibility === "private" }) },
      done: `changed the list ${wanted.name}`,
      sets: state(wanted),
      first: state(list),
      noop: () => (same(list) ? "the list is like that already" : undefined),
      read: async () => state(await findList(list.id)),
      settle: true,
      check: `${BIN} lists read ${list.id}`,
      help: [`Run \`${BIN} lists read ${list.id}\` for its posts`],
    };
  },
});

export const remove = defineChange(api, {
  spec: {
    path: "lists delete",
    summary: "Delete an own list for good",
    positionals: [LIST],
    notes: ["There is no undo. The people in it are not told; a followed list of somebody else is unfollowed instead: `lists unfollow`"],
    examples: [`${BIN} lists delete "Space people" --dry-run`, `${BIN} lists delete 1000000000000000001`],
  },
  plan: async (parsed) => {
    const list = await ownList(parsed, "delete");
    const what = `${naming(list)} with ${list.members} members and ${list.followers} followers`;
    return {
      target: what,
      effect: "delete it for good",
      undo: noWayBack("X keeps nothing of a deleted list"),
      operation: "lists-delete",
      input: { body: variables("listEditSlotDeleteMutation", { listId: list.id }) },
      done: `deleted the list ${list.name}`,
      first: { list: list.name },
      sets: { list: "gone" },
      read: async () => ({ list: (await findList(list.id))?.name ?? "gone" }),
      settle: true,
      check: `${BIN} lists`,
    };
  },
});

/** The page asks for five accounts at once; the same one five times is one answer. */
async function holds(listId: string, userId: string): Promise<boolean> {
  const answer = dict(await api.call("lists-holds", { body: variables("listMembersSuggestedSlotSearchMembershipQuery", { listId, u0: userId, u1: userId, u2: userId, u3: userId, u4: userId }) }));
  return dict(answer.list_by_rest_id_v2).m0 === true;
}
const REFUSED: Record<string, string> = { MaxMembersExceeded: "a list holds 5,000 accounts at most" };
const membership = (on: boolean): Command =>
  defineChange(api, {
    spec: {
      path: on ? "lists add" : "lists take-out",
      summary: on ? "Put a person into an own list" : "Take a person out of an own list",
      positionals: [LIST, PERSON],
      notes: [on ? "X tells the person when the list is public. Of a private list nobody learns" : "The person is not told"],
      examples: [`${BIN} lists ${on ? "add" : "take-out"} "Space people" @sample_agency`],
    },
    plan: async (parsed) => {
      const [list, user] = await Promise.all([ownList(parsed, on ? "add people to" : "take people out of"), handleOf(parsed.positionals[1] ?? "").then(readUser)]);
      const id = str(user.rest_id);
      const state = (inside: boolean): State => ({ in_the_list: inside ? "yes" : "no" });
      const before = await holds(list.id, id);
      const who = called(user);
      return {
        target: naming(list),
        effect: on ? `put ${who} into it` : `take ${who} out of it`,
        operation: on ? "lists-add" : "lists-take-out",
        input: { body: variables(on ? "ListMemberAdd" : "setListMembershipRemoveMutation", { listId: list.id, userId: id }) },
        done: on ? `put ${who} into the list` : `took ${who} out of the list`,
        first: state(before),
        noop: () => (before === on ? `${who} is ${on ? "in the list already" : "not in the list"}` : undefined),
        // A refusal comes with status 200.
        after: (answer) => {
          const reason = str(dict(dict(answer).list_member_add_v4).add_list_member_invalid_request_reason);
          if (reason) fail(site.errorCode, `X did not put ${who} into the list: ${REFUSED[reason] ?? reason}`, ["Nothing was changed"]);
          return undefined;
        },
        read: async () => state(await holds(list.id, id)),
        settle: true,
        check: `${BIN} lists members ${list.id}`,
        help: [`Undo: \`${BIN} lists ${on ? "take-out" : "add"} ${list.id} ${parsed.positionals[1]}\``],
      };
    },
  });
export const add = membership(true);
export const takeOut = membership(false);

const followBack = (on: boolean, list: string): string => (on ? wayBack(`${BIN} lists unfollow ${list}`, "the list, its button 'Following', 'Unfollow List'") : wayBack(`${BIN} lists follow ${list}`, "the list, 'Follow List'"));
const following = (on: boolean): Command =>
  defineChange(api, {
    spec: { path: on ? "lists follow" : "lists unfollow", summary: on ? "Follow a list of somebody else" : "Stop following a list", positionals: [LIST], notes: [on ? "The list's owner is told. To read a list there is no need to follow it" : "The list's owner is not told", `Undo: ${followBack(on, "<list>")}`], examples: [`${BIN} lists ${on ? "follow" : "unfollow"} 1000000000000000001`] },
    plan: async (parsed) => {
      const list = await readList(parsed.positionals[0] ?? "");
      if (list.own) usage(`${naming(list)} is your own: it stands among your lists without following it`);
      const state = (now: TheList | undefined): State => ({ following: now?.following ? "yes" : "no" });
      return {
        target: naming(list),
        effect: on ? "follow it" : "stop following it",
        operation: on ? "lists-follow" : "lists-unfollow",
        input: { body: variables(on ? "followListButtonSubscribeMutation" : "followListButtonUnsubscribeMutation", { listId: list.id }) },
        done: `${on ? "followed" : "unfollowed"} the list ${list.name}`,
        first: state(list),
        noop: () => (list.following === on ? `you ${on ? "follow it already" : "do not follow it"}` : undefined),
        read: async () => state(await findList(list.id)),
        settle: true,
        check: `${BIN} lists read ${list.id}`,
        undo: followBack(on, list.id),
      };
    },
  });
export const follow = following(true);
export const unfollow = following(false);

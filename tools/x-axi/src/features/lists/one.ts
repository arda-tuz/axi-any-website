import { dict, fail, num, str, type Dict, type Output } from "axi-site-kit";
import { decode, handle, userOf } from "../../format.ts";
import { variables } from "../../graphql.ts";
import { pick } from "../../names.ts";
import { myself } from "../../person.ts";
import { entriesIn, type Timeline } from "../../timeline.ts";
import { walk } from "../../walk.ts";
import { api } from "./api.ts";

/** One list: how a command names it, what it is, and how it looks in a list of lists. */
const BIN = "x-axi";
export const LIST = { name: "list", desc: "The list's id, its link, or the name of a list you made or follow", required: true };

export interface ListItem {
  id: string;
  name: string;
  list: Dict;
}
/** The lists on a page. X's suggestions stand on the page of the own lists, in a group of their own. */
export const listsIn = (page: Timeline): ListItem[] =>
  entriesIn(page).flatMap(({ entry, group }) => {
    const list = dict(entry.content.list);
    return entry.type === "TimelineTwitterList" && !entry.promoted && !group.startsWith("list-to-follow") && str(list.rest_id) ? [{ id: str(list.rest_id), name: decode(str(list.name)), list }] : [];
  });

/** `37 members`, `2.2K followers including @somebody`: X gives these numbers rounded, as words, and says nothing instead of 0. */
const counted = (text: unknown): string => (str(text) ? (/^[\d.,]+[KMB]?/.exec(str(text))?.[0] ?? "-") : "0");
const visibility = (value: unknown): string => str(value).toLowerCase() || "-";

export function listRow({ id, name, list }: ListItem, me: string): Output {
  const owner = userOf(list.owner_results);
  // X gives no id of the owner here, and says of an own list that it is followed.
  const own = handle(owner).toLowerCase() === `@${me.toLowerCase()}`;
  return {
    id,
    name,
    by: handle(owner),
    visibility: visibility(list.accessibility),
    members: counted(list.members_context),
    followers: counted(list.followers_context),
    you: [own ? "your own" : list.following === true ? "following" : "", list.pinning === true ? "pinned to Home" : ""].filter(Boolean).join(", ") || "-",
  };
}

/** Every list the owner made or follows. */
export const mine = (cursor: string | null): Promise<unknown> => api.call("lists-mine", { body: variables("listsManagementQuery", { count: 40, cursor }) });
export const allMine = async (): Promise<ListItem[]> => (await walk({ list: "lists", limit: undefined, after: undefined, all: true, toTheEnd: true, items: listsIn, ask: mine })).rows;

export interface TheList {
  id: string;
  name: string;
  about: string;
  visibility: string;
  members: number;
  followers: number;
  following: boolean;
  owner: Dict;
  own: boolean;
}
/** Undefined: X answers for a list that does not exist, and for a private one of somebody else, with its id alone. */
export async function findList(id: string): Promise<TheList | undefined> {
  const list = dict(dict(await api.call("lists-one", { body: variables("ListByIdQuery", { listId: id }) })).list_by_rest_id_v2);
  if (!str(list.name)) return undefined;
  const owner = userOf(list.owner_results);
  return { id: str(list.rest_id), name: decode(str(list.name)), about: decode(str(list.description)), visibility: visibility(list.mode), members: num(list.member_count), followers: num(list.subscriber_count), following: list.following === true, owner, own: str(owner.rest_id) === (await myself()).id };
}
export const noList = (id: string): never => fail("NOT_FOUND", `there is no list ${id}, or it is a private one of somebody else`, [`Run \`${BIN} lists\` for your own, \`${BIN} lists find <words>\` for others`]);

/** From an id, a link, or the name of an own or followed list to its id. */
export async function listId(given: string): Promise<string> {
  const id = /^(?:.*\/lists\/)?(\d{5,25})(?:$|[/?#])/.exec(given.trim())?.[1];
  return id ?? pick(await allMine(), given, "list", `${BIN} lists`).id;
}
export async function readList(given: string): Promise<TheList> {
  const id = await listId(given);
  return (await findList(id)) ?? noList(id);
}
export const listUrl = (id: string): string => `https://x.com/i/lists/${id}`;
export const described = (list: TheList): Output => ({ id: list.id, name: list.name, url: listUrl(list.id), ...(list.about ? { about: list.about } : {}), by: list.own ? `${handle(list.owner)} (you)` : handle(list.owner), visibility: list.visibility, members: list.members, followers: list.followers, ...(list.own ? {} : { you_follow_it: list.following ? "yes" : "no" }) });
export const naming = (list: TheList): string => `list ${list.name} (id ${list.id}, ${list.visibility}, by ${handle(list.owner)})`;

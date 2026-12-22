import { dict, fail, str, type Dict } from "axi-site-kit";
import { api } from "./api.ts";
import { authorOf, handle } from "./format.ts";
import { variables } from "./graphql.ts";
import { person } from "./names.ts";
import { site } from "./site.ts";

/** The person a command names: from what the caller typed to the handle and the profile. */

export const PERSON = { name: "person", desc: "@name, a profile link, id:<number>, or `me` for your own account", required: true };

export const unknownPerson = (given: string, why = ""): never =>
  fail("NOT_FOUND", why ? `X does not show ${given}: ${why}` : `there is no account ${given} on X`, ["A handle is the name in the profile's address: https://x.com/<name>. A display name is not a handle"]);

/** The signed-in account, from the stored session. */
export const myself = async (): Promise<{ name: string; id?: string }> => api.client().user ?? (await site.hooks.whoami(api.client()));

/** The handle of the person a command names: `me` is the owner's own account, `id:<number>` is looked up. */
export async function handleOf(given: string): Promise<string> {
  if (given.trim().toLowerCase() === "me") return (await myself()).name;
  const who = person(given);
  if ("screenName" in who) return who.screenName;
  const answer = dict(await api.call("person-id", { body: variables("userIdRedirectQuery", { userId: who.userId }) }));
  return str(dict(dict(dict(answer.user_result_by_rest_id).result).core).screen_name) || unknownPerson(`with the id ${who.userId}`);
}

/** The words X puts in the place of a profile that it does not show. */
export const withheldPerson = (user: Dict): string => str(dict(user.unavailable_message).text) || str(dict(user.unavailable_header).text) || str(user.unavailable_reason).toLowerCase() || "the account is suspended or withheld";

export async function readUser(name: string): Promise<Dict> {
  const answer = dict(await api.call("person-profile", { body: variables("UserByScreenName", { screenName: name, withIdentity: true }) }));
  const user = dict(dict(answer.user_result_by_screen_name).result);
  if (user.__typename === "UserUnavailable") return unknownPerson(`@${name}`, withheldPerson(user));
  return str(user.rest_id) ? user : unknownPerson(`@${name}`);
}

/** Whether the signed-in account wrote this post. */
export const isMine = async (post: Dict): Promise<boolean> => str(dict(authorOf(post).core).screen_name).toLowerCase() === (await myself()).name.toLowerCase();

/** An account in a block: X gives nothing of it, in its tabs and in the search, and does not say why. */
export function whyNothing(user: Dict): string[] {
  const { blocking, blocked_by } = dict(user.relationship_perspectives);
  const at = handle(user);
  return [...(blocking === true ? [`you blocked ${at}: while that stands, X can leave out its posts`] : []), ...(blocked_by === true ? [`${at} blocked you: X does not show you its posts`] : [])];
}

import { dict, dicts, num, str, type Dict, type Output } from "axi-site-kit";
import { called, decode, userOf, when } from "../../format.ts";
import { communityId as idIn, communityUrl, findCommunity as findIn, noCommunity, ownCommunities, type CommunityItem, type TheCommunity } from "../../community.ts";
import { api } from "./api.ts";

/** One community: how a command names it, what it is, and what the owner may do there. */
const BIN = "x-axi";
export const COMMUNITY = { name: "community", desc: "The community's id, its link, or the name of one you are a member of", required: true };
export const communityRow = ({ id, name, community }: CommunityItem): Output => ({
  id,
  name,
  topic: topicOf(community),
  members: num(community.member_count),
  marks: [community.is_pinned === true ? "pinned to Home" : "", community.is_nsfw === true ? "adult content" : ""].filter(Boolean).join(", ") || "-",
});
const topicOf = (community: Dict): string => str(dict(community.primary_community_topic).topic_name) || "-";

const askOne = (input: { body: Dict }): Promise<unknown> => api.call("communities-one", input);
const askMine = (input: { body: Dict }): Promise<unknown> => api.call("communities-mine", input);
export const mine = (cursor: string | null): Promise<unknown> => ownCommunities(askMine, cursor);
export const findCommunity = (id: string): Promise<TheCommunity | undefined> => findIn(askOne, id);
export const communityId = (given: string): Promise<string> => idIn(askMine, given);
export async function readCommunity(given: string): Promise<TheCommunity> {
  const id = await communityId(given);
  return (await findCommunity(id)) ?? noCommunity(id);
}

const ROLES: Record<string, string> = { NonMember: "not a member", Member: "member", Moderator: "moderator", Admin: "admin" };
/** Where the owner stands: `member`, `not a member`, `asked to join`. */
export const standing = ({ role, noJoin }: TheCommunity): string => (role === "NonMember" && noJoin === "ViewerRequestPending" ? "asked to join, not answered yet" : (ROLES[role] ?? role));

/** X's reasons, in the words of its page. A reason that is not here is printed as X gives it. */
export const WHY: Record<string, string> = {
  ViewerIsRemoved: "a moderator removed you from it, and you cannot join again",
  ViewerNotInvited: "only invited accounts can join",
  ViewerIsProtected: "accounts with protected posts cannot join",
  ViewerIsUnderage: "X says your account is too young for it",
  ViewerIsSoleAdmin: "you are its only admin",
  ViewerNotMember: "you are not a member",
};
const POLICIES: Record<string, string> = { Open: "open: everybody can join at once", SuperFollowRequired: "for subscribers of its creator", RestrictedJoinRequestsDisabled: "closed: nobody can ask to join", RestrictedJoinRequestsRequireAdminApproval: "on request: an admin decides", RestrictedJoinRequestsRequireModeratorApproval: "on request: a moderator decides" };
const toJoin = (one: TheCommunity): string => {
  if (one.role !== "NonMember") return "-";
  if (!one.noJoin) return `you can join: \`${BIN} communities join ${one.id}\``;
  if (one.noJoin === "ViewerRequestRequired") return `you can ask to be let in: \`${BIN} communities join ${one.id} --answer "<text>"\``;
  if (one.noJoin === "ViewerRequestPending") return "you have asked; a moderator decides";
  return `you cannot join: ${one.noJoinSaid || WHY[one.noJoin] || one.noJoin}`;
};

/** In short, above its posts; `whole` is everything the page says about it. */
export const described = (one: TheCommunity): Output => ({ id: one.id, name: one.name, url: communityUrl(one.id), members: num(one.community.member_count), you: standing(one) });
export function whole(one: TheCommunity): Output {
  const { community } = one;
  const rules = dicts(community.rules).map((rule, i) => `${i + 1}. ${decode(str(rule.name))}`);
  const removed = decode(str(dict(dict(dict(community.viewer_relationship).moderation_state).rule).name));
  const policy = str(community.join_policy);
  return {
    ...described(one),
    about: decode(str(community.description)) || "-",
    topic: topicOf(community),
    created: when(community.created_at),
    by: called(userOf(community.creator_results)),
    ...(community.is_nsfw === true ? { adult_content: "yes" } : {}),
    joining: POLICIES[policy] ?? policy,
    ...(str(community.question) ? { question_to_who_asks: decode(str(community.question)) } : {}),
    ...(one.role === "NonMember" ? { you_and_joining: toJoin(one) } : {}),
    ...(removed ? { removed_for_breaking: removed } : {}),
    pinned_to_home: community.is_pinned === true ? "yes" : "no",
    rules: rules.length ? rules : "none",
  };
}
export const naming = (one: TheCommunity): string => `community ${one.name} (id ${one.id}, ${num(one.community.member_count)} members)`;

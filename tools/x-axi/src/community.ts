import { dict, fail, str, type Dict } from "axi-site-kit";
import { decode } from "./format.ts";
import { variables } from "./graphql.ts";
import { pick } from "./names.ts";
import { entriesIn, type Timeline } from "./timeline.ts";
import { walk } from "./walk.ts";

/** One community: how a command names it, and what the owner may do there. Each group declares the operations for itself and hands its calls in. */
const BIN = "x-axi";
type Ask = (input: { body: Dict }) => Promise<unknown>;
export const communityUrl = (id: string): string => `https://x.com/i/communities/${id}`;


export interface CommunityItem {
  id: string;
  name: string;
  community: Dict;
}
export const itemOf = (holder: unknown): CommunityItem[] => {
  const community = dict(dict(holder).result);
  return str(community.rest_id) ? [{ id: str(community.rest_id), name: decode(str(community.name)), community }] : [];
};
export const communitiesIn = (page: Timeline): CommunityItem[] => entriesIn(page).flatMap(({ entry }) => (entry.type === "TimelineCommunity" && !entry.promoted ? itemOf(entry.content.community_results) : []));

export interface TheCommunity {
  id: string;
  name: string;
  community: Dict;
  /** X's word: `NonMember`, `Member`, `Moderator`, `Admin`. */
  role: string;
  /** Why joining is not possible at once, in X's word: `ViewerRequestRequired`, `ViewerRequestPending`, ... Empty: it is. */
  noJoin: string;
  /** X's own sentence for it, when it gives one. */
  noJoinSaid: string;
  /** Why leaving is not possible: `ViewerNotMember`, `ViewerIsSoleAdmin`. */
  noLeave: string;
}
/** X's CommunityByRestId. */
export async function findCommunity(ask: Ask, id: string): Promise<TheCommunity | undefined> {
  const community = dict(dict(dict(await ask({ body: variables("CommunityByRestId", { communityId: id }) })).community_results_by_rest_id).result);
  if (!str(community.rest_id)) return undefined;
  const actions = dict(community.actions);
  const blocked = (action: Dict): string => (str(action.__typename).endsWith("Unavailable") ? str(action.reason) || "Unavailable" : "");
  return { id: str(community.rest_id), name: decode(str(community.name)), community, role: str(dict(community.viewer_relationship).role) || "NonMember", noJoin: blocked(dict(actions.join_action_result)), noJoinSaid: str(dict(actions.join_action_result).message), noLeave: blocked(dict(actions.leave_action_result)) };
}
export const noCommunity = (id: string): never => fail("NOT_FOUND", `there is no community ${id}`, [`Run \`${BIN} communities\` for your own, \`${BIN} communities find <words>\` for others`]);

/** Every community the owner is a member of: X's communitiesMembershipsQuery. */
export const ownCommunities = (ask: Ask, cursor: string | null): Promise<unknown> => ask({ body: variables("communitiesMembershipsQuery", { count: 20, cursor }) });
/** From an id, a link, or the name of an own community to its id. */
export async function communityId(ask: Ask, given: string): Promise<string> {
  const id = /^(?:.*\/communities\/)?(\d{5,25})(?:$|[/?#])/.exec(given.trim())?.[1];
  if (id) return id;
  const own = await walk({ list: "communities", limit: undefined, after: undefined, all: true, toTheEnd: true, items: communitiesIn, ask: (cursor) => ownCommunities(ask, cursor) });
  return pick(own.rows, given, "community of yours", `${BIN} communities`).id;
}

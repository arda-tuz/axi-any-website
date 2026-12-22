import { dict, str, type Dict, type Output } from "axi-site-kit";
import { userRow } from "./format.ts";
import { entriesIn, type Timeline } from "./timeline.ts";

/** A list of people as every command prints it: followers, members of a list, results of a search. */
export interface PersonRow {
  id: string;
  /** Absent: X names the account but does not show it (suspended, withheld). It keeps its place. */
  user?: Dict | undefined;
  /** X's word for why it does not show the account: `Suspended`. */
  why: string;
  /** What X writes above the name: `Followed by Sample Friend and 2 others`. */
  context: string;
}

export const peopleIn = (page: Timeline): PersonRow[] =>
  entriesIn(page).flatMap(({ entry }) => {
    if (entry.type !== "TimelineUser" || entry.promoted) return [];
    const holder = dict(entry.content.user_results);
    const user = dict(holder.result);
    const shown = str(user.rest_id) !== "" && user.__typename !== "UserUnavailable";
    const id = str(user.rest_id) || str(holder.rest_id) || (/(\d+)$/.exec(entry.id)?.[1] ?? "");
    return id ? [{ id, user: shown ? user : undefined, why: str(user.unavailable_reason).replace(/^NoReason$/i, "").toLowerCase(), context: str(dict(entry.content.social_context).text) }] : [];
  });

/** One row; `context` only where the list has one. */
function personLine({ id, user, why, context }: PersonRow, withContext: boolean): Output {
  const row = user ? userRow(user) : { user: `id:${id}`, name: `(X does not show this account: ${why || "suspended or withheld"})`, bio: "-", verified: "-", you: "-" };
  return { ...row, ...(withContext ? { context: context || "-" } : {}) };
}
/** Some lists of X have a number of followers for some accounts only: then every row gets the column. */
export function personLines(rows: PersonRow[]): Output[] {
  const context = rows.some((row) => row.context);
  const lines = rows.map((row) => personLine(row, context) as Record<string, unknown>);
  if (!lines.some((line) => "followers" in line)) return lines as Output[];
  return lines.map(({ user, name, bio, followers = "-", ...rest }) => ({ user, name, bio, followers, ...rest })) as Output[];
}
/** How many rows of a list are accounts that X does not show; left out when there are none. */
export const notShown = (rows: PersonRow[]): { not_shown?: number } => {
  const n = rows.filter((row) => !row.user).length;
  return n ? { not_shown: n } : {};
};

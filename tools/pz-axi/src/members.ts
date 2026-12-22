import { dicts, str, strings, type Dict } from "axi-site-kit";
import { api } from "./api.ts";

/** The members of a class, as the site answers them (`network.get_all_users`) and Manage Class lists them. */

export interface Member {
  id: string;
  /** The name as the site keeps it ("First Last"); empty until the account is activated. */
  name: string;
  /** The site's email field: every address of the account, "a, b". */
  email: string;
  /** The addresses one by one; the page lists the first. */
  addresses: string[];
  /** "student", "professor", "ta", ... */
  role: string;
  /** The ids of the groups the member is in. */
  sections: string[];
}

/** The members the page lists, in the site's order: every user of an answer but those marked `us` (Piazza's own). */
export const membersOf = (answer: unknown): Member[] =>
  dicts(answer)
    .filter((one: Dict) => one.us !== true)
    .map((one: Dict) => ({
      id: str(one.id),
      name: str(one.name),
      email: str(one.email),
      addresses: str(one.email).split(/,\s*/).map((a) => a.trim()).filter(Boolean),
      role: str(one.role),
      sections: strings(one.class_sections),
    }));

export const members = async (nid: string): Promise<Member[]> => membersOf(await api.call("class-members", { body: { nid } }));

export const isStudent = (m: Pick<Member, "role">): boolean => m.role === "student";

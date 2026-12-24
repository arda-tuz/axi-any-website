import { at, dict, dicts, fail, list, str, usage, type Dict } from "axi-site-kit";
import { parseRef, short } from "../../ids.ts";
import { record } from "../../records.ts";
import { currentWorkspace } from "../../workspace.ts";
import { api } from "./api.ts";
import { plain, same } from "../../names.ts";

export interface Team {
  id: string;
  name: string;
  /** `Joined`, `UnjoinedActive` or `Archived`. */
  type: string;
  role: string;
  access: string;
  edited: unknown;
  about: string;
  pages: string[];
}

/** Every teamspace this account can see, the joined ones first, as the site orders them. */
export async function teamspaces(): Promise<Team[]> {
  const answer = dict(await api.call("teams", { body: { spaceId: (await currentWorkspace()).id, teamTypes: ["Joined", "UnjoinedActive", "Archived"], includeMembershipSummary: false } }));
  return dicts(answer.teams).map((team: Dict) => {
    const held = record(answer.recordMap, "team", str(team.id));
    return { id: str(team.id), name: str(team.title, str(held?.name)), type: str(team.type), role: str(team.teamRole), access: str(team.accessLevel), edited: team.lastEditedTime, about: str(held?.description), pages: list(at(held, "team_pages")).map(String) };
  });
}

/** A teamspace by its id, link (`teamspace://`) or name. */
export async function teamspace(text: string): Promise<Team> {
  const all = await teamspaces();
  const id = parseRef(text.replace(/^teamspace:\/\//, ""))?.id;
  const hits = id ? all.filter((team) => team.id === id) : all.filter((team) => same(team.name, text));
  const near = hits.length || id ? hits : all.filter((team) => plain(team.name).includes(plain(text)));
  if (near.length === 1) return near[0] as Team;
  const rows = (near.length ? near : all).map((team) => `${short(team.id)}  ${team.name}`);
  if (near.length) usage(`${near.length} teamspaces fit '${text}': name one by its id`, rows);
  return fail("NOT_FOUND", `no teamspace is called '${text}'`, rows.length ? rows : ["This workspace has no teamspace"]);
}

export const teamspaceId = async (text: string): Promise<string> => (await teamspace(text)).id;

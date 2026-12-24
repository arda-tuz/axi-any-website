import { dicts, str, usage } from "axi-site-kit";
import { parseRef, short } from "../../ids.ts";
import { toolAnswer } from "../../tools.ts";
import { api } from "./api.ts";
import { same } from "../../names.ts";

export interface Named {
  id: string;
  name: string;
}

/** The group or teamspace a word names: its id or its exact name. An unknown one is an error that lists the nearest. */
function pick(text: string, all: Named[], what: string, list: string): string {
  const hits = all.filter((one) => same(one.name, text));
  if (hits.length === 1) return (hits[0] as Named).id;
  return usage(hits.length ? `${hits.length} ${what}s are called '${text}'` : `no ${what} is called '${text}'`, [...(hits.length ? hits : all).slice(0, 12).map((one) => `${short(one.id)}  ${one.name}`), `Run \`${list}\` for all of them`]);
}

/** What a search for the word finds, or everything there is, to name in the error. */
const near = async (like: (query?: string) => Promise<Named[]>, text: string): Promise<Named[]> => {
  const found = await like(text);
  return found.length ? found : like();
};

export const groupsLike = async (query?: string): Promise<Named[]> => dicts(toolAnswer(await api.call("share-groups", { body: query ? { query } : {} })).results).map((one) => ({ id: str(one.id).replace(/^space_permission_group-/, ""), name: str(one.name) }));

export async function groupId(text: string): Promise<string> {
  const ref = parseRef(text.replace(/^space_permission_group-/, ""));
  return ref ? ref.id : pick(text, await near(groupsLike, text), "group", "notion-axi people groups");
}

export async function teamsLike(query?: string): Promise<Array<Named & { joined: boolean; role: string }>> {
  const answer = toolAnswer(await api.call("share-teams", { body: query ? { query } : {} }));
  return (["joinedTeams", "otherTeams"] as const).flatMap((kind) => dicts(answer[kind]).map((one) => ({ id: str(one.id), name: str(one.name), joined: kind === "joinedTeams", role: str(one.role) })));
}

export async function teamId(text: string): Promise<string> {
  const ref = parseRef(text);
  return ref ? ref.id : pick(text, await near(teamsLike, text), "teamspace", "notion-axi people teams");
}

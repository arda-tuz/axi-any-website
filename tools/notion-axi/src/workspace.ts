import { at, dict, fail, list, savedDefault, saveDefault, str, type Dict } from "axi-site-kit";
import { api } from "./api.ts";
import { record } from "./records.ts";
import { site } from "./site.ts";

export interface Workspace {
  id: string;
  name: string;
  /** The record of the workspace, and this account's own part of it (`space_view`: its favorites, notifications, sidebar). */
  space: Dict;
  view: Dict;
}

export async function currentUser(): Promise<{ id: string; name: string }> {
  const kept = api.client().user;
  if (kept?.id) return { id: kept.id, name: kept.name };
  const me = dict(await api.call("me"));
  return { id: str(me.user_id), name: str(me.user_name) };
}

/** Every workspace this account can open, in the order of the page's own switcher. */
export async function workspaces(): Promise<Workspace[]> {
  const [answer, user] = await Promise.all([api.call("spaces", { body: {} }).then(dict), currentUser()]);
  const map = answer[user.id];
  const root = record(map, "user_root", user.id);
  return list(root?.space_view_pointers).map((pointer) => {
    const id = str(at(pointer, "spaceId"));
    const space = record(map, "space", id) ?? {};
    return { id, name: str(space.name, "(no name)"), space, view: record(map, "space_view", str(at(pointer, "id"))) ?? {} };
  });
}

let current: Promise<{ id: string; name: string }> | undefined;

/** The workspace commands work in: the one `workspace use` chose, else the first one of the account, which is then remembered. */
export function currentWorkspace(): Promise<{ id: string; name: string }> {
  return (current ??= (async () => {
    const chosen = savedDefault(site, "workspace");
    if (chosen) return { id: chosen.value, name: chosen.label ?? chosen.value };
    const first = (await workspaces())[0] ?? fail("NOT_FOUND", "this account has no workspace");
    saveDefault(site, "workspace", first.id, first.name);
    return { id: first.id, name: first.name };
  })());
}

import { at, dict, dicts, isDict, list, str, type Dict } from "axi-site-kit";
import { readRecord, readRecords, record, time, titleOf } from "../../records.ts";
import { short } from "../../ids.ts";
import { users } from "../../props.ts";
import { currentWorkspace } from "../../workspace.ts";
import { api } from "./api.ts";

/** What a role lets a person do, in the words of the share window, and the page's own word for it. */
export const CAN = { view: "reader", comment: "comment_only", "edit-content": "content_only_editor", edit: "read_and_write", full: "editor" } as const;
export type Can = keyof typeof CAN;
export const CANS = Object.keys(CAN) as Can[];

/** A connection has single abilities instead of a role. */
export const canOf = (role: unknown): string => {
  if (isDict(role)) return Object.entries(role).filter(([, on]) => on).map(([name]) => name.replace(/_/g, " ")).join(", ");
  return CANS.find((can) => CAN[can] === role) ?? (role === "none" || role === undefined ? "nothing" : String(role));
};

export const itemsOf = (one: Dict | undefined): Dict[] => dicts(one?.permissions);
export const publicOf = (one: Dict | undefined): Dict | undefined => itemsOf(one).find((item) => item.type === "public_permission");
export const restricted = (one: Dict | undefined): boolean => itemsOf(one).some((item) => item.type === "restricted_permission");

/** Whom an item is about: two items with the same key are about the same one, and the nearer one counts. */
export const keyOf = (item: Dict): string => `${str(item.type)} ${str(item.user_id, str(item.group_id, str(item.team_id, str(item.bot_id, str(item.domain)))))}`;

export interface Level {
  id: string;
  table: string;
  title: string;
  record: Dict;
}

/** The page and everything above it up to the workspace or a teamspace, nearest first. One request brings them all; it may be some seconds old, so the page itself is read anew beside it. */
export async function levels(id: string): Promise<Level[]> {
  const [answer, fresh] = await Promise.all([api.call("share-tree", { body: { page: { id }, limit: 1, cursor: { stack: [] }, verticalColumns: false } }).then(dict), readRecord("block", id)]);
  const map = answer.recordMap;
  const all: Level[] = [];
  let table = "block";
  let at_ = id;
  for (let deep = 0; deep < 60 && at_ && table !== "space"; deep++) {
    const one = at_ === id ? (fresh ?? record(map, table, at_)) : (record(map, table, at_) ?? (await readRecord(table, at_)));
    if (!one) break;
    // A database in a page is a block with a data source below it; the block carries the name of neither.
    const source = one.collection_id ? record(map, "collection", str(one.collection_id)) : undefined;
    all.push({ id: at_, table, title: table === "team" ? str(one.name) : titleOf(source ?? one), record: one });
    if (table === "team") break;
    table = str(one.parent_table, "space");
    at_ = str(one.parent_id);
  }
  return all;
}

export interface Access {
  item: Dict;
  /** The level the item stands on; the page itself is the first. */
  from: Level;
  inherited: boolean;
}

/** Who has access in the end: the nearest item about somebody counts, and a restricted level lets nothing through from above. */
export function accessOf(chain: Level[]): Access[] {
  const seen = new Map<string, Access>();
  for (const [deep, from] of chain.entries()) {
    for (const item of itemsOf(from.record)) if (item.type !== "restricted_permission" && !seen.has(keyOf(item))) seen.set(keyOf(item), { item, from, inherited: deep > 0 });
    if (restricted(from.record)) break;
  }
  return [...seen.values()].filter(({ item }) => item.role !== "none");
}

/** Names for the people, groups, teamspaces and connections of these items. A name that cannot be had is no reason to fail: the id stands for it then. */
export async function namesOf(items: Dict[]): Promise<(item: Dict) => string> {
  const wants = (type: RegExp): boolean => items.some((item) => type.test(str(item.type)));
  const others = items.flatMap((item) => (item.group_id ? [{ table: "space_permission_group", id: str(item.group_id) }] : item.team_id ? [{ table: "team", id: str(item.team_id) }] : item.bot_id ? [{ table: "bot", id: str(item.bot_id) }] : []));
  const [people, records] = await Promise.all([wants(/^user_permission/) ? users().catch(() => []) : [], others.length ? readRecords(others).catch(() => []) : []]);
  const names = new Map<string, string>([...people.map((one) => [one.id, one.name || one.email] as const), ...others.map((one, i) => [one.id, str(records[i]?.name)] as const)]);
  return (item) => {
    const id = str(item.user_id, str(item.group_id, str(item.team_id, str(item.bot_id))));
    if (item.type === "space_permission") return "everyone in the workspace";
    if (item.type === "trusted_domain_permission") return `everyone with an address of ${str(item.domain, "the allowed domains")}`;
    const name = names.get(id) || short(id);
    return item.type === "explicit_team_owner_permission" ? `${name} (owners)` : item.type === "explicit_team_permission" ? `${name} (members)` : item.type === "explicit_team_guest_permission" ? `${name} (guests)` : name;
  };
}

export const kindOf = (item: Dict): string => ({ user_permission: "person", group_permission: "group", bot_permission: "connection", space_permission: "workspace", public_permission: "link", trusted_domain_permission: "domain" })[str(item.type)] ?? (/^explicit_team/.test(str(item.type)) ? "teamspace" : str(item.type));

const onOff = (value: unknown): string => (value ? "on" : "off");

/** The public link as the share window shows it. */
export function linkState(item: Dict | undefined, form = false): Record<string, string> {
  const on = item !== undefined && item.role !== "none" && (form ? item.is_site === true : item.is_public_share_link === true || (!item.is_site && item.is_public_share_link === undefined));
  return on ? { link: form ? "fill" : canOf(item.role), ...(form ? {} : { expires: time(item.expiration_timestamp) || "never", duplicate: onOff(item.allow_duplicate !== false) }) } : { link: "off" };
}

export interface Domain {
  id: string;
  name: string;
  type: string;
}
export async function domains(): Promise<Domain[]> {
  const { id } = await currentWorkspace();
  const answer = dict(await api.call("share-domains", { body: { type: "space-ids", spaceIds: [id], includeCounts: true } }));
  return dicts(dict(list(answer.results)[0]).publicDomains).map((one) => ({ id: str(one.id), name: str(one.name), type: str(one.type) }));
}
export const hostOf = (domain: Domain): string => (domain.type === "custom" ? domain.name : `${domain.name}.notion.site`);

/** The address of a published page: its slug, or its id as every link has it. */
export const siteAddress = (block: Dict, site: Dict | undefined, all: Domain[]): string => {
  const domain = all.find((one) => one.id === site?.domain_id) ?? all[0];
  return domain ? `https://${hostOf(domain)}/${str(at(block, "format.slug")) || short(str(block.id))}` : "";
};

/** Everything `publish` can set, in the words of its flags. */
export function siteState(block: Dict, site: Dict | undefined, all: Domain[]): Record<string, string> {
  const item = publicOf(block);
  if (!item?.is_site || item.role === "none") return { site: "off" };
  const header = dict(site?.header);
  const domain = all.find((one) => one.id === site?.domain_id) ?? all[0];
  const nav = dicts(header.customItems).map((one) => short(str(one.blockId)));
  return {
    site: siteAddress(block, site, all) || "on",
    ...(domain ? { domain: hostOf(domain) } : {}),
    slug: str(at(block, "format.slug")) || "-",
    title: str(at(block, "format.seo_title")) || "-",
    description: str(at(block, "format.seo_description")) || "-",
    search: onOff(site?.is_search_engine_indexing_enabled),
    duplicate: onOff(item.allow_duplicate !== false),
    theme: str(at(site, "settings.theme"), "system"),
    analytics: str(site?.google_analytics_id) || "-",
    breadcrumbs: onOff(!header.hideBreadcrumbs),
    "search-button": onOff(!header.hideSearch),
    "share-button": onOff(!header.hideShare),
    watermark: onOff(!header.hideWatermark),
    nav: nav.join(", ") || "-",
    favicon: str(site?.favicon_url) || "-",
    preview: str(site?.preview_image_url) || "-",
  };
}


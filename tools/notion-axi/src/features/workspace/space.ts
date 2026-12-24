import { readFileSync } from "node:fs";
import { extname } from "node:path";
import { at, dict, dicts, fail, formatBytes, str, usage, type Dict } from "axi-site-kit";
import { parseRef, short } from "../../ids.ts";
import { workspaces, type Workspace } from "../../workspace.ts";
import { api } from "./api.ts";
import { plain, same } from "../../names.ts";

export const BIN = "notion-axi";
export const PAGE = "https://app.notion.com/?target=settings";

/** A workspace by its name or id. */
export async function spaceNamed(text: string): Promise<Workspace> {
  const all = await workspaces();
  const ref = parseRef(text);
  const hits = all.filter((one) => (ref ? one.id === ref.id : same(one.name, text)));
  const near = hits.length || ref ? hits : all.filter((one) => plain(one.name).includes(plain(text)));
  if (near.length === 1) return near[0] as Workspace;
  return usage(near.length ? `${near.length} workspaces fit '${text}'` : `this account has no workspace '${text}'`, (near.length ? near : all).map((one) => `${short(one.id)}  ${one.name}`));
}

/** Plan, people and address of a workspace; its servers tell only about the workspaces they hold, so each one is asked for alone. */
export async function publicData(id: string): Promise<Dict> {
  const answer = dict(await api.call("space-public", { body: { type: "space-ids", spaceIds: [id], includeCounts: true } }));
  return dicts(answer.results).find((one) => one.id === id) ?? {};
}

export async function sizes(id: string): Promise<{ blocks: string; storage: string }> {
  const [usage_, storage] = await Promise.all([api.call("space-usage", { body: { spaceId: id } }).then(dict), api.call("space-storage", { body: { spaceId: id } }).then(dict)]);
  return { blocks: `${known(usage_.current) ?? "?"}${known(usage_.limit) ? ` of ${usage_.limit}` : ""}`, storage: formatBytes(known(storage.storedBytes) ?? 0) };
}

const TYPES: Record<string, string> = { ".png": "image/png", ".jpg": "image/jpeg", ".jpeg": "image/jpeg", ".gif": "image/gif", ".webp": "image/webp", ".svg": "image/svg+xml" };
/** A picture as Notion takes it for an emoji: an address, or the picture itself in one. */
export function picture(text: string): string {
  if (/^(https?|data):/.test(text)) return text;
  const type = TYPES[extname(text).toLowerCase()] ?? usage(`'${text}' is no picture`, [`Give an address or a file: ${Object.keys(TYPES).join(", ")}`]);
  try {
    return `data:${type};base64,${readFileSync(text).toString("base64")}`;
  } catch {
    return fail("VALIDATION_ERROR", `the file ${text} cannot be read`);
  }
}

/** A number the site gave; undefined when it gave none, which is not the same as 0. */
export const known = (value: unknown): number | undefined => (typeof value === "number" && Number.isFinite(value) ? value : undefined);

export const plan = (one: unknown): string => [str(at(one, "planType"), str(at(one, "plan_type"))), str(at(one, "subscriptionTier"), str(at(one, "subscription_tier")))].filter(Boolean).join(", ") || "-";
export { short };

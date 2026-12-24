import { usage } from "axi-site-kit";

/** What a person or an earlier output gives to name a thing: an id with or without dashes, or any Notion link. */
export interface Ref {
  id: string;
  /** The view a link names (`?v=`). */
  view?: string;
  /** The block a link points at (`#...`). */
  block?: string;
  /** The discussion a link opens (`?d=`). */
  discussion?: string;
  /** `collection://`, `view://`, `user://`: what the id is, when the address says so. */
  scheme?: "collection" | "view" | "user" | "discussion" | "agent";
}

const HEX = /[0-9a-f]{8}-?[0-9a-f]{4}-?[0-9a-f]{4}-?[0-9a-f]{4}-?[0-9a-f]{12}/i;

/** An id the way Notion writes it: lower case, with dashes. */
export function uuid(text: string): string {
  const hex = text.replace(/-/g, "").toLowerCase();
  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20)}`;
}

/** Ids in output have no dashes: shorter to write back, and every command takes both forms. */
export const short = (id: string): string => id.replace(/-/g, "");

const idIn = (text: string | null | undefined): string | undefined => {
  const found = HEX.exec(text ?? "")?.[0];
  return found ? uuid(found) : undefined;
};

/** The reference in a text, or undefined when it is words (a title). */
export function parseRef(text: string): Ref | undefined {
  const given = text.trim().replace(/^<|>$/g, "").replace(/^\{\{|\}\}$/g, "");
  if (new RegExp(`^${HEX.source}$`, "i").test(given)) return { id: uuid(given) };
  const scheme = /^(collection|view|user|discussion|agent):\/\/(.+)$/i.exec(given);
  if (scheme) {
    const ids = (scheme[2] as string).match(new RegExp(HEX.source, "gi"));
    const id = ids?.at(-1);
    return id ? { id: uuid(id), scheme: (scheme[1] as string).toLowerCase() as Ref["scheme"] } : undefined;
  }
  if (!/^(https?:\/\/)?([\w-]+\.)*notion\.(com|so|site)\//i.test(given)) return undefined;
  const url = new URL(given.startsWith("http") ? given : `https://${given}`);
  // An item opened beside its database: the address names the database, `p` the item.
  const open = idIn(url.searchParams.get("p"));
  const last = url.pathname.split("/").filter(Boolean).reverse().map((part) => /([0-9a-f]{32})$/i.exec(part)?.[1] ?? (new RegExp(`${HEX.source}$`, "i").exec(part)?.[0])).find(Boolean);
  const id = open ?? idIn(last);
  if (!id) return undefined;
  const view = open ? undefined : idIn(url.searchParams.get("v"));
  const block = idIn(url.hash);
  const discussion = idIn(url.searchParams.get("d"));
  return { id, ...(view ? { view } : {}), ...(block ? { block } : {}), ...(discussion ? { discussion } : {}) };
}

/** An id is needed here, a title cannot stand for it (a block, a view, a comment). */
export function needId(text: string, what: string, where: string): string {
  const ref = parseRef(text);
  if (!ref) usage(`'${text}' is not the id or link of ${what}`, [`Run \`${where}\` for the ids`]);
  return ref.id;
}

/** The address of a page, a database or a block on the page. */
export const link = (id: string, block?: string): string => `https://app.notion.com/p/${short(id)}${block ? `#${short(block)}` : ""}`;

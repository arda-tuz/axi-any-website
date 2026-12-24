import { str, dict } from "axi-site-kit";
import { short, uuid } from "../../ids.ts";
import { api } from "./api.ts";

/**
 * Notion writes a file in a page as an address of two thousand characters, signed for one hour. The commands print `file:<block>/<name>`
 * in its place; text that comes back with it gets the address again, and the file stays the file it was.
 */
const SIGNED = /https:\/\/prod-files-secure\.s3[^\s()"'<>]*?\/([^/\s()"'<>?]+)\?[^\s()"'<>]*#notion_record=block\.([0-9a-f-]{36})[0-9a-f.-]*/g;
const SHORT = /file:([0-9a-f]{32})\/[^\s()"'<>]+/g;

export const shortFiles = (markdown: string): string => markdown.replace(SIGNED, (_, name: string, block: string) => `file:${short(block)}/${name}`);

export async function fullFiles(markdown: string): Promise<string> {
  const blocks = [...new Set([...markdown.matchAll(SHORT)].map((hit) => hit[1] as string))];
  if (!blocks.length) return markdown;
  const addresses = new Map(await api.map(blocks, async (block) => [block, new RegExp(SIGNED.source).exec(str(dict(await api.call("rest-page-markdown", { path: { id: uuid(block) } })).markdown))?.[0]] as const));
  return markdown.replace(SHORT, (written, block: string) => addresses.get(block) ?? written);
}

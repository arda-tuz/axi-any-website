import { fail } from "axi-site-kit";
import { inflateRawSync } from "node:zlib";
import { api } from "./api.ts";

/** All files of a project in one request: Overleaf packs them, now or as they were in a version, and this unpacks them in memory. */
export interface Packed { path: string; data: Buffer }

export function unpack(zip: Buffer): Packed[] {
  let end = zip.length - 22;
  while (end >= 0 && zip.readUInt32LE(end) !== 0x06054b50) end -= 1;
  if (end < 0) fail("OVERLEAF_ERROR", "Overleaf sent no whole zip file", ["Run the command again"]);
  const files: Packed[] = [];
  let at = zip.readUInt32LE(end + 16);
  for (let left = zip.readUInt16LE(end + 10); left > 0; left -= 1) {
    const [method, size, nameLength, extra, comment, start] = [zip.readUInt16LE(at + 10), zip.readUInt32LE(at + 20), zip.readUInt16LE(at + 28), zip.readUInt16LE(at + 30), zip.readUInt16LE(at + 32), zip.readUInt32LE(at + 42)];
    const path = zip.toString("utf8", at + 46, at + 46 + nameLength);
    const from = start + 30 + zip.readUInt16LE(start + 26) + zip.readUInt16LE(start + 28);
    const packed = zip.subarray(from, from + size);
    if (!path.endsWith("/")) files.push({ path, data: method === 0 ? Buffer.from(packed) : inflateRawSync(packed) });
    at += 46 + nameLength + extra + comment;
  }
  return files.sort((a, b) => (a.path < b.path ? -1 : 1));
}

/** The files behind an address that answers with a zip. */
export async function filesAt(address: string): Promise<Packed[]> {
  const client = api.client();
  const { response, url } = await client.openStream(address);
  if (response.status >= 400) await client.failDownload(response, url);
  const parts: Buffer[] = [];
  for await (const part of response.body) parts.push(Buffer.from(part));
  return unpack(Buffer.concat(parts));
}
export const filesOf = (project: string): Promise<Packed[]> => filesAt(`/project/${project}/download/zip`);

/** The endings Overleaf keeps as text that can be edited together; everything else is a file with a picture or a download button. */
export const isText = ({ path, data }: Packed): boolean => !data.includes(0) && (/\.(tex|latex|sty|cls|bst|bib|bibtex|txt|tikz|mtx|rtex|asy|lbx|bbx|cbx|m|lco|dtx|ins|ist|def|clo|ldf|rmd|qmd|lua|gv|mf|yml|yaml|lhs|mk|xmpdata|cfg|rnw|ltx|inc|md|csv|py|r|json|html|css|js|typ)$/i.test(path) || /(^|\/)(latexmkrc|\.latexmkrc|makefile|gnumakefile)$/i.test(path));

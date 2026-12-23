import { once } from "node:events";
import { createReadStream, createWriteStream, existsSync, mkdirSync, renameSync, rmSync, statSync } from "node:fs";
import { dirname, join, relative } from "node:path";
import { fail, isAxiError } from "./errors.ts";
import { resolveOrigin, type SiteClient } from "./http.ts";
import { mapLimit } from "./json.ts";
import { concurrency } from "./state.ts";
import { loginHelp } from "./site.ts";
import { readJson, writeJsonAtomic } from "./state.ts";

/**
 * Streamed downloads that survive an interruption. The bytes go to `<file>.part`; a note beside
 * it (`<file>.part.json`) keeps the validator the site sent (ETag or Last-Modified). A later run,
 * or a retry inside the same run, asks for the rest with `Range` and `If-Range`, so a file that
 * changed in between is fetched again from the start instead of being stitched together wrongly.
 */
export interface DownloadOptions {
  /** Replace a file that exists. Default: an existing file is kept and reported as "exists". */
  overwrite?: boolean;
  /** Set when the expected file really is a web page. */
  allowHtml?: boolean;
}

export interface DownloadResult {
  status: "downloaded" | "resumed" | "exists";
  path: string;
  bytes: number;
  sha256?: string;
  contentType?: string;
  /** Host that served the bytes (a site often redirects to its file store). */
  host?: string;
  /** Bytes that were already on disk when this run started. */
  resumedFrom?: number;
}

interface PartNote {
  validator?: string;
  source: string;
}

async function sha256Of(path: string): Promise<string> {
  const { createHash } = await import("node:crypto");
  const hash = createHash("sha256");
  for await (const chunk of createReadStream(path)) hash.update(chunk as Buffer);
  return hash.digest("hex");
}

const sizeOf = (path: string): number => {
  try {
    return statSync(path).size;
  } catch {
    return 0;
  }
};

/** Download `source` (a URL, or a path on the site's main origin) to `dest`. */
export async function download(client: SiteClient, source: string, dest: string, options: DownloadOptions = {}): Promise<DownloadResult> {
  const site = client.site;
  if (!options.overwrite && existsSync(dest)) return { status: "exists", path: dest, bytes: sizeOf(dest) };
  mkdirSync(dirname(dest), { recursive: true });
  const part = `${dest}.part`;
  const notePath = `${part}.json`;
  const sourceKey = source.split("?")[0] ?? source;
  let note = readJson<PartNote>(notePath);
  if (!note || note.source !== sourceKey || !note.validator) {
    rmSync(part, { force: true });
    rmSync(notePath, { force: true });
    note = undefined;
  }
  const startedWith = sizeOf(part);
  let lastFailure = "the connection closed";

  for (let attempt = 0; attempt < 3; attempt++) {
    const have = note ? sizeOf(part) : 0;
    const headers: Record<string, string> = have > 0 && note?.validator ? { range: `bytes=${have}-`, "if-range": note.validator } : {};
    const { response, url } = await client.openStream(source, headers);
    if (response.status === 416) {
      // The part on disk is longer than the file is now: start over.
      response.drop();
      rmSync(part, { force: true });
      rmSync(notePath, { force: true });
      note = undefined;
      continue;
    }
    if (response.status >= 400) await client.failDownload(response, url);
    const contentType = (response.headers.get("content-type") ?? "").toLowerCase();
    if (contentType.includes("text/html") && !options.allowHtml) {
      const text = await response.text().catch(() => "");
      const view = { operation: "download", status: response.status, headers: {}, contentType, text, json: undefined };
      if (client.looksSignedOut(view)) fail("AUTH_REQUIRED", `${site.name} answered the download with its sign-in page`, loginHelp(site));
      fail(site.errorCode, `${site.name} answered with a web page where a file was expected`, ["The file may be gone, or this account has no access to it"]);
    }
    const resumed = response.status === 206 && have > 0;
    if (!resumed) rmSync(part, { force: true });
    const validator = response.headers.get("etag") ?? response.headers.get("last-modified") ?? undefined;
    note = { source: sourceKey, ...(validator ? { validator } : {}) };
    writeJsonAtomic(notePath, note, 0o644);

    // The whole size, when the site says it: from Content-Range for a partial answer, else from Content-Length.
    const range = /\/(\d+)\s*$/.exec(response.headers.get("content-range") ?? "");
    const length = response.headers.get("content-length");
    const expected = resumed ? (range ? Number(range[1]) : undefined) : length && !response.headers.get("content-encoding") && /^\d+$/.test(length) ? Number(length) : undefined;

    const out = createWriteStream(part, { flags: resumed ? "a" : "w", mode: 0o644 });
    let complete = false;
    try {
      for await (const chunk of response.body) {
        if (!out.write(chunk)) await once(out, "drain");
      }
      out.end();
      await once(out, "finish");
      complete = expected === undefined || sizeOf(part) === expected;
      if (!complete) lastFailure = `got ${sizeOf(part)} of ${expected} bytes`;
    } catch {
      // Keep what arrived: flush it to the part file, so that the next attempt continues after it.
      await new Promise<void>((flushed) => out.end(() => flushed()));
      lastFailure = "the connection closed";
    }
    if (!complete) continue;

    if (!options.overwrite && existsSync(dest)) {
      rmSync(part, { force: true });
      rmSync(notePath, { force: true });
      return { status: "exists", path: dest, bytes: sizeOf(dest) };
    }
    const sha256 = await sha256Of(part);
    renameSync(part, dest);
    rmSync(notePath, { force: true });
    const result: DownloadResult = { status: startedWith > 0 && resumed ? "resumed" : "downloaded", path: dest, bytes: sizeOf(dest), sha256, host: url.host };
    if (contentType) result.contentType = contentType;
    if (startedWith > 0 && resumed) result.resumedFrom = startedWith;
    return result;
  }
  const kept = note?.validator ? sizeOf(part) : 0;
  fail("NETWORK_ERROR", `the download stopped early (${lastFailure})`, [
    kept > 0 ? `Run the same command again: it continues from byte ${kept}` : "Run the same command again",
  ]);
}

export interface ManifestEntry {
  /** Path relative to the folder of the manifest. */
  path: string;
  bytes: number;
  sha256: string;
  saved_at: string;
}

export interface DownloadItem {
  /** The site's own id of the file; the manifest is keyed by it. */
  id: string;
  /** URL, or path on the site's main origin. */
  source: string;
  /** Where it goes, relative to the output folder. */
  path: string;
}

export interface DownloadRow {
  id: string;
  path: string;
  status: DownloadResult["status"] | "failed";
  bytes: number;
  /** Host that served the bytes, for a file fetched in this run. */
  host?: string;
  detail?: string;
}

/**
 * Download many files into `outDir`, a few at a time, and keep `manifest.json` there: which id is
 * which file, its size and hash. A file the manifest knows and that is still on disk with the
 * same size is not fetched again, so repeating a download costs nothing and never overwrites.
 * One failed file does not stop the others; it comes back as a `failed` row (a signed-out
 * session does stop the run, since nothing after it can succeed). A host whose check against automation
 * stopped one file is not asked for the others.
 */
export async function downloadAll(client: SiteClient, items: DownloadItem[], outDir: string, options: { concurrency?: number } = {}): Promise<{ rows: DownloadRow[]; manifest: string }> {
  const manifestPath = join(outDir, "manifest.json");
  const manifest = readJson<{ manifest_version: 1; files: Record<string, ManifestEntry> }>(manifestPath) ?? { manifest_version: 1, files: {} };
  const blocked = new Set<string>();
  const rows = await mapLimit(items, options.concurrency ?? concurrency(client.site), async (item): Promise<DownloadRow> => {
    const dest = join(outDir, item.path);
    const known = manifest.files[item.id];
    if (known && known.path === item.path && existsSync(dest) && sizeOf(dest) === known.bytes) return { id: item.id, path: item.path, status: "exists", bytes: known.bytes };
    const { host } = new URL(item.source, resolveOrigin(client.site));
    if (blocked.has(host)) return { id: item.id, path: item.path, status: "failed", bytes: 0, detail: `BLOCKED: not asked for, because the check at ${host} stopped another file: open it in the user's own browser` };
    try {
      const result = await download(client, item.source, dest);
      const sha256 = result.sha256 ?? (await sha256Of(dest));
      manifest.files[item.id] = { path: relative(outDir, result.path), bytes: result.bytes, sha256, saved_at: new Date().toISOString() };
      return { id: item.id, path: item.path, status: result.status, bytes: result.bytes, ...(result.host ? { host: result.host } : {}) };
    } catch (error) {
      if (!isAxiError(error) || error.code === "AUTH_REQUIRED") throw error;
      if (error.code === "BLOCKED") blocked.add(host);
      return { id: item.id, path: item.path, status: "failed", bytes: 0, detail: `${error.code}: ${error.message}` };
    }
  });
  mkdirSync(outDir, { recursive: true });
  writeJsonAtomic(manifestPath, manifest, 0o644);
  return { rows, manifest: manifestPath };
}

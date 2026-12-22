/** File and folder names for downloads: safe on every filesystem, stable from run to run, original letters kept. */
const UNSAFE = /[\u0000-\u001f\u007f<>:"/\\|?*]/g;
const MAX_NAME_BYTES = 180;

function clip(text: string, maxBytes: number): string {
  const bytes = Buffer.from(text, "utf8");
  if (bytes.length <= maxBytes) return text;
  // Cut on a character boundary: drop a trailing partial sequence.
  return bytes.subarray(0, Math.max(0, maxBytes)).toString("utf8").replace(/�+$/, "");
}

export function splitExt(name: string): [stem: string, ext: string] {
  const dot = name.lastIndexOf(".");
  if (dot > 0) {
    const ext = name.slice(dot + 1);
    if (ext.length > 0 && ext.length <= 10 && /^[a-zA-Z0-9]+$/.test(ext)) return [name.slice(0, dot), `.${ext}`];
  }
  return [name, ""];
}

/** A single safe file name: no directories, no control characters, bounded length, Unicode letters kept. */
export function safeFilename(name: string, fallback: string): string {
  const clean = (value: string): string =>
    (value.normalize("NFC").replace(/\\/g, "/").split("/").pop() ?? "").replace(UNSAFE, "_").replace(/^[\s.]+|[\s.]+$/g, "");
  const base = clean(name) || clean(fallback) || "file";
  const [stem, ext] = splitExt(base);
  return `${clip(stem, MAX_NAME_BYTES - Buffer.byteLength(ext)) || "file"}${ext}`;
}

/** Folder-name variant, for titles: a slash in a title becomes a dash instead of cutting the name there. */
export function safeDirname(name: string, fallback: string): string {
  const unslashed = (value: string): string => value.replace(/\s*[/\\]+\s*/g, "-");
  return safeFilename(unslashed(name), unslashed(fallback)).replace(/\.+$/, "") || "folder";
}

const key = (name: string): string => name.normalize("NFC").toLowerCase();

/**
 * Give every entry a unique name inside its group. The outcome depends only on the full listing
 * (the earliest keeps the plain name, later ones get their id appended), so a file keeps the same
 * name from run to run.
 */
export function uniqueNames(entries: Array<{ id: string; group: string; name: string; created: string }>): Map<string, string> {
  const result = new Map<string, string>();
  const taken = new Set<string>();
  const ordered = [...entries].sort((a, b) => a.created.localeCompare(b.created) || a.id.localeCompare(b.id));
  for (const entry of ordered) {
    const base = safeFilename(entry.name, entry.id);
    let candidate = base;
    if (taken.has(`${entry.group}\u0000${key(candidate)}`)) {
      const [stem, ext] = splitExt(base);
      const tag = entry.id.replace(/[^A-Za-z0-9_-]/g, "_").slice(0, 24) || "dup";
      candidate = `${clip(stem, MAX_NAME_BYTES - Buffer.byteLength(ext) - tag.length - 3)} (${tag})${ext}`;
      for (let n = 2; taken.has(`${entry.group}\u0000${key(candidate)}`); n++) {
        candidate = `${clip(stem, MAX_NAME_BYTES - Buffer.byteLength(ext) - tag.length - 6)} (${tag}-${n})${ext}`;
      }
    }
    taken.add(`${entry.group}\u0000${key(candidate)}`);
    result.set(entry.id, candidate);
  }
  return result;
}

export function formatBytes(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  const units = ["KB", "MB", "GB"];
  let value = bytes / 1024;
  let unit = 0;
  while (value >= 1024 && unit < units.length - 1) {
    value /= 1024;
    unit++;
  }
  return `${value >= 100 ? value.toFixed(0) : value.toFixed(1)} ${units[unit]}`;
}

import type { IndexRecord } from "../ledger/model.ts";

export interface Noise {
  class: "static" | "analytics" | "telemetry" | "beacon" | "preflight" | "background";
  why: string;
}

/** Extensions of files a page loads to run or to look right. Lists adapted from OpenTabs, see NOTICE. */
const STATIC_EXT = new Set(["js", "mjs", "cjs", "css", "png", "jpg", "jpeg", "gif", "svg", "ico", "woff", "woff2", "ttf", "eot", "otf", "map", "webp", "avif", "mp4", "webm", "mp3", "wav"]);
const STATIC_TYPES = new Set(["script", "stylesheet", "image", "font", "media", "manifest"]);

/** Hosts that only ever receive measurements. A request is matched by this list, never by "not the site's own host". */
const ANALYTICS_HOSTS = [
  "google-analytics.com", "analytics.google.com", "googletagmanager.com", "doubleclick.net", "segment.io", "segment.com", "mixpanel.com",
  "sentry.io", "hotjar.com", "fullstory.com", "amplitude.com", "heap.io", "heapanalytics.com", "intercom.io", "px.ads.linkedin.com",
  "connect.facebook.net", "graph.facebook.com", "bat.bing.com", "clarity.ms", "newrelic.com", "nr-data.net", "datadoghq.com",
  "browser-intake-datadoghq.com", "plausible.io", "stats.wp.com", "bugsnag.com", "logrocket.com", "posthog.com", "insights.algolia.io",
];

/** Path segments of measurement endpoints (agent-browser's telemetry markers, see NOTICE). */
const TELEMETRY_SEGMENTS = new Set(["collect", "track", "tracking", "beacon", "analytics", "pixel", "telemetry", "metrics", "log", "logs", "rum", "sentry"]);

/** Why one request is not part of the site's API, judged alone. Null when nothing says so. */
export function classifyRecord(rec: IndexRecord): Noise | null {
  const last = rec.path.split("/").pop() ?? "";
  const dot = last.lastIndexOf(".");
  const ext = dot === -1 ? "" : last.slice(dot + 1).toLowerCase();
  if (STATIC_EXT.has(ext)) return { class: "static", why: `static file (.${ext})` };
  if (STATIC_TYPES.has(rec.kind)) return { class: "static", why: `loaded as a ${rec.kind}` };
  const host = rec.host.replace(/:\d+$/, "").toLowerCase();
  const analytics = ANALYTICS_HOSTS.find((h) => host === h || host.endsWith(`.${h}`));
  if (analytics) return { class: "analytics", why: `analytics host (${analytics})` };
  const segment = rec.path
    .toLowerCase()
    .split("/")
    .find((s) => TELEMETRY_SEGMENTS.has(s));
  if (segment) return { class: "telemetry", why: `telemetry path (/${segment})` };
  if (rec.method === "OPTIONS") return { class: "preflight", why: "CORS preflight: sent by the browser, not by the page" };
  if (rec.kind === "beacon") return { class: "beacon", why: "sent with sendBeacon: fire-and-forget, the page never reads an answer" };
  return null;
}

/**
 * Judged as a group, for calls no single rule names: a call nobody asked for
 * (made three times or more under no action, in a capture that marks actions)
 * whose answer never changes, or a poll, which is a
 * call that repeats at a steady interval with an answer that never changes.
 * A poll keeps firing while an action is marked and so carries that action's
 * label; its rhythm is what tells it apart, not its label.
 */
export function classifyGroup(records: IndexRecord[], labelled: Set<string>): Noise | null {
  if (records.length < 3) return null;
  // "Never varies" is said of the answers that were seen. A request the recording cut off (no status yet, or no
  // body) and a request known from a network listing (no body) say nothing about the answer.
  const hashes = new Set(records.flatMap((r) => (r.res.hash !== undefined ? [r.res.hash] : [])));
  const statuses = new Set(records.flatMap((r) => (r.status ? [r.status] : [])));
  if (hashes.size > 1 || statuses.size !== 1) return null;
  // "Nobody asked for it" can only be said of a capture in which actions were marked at all (a HAR has none).
  if (records.every((r) => r.action === null && labelled.has(r.cap))) {
    return { class: "background", why: `background call whose response never varies (${records.length} calls, none under an action)` };
  }
  if (records.length < 4) return null;
  // Gaps between consecutive calls, per capture: a navigation or a second capture restarts the page's timer.
  const gaps: number[] = [];
  const last = new Map<string, number>();
  for (const r of [...records].sort((a, b) => Date.parse(a.t) - Date.parse(b.t))) {
    const t = Date.parse(r.t);
    const prev = last.get(r.cap);
    if (prev !== undefined) gaps.push(t - prev);
    last.set(r.cap, t);
  }
  if (gaps.length < 3) return null;
  const sorted = [...gaps].sort((a, b) => a - b);
  const median = sorted[Math.floor(sorted.length / 2)] as number;
  if (median < 50) return null;
  const steady = gaps.filter((g) => Math.abs(g - median) <= median * 0.3).length;
  if (steady / gaps.length < 0.7) return null;
  const every = median >= 1000 ? `${(median / 1000).toFixed(1)} s` : `${Math.round(median)} ms`;
  return { class: "background", why: `poll: repeats about every ${every} with a response that never varies (${records.length} calls), whatever action is marked` };
}

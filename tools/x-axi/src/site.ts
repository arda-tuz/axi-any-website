import { defineSite, dict, fail, isDict, loginHelp, type SiteClient, type Surface } from "axi-site-kit";
import { CHAT, chatCoreOf, chatOperationsIn, crawl, entryOf } from "./client-code.ts";
import { VERSION } from "./version.ts";

/**
 * Everything that is true of X as a whole: the two origins its page talks to, the cookies and the
 * two header tokens that make a session, how it says "signed out" and "refused". What is true of
 * one feature lives in `src/features/<group>/`.
 */

async function discoverSurface(client: SiteClient): Promise<Surface> {
  const entry = entryOf(String(await client.call("page-home")));
  const surface: Surface = { bundles: entry ? { entry } : {}, endpoints: {}, markers: { "the start page names the entry bundle": entry !== undefined } };
  if (!entry) return surface;
  const { operations } = await crawl(entry, async (file, isEntry) => String(await client.call(isEntry ? "asset-entry" : "asset-chunk", { path: { file } })));
  // The id is part of the name: an operation that X rebuilt is missing under its old name. `npm run ids` takes the new ids over.
  for (const [name, { id, switches }] of Object.entries(operations)) surface.endpoints[`${id}/${name}`] = switches;
  const core = chatCoreOf(await client.call("chat-manifest"));
  surface.markers["the manifest of Chat names its core"] = core !== undefined;
  if (core) for (const [name, { id }] of Object.entries(chatOperationsIn(String(await client.call("chat-chunk", { path: { file: core } }))))) surface.endpoints[`${id}/${name}`] = [];
  return surface;
}

export const site = defineSite({
  id: "x",
  name: "X",
  bin: "x-axi",
  version: VERSION,
  // The owner signs in and out in the browser; the tool takes the session from there.
  without: ["auth login", "auth logout"],
  description: "Agent-facing CLI for X: read and change what the website shows, over the site's own HTTP API",
  origin: "https://x.com",
  hosts: {
    // The page is served by x.com and asks api.x.com for its data; the sign-in cookies belong to both.
    api: { origin: "https://api.x.com", cookies: true },
    assets: { origin: "https://abs.twimg.com" },
    // Only the public list of Chat's program files; its messages come from api.x.com.
    chat: { origin: CHAT.origin },
    // Pictures and videos: public files, fetched without the session.
    pictures: { origin: "https://pbs.twimg.com" },
    videos: { origin: "https://video.twimg.com" },
    upload: { origin: "https://upload.x.com", cookies: true },
  },
  session: {
    requiredCookies: ["auth_token", "ct0"],
    tokens: {
      csrf: { send: { header: "x-csrf-token" }, hosts: ["api", "upload"], refresh: { from: "cookie", cookie: "ct0" } },
      // The web client's own key, the same for every visitor; the start page carries it in an inline script.
      client: { send: { header: "authorization", prefix: "Bearer " }, hosts: ["api", "upload"], refresh: { from: "page", path: "/home", pattern: /Bearer (A{10,}[\w%-]+)/ } },
    },
  },
  http: {
    // Not 429: X's limits last up to 15 minutes, so the command says when to come back instead of waiting.
    retryStatuses: [502, 503, 504],
    headers: {
      // The tool's own name. Without one Node sends `node`, which X answers with an empty 404.
      "user-agent": `x-axi/${VERSION}`,
      timezone: Intl.DateTimeFormat().resolvedOptions().timeZone,
      "x-twitter-active-user": "yes",
      "x-twitter-auth-type": "OAuth2Session",
      "x-twitter-client-language": "en",
      origin: "https://x.com",
      referer: "https://x.com/home",
    },
  },
  hooks: {
    // The start page names the signed-in account in its own data; it also carries the client key above.
    whoami: async (client) => {
      const page = String(await client.call("page-home"));
      const name = /"viewerScreenName":"([^"]+)"/.exec(page)?.[1];
      const id = /"viewerId":"(\d+)"/.exec(page)?.[1];
      if (!name) fail("AUTH_REQUIRED", "X's start page names no signed-in account", loginHelp(site));
      return { name, ...(id ? { id } : {}) };
    },
    errorOf: (response) => {
      if (response.status === 429) {
        const reset = Number(response.headers["x-rate-limit-reset"] ?? 0) * 1000;
        const seconds = Math.max(1, Math.ceil((reset - Date.now()) / 1000));
        fail("RATE_LIMITED", `X allows no more ${response.operation} requests for now`, [reset ? `Its limit starts again at ${new Date(reset).toISOString().slice(11, 16)} UTC, in ${Math.ceil(seconds / 60)} min` : "Its limits start again within 15 minutes", "Nothing was changed by this request"], { retry: reset ? `yes: after ${seconds} s` : "yes: after 15 minutes" });
      }
      // How X turns a request away that does not carry the header its page computes; an operation id it no longer knows looks the same.
      if (response.status === 404 && response.text.trim() === "") {
        fail(site.errorCode, `X turned ${response.operation} away (404 without a word); nothing was changed`, ["X takes this request from its own page only: do it in the browser, see the needs-browser section of the usage skill", `If it worked before, X rebuilt the operation: run \`${site.bin} discover\``], { retry: "no" });
      }
      if (!isDict(response.json) || !Array.isArray(response.json.errors) || response.json.errors.length === 0) return undefined;
      const first = dict(response.json.errors[0]);
      const message = typeof first.message === "string" ? first.message : "the request failed";
      const code = first.code;
      if (code === 32 || code === 89 || code === 64) return { kind: "auth", message };
      if (code === 34 || code === 50 || code === 108 || code === 144) return { kind: "not_found", message };
      if (code === 88) return { kind: "rate_limited", message };
      if (code === "GRAPHQL_VALIDATION_FAILED") return { kind: "refused", message: `${message}: ${JSON.stringify(first.path ?? "")} (the client code changed: run \`npm run ids\`)` };
      if (code === 226 || code === 326) return { kind: "refused", message: `${message}. X suspects automation or locked the account: stop all writes and look at x.com in the browser` };
      // "You have reached your daily limit": seen on an account that had written next to nothing that day, for a request without the page's header.
      if (code === 344) return { kind: "refused", message: `${message} X says this also of a request that does not come from its own page: do it in the browser, and do not send it again` };
      return { kind: "refused", message };
    },
    // A csrf token that does not fit the cookie.
    tokenRejected: (response) => (response.status === 403 && isDict(response.json) && Array.isArray(response.json.errors) && dict(response.json.errors[0]).code === 353 ? "csrf" : undefined),
    discoverSurface,
  },
});

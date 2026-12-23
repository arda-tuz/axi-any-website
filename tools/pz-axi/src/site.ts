import { defineSite, dict, isDict, savedDefault, str, type ResponseView, type SiteClient, type Surface } from "axi-site-kit";
import { VERSION } from "./version.ts";

/**
 * Everything that is true of Piazza as a whole lives in this file and in api.ts; what is true of
 * one feature lives in that feature's group, `src/features/<group>/`. The findings behind each
 * line are in docs/api-notes.md.
 *
 * - Every API call is a JSON-RPC POST to `/logic/api?method=<name>` with the body
 *   `{"method": "<name>", "params": {...}}`; the answer is `{"result", "error", "aid"}` with
 *   HTTP 200 even when it failed (`error` is then a sentence).
 * - The session is the `piazza_session` cookie. Every call, reads too, carries the header
 *   `csrf-token`, which the page takes from `<meta name="csrf_token" content="...">` of any signed-in
 *   page. It is stable for the session.
 * - Signed out: pages redirect to `/`, and calls answer `error: "Request not valid"` (the same answer
 *   as a call with a wrong or missing csrf token).
 */

/** The method names the page's client code calls, from its `qa` bundle. */
export const RPC_NAME = /[(=,?:]\s*"((?:network|content|user|user_profile|memo|company_event|generic|licensing|mobile|school|lti|stats)\.[a-z_]+)"(?=\s*[,)}:])/g;

/** SITE HOOK: read the site's client code and name what the tool depends on in it. */
async function discoverSurface(client: SiteClient): Promise<Surface> {
  const surface: Surface = { bundles: {}, endpoints: {}, markers: {} };
  // The class page of the saved class, else of the first class of the account (never `/class`, which opens whichever class was used last).
  const nid = savedDefault(site, "class")?.value ?? Object.keys(dict(dict(await client.call("profile-get")).all_classes))[0];
  surface.markers["the account has a class, so a class page can be read"] = nid !== undefined;
  if (!nid) return surface;
  const html = String(await client.call("page-class", { path: { nid } }));
  surface.markers["a signed-in page carries the csrf_token meta tag"] = /<meta name="csrf_token" content="[0-9a-f]+"/.test(html);
  const bundle = /<script[^>]+src="https:\/\/piazza\.com\/packs\/js\/(qa-[a-f0-9]+\.chunk\.js)"/.exec(html)?.[1] ?? /src="\/packs\/js\/(qa-[a-f0-9]+\.chunk\.js)"/.exec(html)?.[1];
  surface.markers["the class page loads the qa bundle from /packs/js/"] = bundle !== undefined;
  if (!bundle) return surface;
  surface.bundles.qa = bundle;
  const code = String(await client.call("asset-pack", { path: { file: bundle } }));
  for (const match of code.matchAll(RPC_NAME)) surface.endpoints[match[1] as string] = [];
  surface.markers["the bundle still calls the JSON-RPC endpoint /logic/api?method="] = code.includes('"/logic/api?method="');
  return surface;
}

/** The site's error sentence of a JSON-RPC answer, when the call failed. */
export function rpcError(response: Pick<ResponseView, "json">): string | undefined {
  const json = response.json;
  if (!isDict(json) || !("error" in json)) return undefined;
  const error = json.error;
  // `error: false` is how the syllabus routes answer their success (seen live).
  if (error === null || error === undefined || error === "" || error === false) return undefined;
  return typeof error === "string" ? error : JSON.stringify(error);
}

/** What the site answers for a call without a valid session or csrf token. */
export const NOT_VALID = "Request not valid";

export const site = defineSite({
  id: "pz",
  name: "Piazza",
  bin: "pz-axi",
  version: VERSION,
  description: "Agent-facing CLI for Piazza: read and change what the website shows, over the site's own HTTP API",
  origin: "https://piazza.com",
  // Files (post attachments, resources, photos) are served through /redirect/s3?... which answers 302
  // to this host; it needs no cookies.
  // A class syllabus redirects to a store of its own, signed in the address (seen live).
  hosts: { files: { origin: "https://cdn-uploads.piazza.com" }, syllabus: { origin: "https://piazza-syllabus.s3.amazonaws.com" } },
  session: {
    // A request without it is signed out (tested: piazza_session alone is enough; session_id alone is not).
    requiredCookies: ["piazza_session"],
    tokens: {
      // Every call carries it, reads included. Stable for the session; a fresh one is on every signed-in page.
      csrf: { send: { header: "csrf-token" }, on: "all", refresh: { from: "page", path: "/account_settings", pattern: /<meta name="csrf_token" content="([0-9a-f]+)"/ } },
    },
  },
  defaults: {
    class: { what: "the Piazza class (network id, as in https://piazza.com/class/<id>) that commands work in" },
  },
  hooks: {
    // SITE HOOK (required): the cheapest request that proves the session works and names the account.
    whoami: async (client) => {
      const me = dict(await client.call("profile-get"));
      return { name: str(me.name, "unknown"), id: str(me.user_id) };
    },
    // SITE HOOK: the site's sign-in form (loaded when it is used: it needs this definition).
    login: async (io) => (await import("./sign-in.ts")).signIn(io),
    // Pages redirect a signed-out visitor to the start page; the API says "Request not valid" (after the
    // csrf token was refreshed once, see tokenRejected).
    signedOut: (response) => (response.status >= 300 && response.status < 400 && response.location?.pathname === "/") || rpcError(response) === NOT_VALID,
    // "Request not valid" is also the answer to a stale csrf token: refresh it once and resend.
    tokenRejected: (response) => (rpcError(response) === NOT_VALID ? "csrf" : undefined),
    // SITE HOOK: the site's own error envelope (HTTP 200 with `error` set).
    errorOf: (response) => {
      const message = rpcError(response);
      if (message === undefined) return undefined;
      // Only sentences seen in captures (docs/api-notes.md); everything else is the site's refusal with its sentence.
      // `content.get` after about 60 posts in a short time (seen live, 2026-12-22): src/post.ts waits and asks again.
      if (/^Sorry, too fast/i.test(message)) return { kind: "rate_limited", message };
      if (/^Not enrolled/i.test(message)) return { kind: "forbidden", message };
      if (/^Unknown network|cannot be found/i.test(message)) return { kind: "not_found", message };
      return { kind: "refused", message };
    },
    discoverSurface,
    // Loaded when a target is printed: names.ts calls the API, which is defined on this site.
    describeTarget: async (target, context) => (await import("./names.ts")).describeTarget(target, context),
    probes: [{ operation: "profile-get", note: "the signed-in account's own profile; reading it changes nothing" }],
  },
});

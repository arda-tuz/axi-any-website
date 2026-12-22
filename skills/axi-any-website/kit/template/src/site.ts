import { defineSite, dict, isDict, str, type SiteClient, type Surface } from "axi-site-kit";
import { VERSION } from "./version.ts";

/**
 * Everything that is true of this ONE site as a whole lives in this file and in api.ts; what is
 * true of one feature lives in that feature's group, `src/features/<group>/`.
 *
 * SCAFFOLD EXAMPLE: what follows describes an invented bookshop, so that the project builds and
 * its tests pass from the first minute. Replace it with what recon finds on __SITE_NAME__:
 * the cookies that make a session, the tokens the page sends, how the site says "signed out".
 */

/** SITE HOOK: read the site's client code and name what the tool depends on in it. */
async function discoverSurface(client: SiteClient): Promise<Surface> {
  const surface: Surface = { bundles: {}, endpoints: {}, markers: {} };
  const html = String(await client.call("page-home"));
  const bundle = /<script[^>]+src="\/assets\/(app-[a-f0-9]+\.js)"/.exec(html)?.[1];
  surface.markers["the start page loads an app bundle from /assets/"] = bundle !== undefined;
  if (!bundle) return surface;
  surface.bundles.app = bundle;
  const code = String(await client.call("asset-app", { path: { file: bundle } }));
  // Endpoint names as the bundle spells them: REST paths, RPC method names, GraphQL operation names.
  for (const match of code.matchAll(/"(\/(?:api|account)\/[a-z/]+)"/g)) surface.endpoints[match[1] as string] = [];
  for (const match of code.matchAll(/rpc\("([a-z]+\.[a-z]+)"/g)) surface.endpoints[match[1] as string] = [];
  for (const match of code.matchAll(/gql\("\/graphql","([A-Za-z]+)"/g)) surface.endpoints[match[1] as string] = [];
  surface.markers["the bundle still calls the RPC endpoint /api/rpc"] = code.includes('"/api/rpc"');
  return surface;
}

export const site = defineSite({
  id: "__SITE__",
  name: "__SITE_NAME__",
  bin: "__BIN__",
  version: VERSION,
  description: "Agent-facing CLI for __SITE_NAME__: read and change what the website shows, over the site's own HTTP API",
  origin: "__ORIGIN__",
  // Other origins the page talks to. A host gets the session cookies only when it says `cookies: true`.
  hosts: { files: { origin: "https://static.bookshop.example" } },
  // EDIT HERE for the real site's session. The end-to-end tests read these names from this
  // file (sessionCookies() in test/e2e/harness.ts), so renaming a cookie keeps them green.
  session: {
    // The cookies without which the site treats a request as signed out.
    requiredCookies: ["sid"],
    // Values the page sends besides cookies, each with the way to get a fresh one.
    tokens: {
      csrf: { send: { header: "x-csrf-token" }, on: "writes", refresh: { from: "cookie", cookie: "csrf" } },
    },
  },
  hooks: {
    // SITE HOOK (required): the cheapest request that proves the session works and names the account.
    whoami: async (client) => {
      const me = dict(await client.call("me"));
      return { name: str(me.name, "unknown"), id: str(me.id) };
    },
    // SITE HOOK: answers that mean "signed out" although the status is not 401 (here: a redirect to the sign-in page).
    signedOut: (response) => response.location?.pathname === "/login",
    // SITE HOOK: the site's own error envelope, when it refuses a request with a reason.
    errorOf: (response) => {
      const error = isDict(response.json) ? response.json.error : undefined;
      if (!isDict(error) || typeof error.message !== "string") return undefined;
      if (error.code === "not_allowed") return { kind: "forbidden", message: error.message };
      if (error.code === "no_such_book") return { kind: "not_found", message: error.message };
      return response.status >= 400 ? { kind: "refused", message: error.message } : undefined;
    },
    discoverSurface,
  },
});

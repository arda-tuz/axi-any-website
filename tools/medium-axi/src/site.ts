import { defineSite, type SiteClient, type Surface } from "axi-site-kit";
import { VERSION } from "./version.ts";

/**
 * Medium answers a program in one way only: with its feeds (RSS). Every page and its GraphQL
 * endpoint answer 403 with a check for browsers (Cloudflare). That check is not imitated: what the
 * feeds lack is handed over to the browser the owner is signed in to (`src/by-page.ts`). So the
 * tool itself holds no session at all.
 */
async function discoverSurface(client: SiteClient): Promise<Surface> {
  const read = (id: string, input: object): Promise<string> => client.call(id, input).then(String, () => "");
  const feeds = {
    "/feed/{}": await read("feed", { path: { name: "@Medium" } }),
    "/feed/{}/tagged/{}": await read("feed-tagged", { path: { name: "blog", tag: "medium" } }),
    "/feed/tag/{}": await read("feed-topic", { path: { tag: "writing" } }),
    "/feed": await read("feed-own", { space: "uxplanet.org" }),
  };
  const items = Object.values(feeds).join("");
  return {
    bundles: {},
    endpoints: Object.fromEntries(Object.entries(feeds).filter(([, xml]) => xml.includes("<rss")).map(([path]) => [path, []])),
    markers: { "an item has title, link, guid, dc:creator, pubDate": ["item", "title", "link", "guid", "dc:creator", "pubDate"].every((tag) => items.includes(`<${tag}`)) },
  };
}

export const site = defineSite({
  id: "medium",
  name: "Medium",
  bin: "medium-axi",
  version: VERSION,
  description: "Agent-facing CLI for Medium: stories, writers, publications and topics from Medium's feeds, and everything else as one ready call for the signed-in browser",
  origin: "https://medium.com",
  // A publication with a domain of its own has its feed there, a writer's own address is <name>.medium.com.
  hosts: { own: { origin: "https://medium.com", spaces: true } },
  sessionless: true,
  session: { requiredCookies: [] },
  hooks: {
    signedOut: () => false,
    errorOf: (response) => (response.status === 404 || response.status === 410 ? { kind: "not_found", message: "Medium has no feed there" } : response.status === 403 ? { kind: "refused", message: "Medium's check for browsers answered instead of the feed" } : undefined),
    discoverSurface,
  },
});

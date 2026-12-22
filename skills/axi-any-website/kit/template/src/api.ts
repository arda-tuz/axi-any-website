import { defineApi, page, rest } from "axi-site-kit";
import { site } from "./site.ts";

/**
 * The requests that belong to the site as a whole: who is signed in, and the pages the surface
 * reader in site.ts fetches. Everything a feature needs is declared in that feature group's own
 * `src/features/<group>/api.ts`; all of them share one operation table and one client.
 *
 * SCAFFOLD EXAMPLE: the invented bookshop's `me` endpoint, start page and script bundle.
 */
export const operations = {
  me: rest("GET", "/api/me", { surfaceKey: "/api/me", requires: ["name:string"], summary: "who is signed in", probe: true }),
  // Pages and bundles, read as text by the surface reader in site.ts.
  "page-home": page("/", { summary: "the start page" }),
  "asset-app": rest("GET", "/assets/{file}", { response: "text", summary: "the page's script bundle" }),
};

export const api = defineApi(site, operations);

import { defineApi } from "axi-site-kit";
import { site } from "../../site.ts";
import { internal, tool } from "../../ways.ts";

export const operations = {
  "share-tree": internal("loadCachedPageChunkV2", { write: false, requires: ["recordMap"], summary: "a page with every page above it, for who inherits what from where" }),
  "share-published": internal("getPublicBlocksForUser", { write: false, requires: ["recordMap"], summary: "the sites, public links and forms of the workspace" }),
  "share-domains": internal("getPublicSpaceData", { write: false, requires: ["results[].id:string"], summary: "the public addresses of the workspace" }),
  "share-domain-sites": internal("getSitesOnPublicDomain", { write: false, summary: "how many sites are published on an address" }),
  "share-requests": internal("getAccessRequests", { write: false, requires: ["accessRequestIds"], summary: "who asked for access" }),
  "share-new-user": internal("createEmailUser", { write: true, requires: ["userId:string"], summary: "the Notion account behind an email address; a new one for an address without" }),
  "share-invite": internal("inviteGuestsToSpace", { write: true, summary: "invite people to a page, with a message" }),
  "share-resolve": internal("resolveAccessRequest", { write: true, summary: "approve or reject an access request" }),
  "share-slug": internal("updatePublicPageSlug", { write: true, summary: "the last part of a site's address" }),
  "share-scan": internal("enqueueScanContentTask", { write: true, summary: "the check Notion makes before search engines may list a site" }),
  "share-domain-new": internal("createPublicDomain", { write: true, summary: "add an address for sites" }),
  "share-domain-name": internal("updatePublicDomainName", { write: true, summary: "rename an address" }),
  "share-domain-home": internal("updatePublicDomainHomePage", { write: true, summary: "the home page of an address" }),
  "share-domain-delete": internal("unpublishSitesAndDeletePublicDomain", { write: true, summary: "delete an address and unpublish its sites" }),
  "share-domain-move": internal("updateSitesAndDeletePublicDomain", { write: true, summary: "delete an address and move its sites to another" }),
  "share-groups": tool("get-groups", { write: false, summary: "groups by name" }),
  "share-teams": tool("get-teams", { write: false, summary: "teamspaces by name, with the own role" }),
};

export const api = defineApi(site, operations);

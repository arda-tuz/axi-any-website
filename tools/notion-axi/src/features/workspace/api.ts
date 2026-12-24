import { defineApi } from "axi-site-kit";
import { site } from "../../site.ts";
import { internal, official, tool } from "../../ways.ts";

export const operations = {
  "space-usage": internal("getSpaceBlockUsageV2", { write: false, summary: "how many blocks the workspace holds" }),
  "space-storage": internal("getSpaceFileStorageUsage", { write: false, summary: "how many bytes of files the workspace holds" }),
  "space-public": internal("getPublicSpaceData", { write: false, requires: ["results[].id:string"], summary: "plan, address and number of people of a workspace" }),
  "space-patch": internal("updateSpaceSettings", { write: true, summary: "change settings the page keeps out of transactions" }),
  "space-guests": internal("updateDisableGuestsOnSpace", { write: true, summary: "allow or forbid guests" }),
  "space-trusted": internal("getTrustedDomainsForSpace", { write: false, requires: ["results[]"], summary: "email domains whose people may join" }),
  "space-trust": internal("addSpaceTrustedDomain", { write: true, summary: "let the people of an email domain join" }),
  "space-untrust": internal("deleteSpaceTrustedDomain", { write: true, summary: "stop letting an email domain join" }),
  "space-export": internal("enqueueExportSpace", { write: true, summary: "have the whole workspace packed; Notion mails the address" }),
  "space-exports": internal("getActiveExportTasks", { write: false, summary: "exports that are being made" }),
  "space-create": internal("createSpace", { write: true, requires: ["spaceId:string"], summary: "a new workspace" }),
  "space-delete": internal("deleteSpace", { write: true, summary: "delete a workspace with everything in it" }),
  "space-leave": internal("removeUsersFromSpace", { write: true, summary: "leave a workspace" }),
  "space-subscription": internal("getSubscriptionData", { write: false, requires: ["type:string"], summary: "what the workspace pays for" }),
  "space-billing": internal("getBillingData", { write: false, summary: "subscription, address of the bill and invoices" }),
  "space-ai": internal("getAIUsageEligibilityV2", { write: false, summary: "used and left credits of Notion AI" }),
  "space-transcription": internal("getTranscriptionUsage", { write: false, summary: "used and left minutes of meeting notes" }),
  "space-clients": internal("listMcpClientConnections", { write: false, requires: ["clients[].clientKey:string"], summary: "programs connected through the MCP server" }),
  "space-client-off": internal("disconnectMcpClientConnection", { write: true, summary: "disconnect a program for one person or for all" }),
  "space-tokens": internal("listPersonalAccessTokensBySpace", { write: false, requires: ["tokens[].botId:string"], summary: "personal access tokens of the workspace" }),
  "space-token-name": internal("renamePersonalAccessToken", { write: true, summary: "rename a personal access token" }),
  "space-bot-off": internal("deleteBot", { write: true, summary: "delete a token or an integration" }),
  "space-bots": internal("getBotsForSpace", { write: false, summary: "integrations of the workspace" }),
  "space-external": internal("listExternalConnections", { write: false, summary: "outside services this account connected" }),
  "space-audit": internal("searchAuditLog", { write: false, summary: "the audit log" }),
  "space-emojis": internal("getCustomEmojisForSpace", { write: false, summary: "emojis of the workspace with who added them" }),
  "space-emoji-new": internal("createCustomEmoji", { write: true, requires: ["customEmojiId:string"], summary: "add an emoji" }),
  "space-emoji-edit": internal("updateCustomEmoji", { write: true, summary: "rename an emoji or give it another picture" }),
  "space-emoji-delete": internal("deleteCustomEmoji", { write: true, summary: "delete an emoji" }),
  "rest-whose": official("GET", "/v1/users/me", { summary: "the workspace the official connection belongs to" }),
  "mcp-whose": tool("get-self", { write: false, summary: "the workspace the MCP connection belongs to" }),
};

export const api = defineApi(site, operations);

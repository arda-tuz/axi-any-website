import { defineApi, rest } from "axi-site-kit";
import { site } from "../../site.ts";

const of = "/project/{project}";
/** Who may open a project: people, invitations, links, requests for access. */
export const operations = {
  members: rest("GET", `${of}/members`, { requires: ["members:array"], summary: "the people a project is shared with" }),
  invites: rest("GET", `${of}/invites`, { requires: ["invites:array"], summary: "the invitations nobody has taken yet" }),
  "link-tokens": rest("GET", `${of}/tokens`, { summary: "the two links of a project" }),
  "access-requests": rest("GET", `${of}/access-requests`, { summary: "who asks to be allowed to edit" }),
  "invite-send": rest("POST", `${of}/invite`, { summary: "invite somebody by e-mail" }),
  "invite-again": rest("POST", `${of}/invite/{invite}/resend`, { body: "none", response: "text", summary: "send an invitation again" }),
  "invite-revoke": rest("DELETE", `${of}/invite/{invite}`, { response: "text", summary: "take an invitation back" }),
  "invite-accept": rest("POST", `${of}/invite/token/{token}/accept`, { body: "none", response: "text", summary: "accept an invitation to somebody else's project" }),
  "member-role": rest("PUT", `${of}/users/{user}`, { response: "text", summary: "change what a person may do" }),
  "member-remove": rest("DELETE", `${of}/users/{user}`, { response: "text", summary: "take a person out of a project" }),
  "owner-change": rest("POST", `${of}/transfer-ownership`, { response: "text", summary: "make another person the owner" }),
  "link-switch": rest("POST", `${of}/settings/admin`, { response: "text", summary: "turn the links of a project on or off" }),
  "access-ask": rest("POST", `${of}/request-access`, { response: "text", summary: "ask the owner to be allowed to edit" }),
  "access-grant": rest("POST", `${of}/access-requests/{user}/grant`, { response: "text", summary: "grant a request for access" }),
  "access-decline": rest("DELETE", `${of}/access-requests/{user}`, { body: "json", response: "text", summary: "decline a request for access" }),
};

export const api = defineApi(site, operations);

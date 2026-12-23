import type { Fake } from "axi-site-kit/testing";
import { ADA, CEM, deskOf, ME, newId, segment, type Json, type Overleaf } from "../../../test/e2e/overleaf.ts";

export const TOKEN = "invite-token-9";
/** The account: its plan, addresses, notices, contacts, the settings of the editor and the words of its spelling check. */
export default function install(fake: Fake): Overleaf {
  const { site, on, of } = deskOf(fake);
  site.notices = [{ _id: newId(), templateKey: "notification_project_invite", messageOpts: { userName: "Cem Örnek", projectName: "Joint grant", projectId: newId(), token: TOKEN } }, { _id: newId(), html: "Your <b>institution</b> has a plan" }];
  on("features", () => ({ collaborators: 1, versioning: false, dropbox: false, github: false, gitBridge: false, compileTimeout: 10, compileGroup: "standard", references: false, trackChanges: false, mendeley: false, zotero: false, referencesSearch: false, symbolPalette: false, papers: false, aiUsageQuota: "free", offlineMode: false }));
  on("emails", () => [{ _id: newId(), email: ME.email, createdAt: "2026-01-05T08:00:00.000Z", confirmedAt: "2026-01-05T08:05:00.000Z", default: true }]);
  on("contacts", () => ({ contacts: [ADA, CEM].map((one) => ({ ...one, type: "user" })) }));
  on("notifications", () => site.notices);
  on("notification-dismiss", (request) => {
    site.notices = site.notices.filter((one) => one._id !== segment(request, 2));
    return "OK";
  });
  on("system-messages", () => [{ _id: "5e00000000000000000000ff", content: "Maintenance on Sunday" }]);
  on("mail-prefs", (request) => site.projects.get(segment(request, 4))?.mails);
  on("mail-prefs-set", (request) => void Object.assign(site.projects.get(segment(request, 4))?.mails as Json, request.body));
  on("settings-set", (request) => (Object.assign(site.settings, request.body), "OK"));
  on("word-learn", (request) => void site.words.push((request.body as Json).word));
  on("word-forget", (request) => void (site.words = site.words.filter((one) => one !== (request.body as Json).word)));
  void of;
  return site;
}

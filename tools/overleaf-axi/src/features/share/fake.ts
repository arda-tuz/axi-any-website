import type { Fake } from "axi-site-kit/testing";
import { BOB, CEM, deskOf, ME, newId, NOT_FOUND, refuse, segment, type Json, type Overleaf, type Project } from "../../../test/e2e/overleaf.ts";

/** Who may open a project. Members, invitations, links and requests are told to the owner alone. */
export default function install(fake: Fake): Overleaf {
  const { site, on, of } = deskOf(fake);
  const thesis = site.named("Sample thesis");
  thesis.asks.push(BOB);
  const owned = (id: string, answer: (project: Project, request: Parameters<Parameters<typeof of>[1]>[1]) => unknown): void => of(id, (project, request) => (project.level === "owner" ? answer(project, request) : refuse(403, { message: "restricted" })));
  const under = ({ id, ...rest }: Json): Json => ({ _id: id, ...rest });
  owned("members", (project) => ({ members: project.members.map(({ who, may }) => ({ ...under(who), privileges: may })) }));
  owned("invites", (project) => ({ invites: project.invites }));
  owned("link-tokens", () => ({ readAndWrite: "1234567890editlink", readOnly: "viewlink" }));
  owned("access-requests", (project) => ({ editAccessRequests: project.asks.map((one) => ({ user: under(one), requestedPrivilegeLevel: "readAndWrite", requestedAt: "2026-03-05T08:00:00.000Z" })) }));
  owned("invite-send", (project, request) => {
    const { email, privileges } = request.body as Json;
    if (!/@.+\./.test(email)) return refuse(400, { errorReason: "invalid_email" });
    if (email === ME.email) return { invite: null, error: "cannot_invite_self" };
    // One person beside the owner may edit on the free plan.
    if (privileges !== "readOnly" && project.members.some(({ may }) => may !== "readOnly")) return { invite: null };
    const invite = { _id: newId(), email, privileges, createdAt: "2026-03-05T09:00:00.000Z", expires: "2026-04-04T09:00:00.000Z" };
    project.invites.push(invite);
    return { invite };
  });
  const invited = (project: Project, request: { path: string }): Json => project.invites.find((one) => one._id === request.path.split("/")[4]);
  owned("invite-again", (project, request) => (invited(project, request) ? { status: 201, body: "Created" } : NOT_FOUND));
  owned("invite-revoke", (project, request) => void (project.invites = project.invites.filter((one) => one !== invited(project, request))));
  owned("member-role", (project, request) => {
    const one = project.members.find(({ who }) => who.id === segment(request, 4));
    return one ? void (one.may = (request.body as Json).privilegeLevel) : NOT_FOUND;
  });
  owned("member-remove", (project, request) => void (project.members = project.members.filter(({ who }) => who.id !== segment(request, 4))));
  owned("owner-change", (project, request) => {
    const next = project.members.find(({ who }) => who.id === (request.body as Json).user_id);
    if (!next) return NOT_FOUND;
    project.members = [...project.members.filter((one) => one !== next), { who: ME, may: "readAndWrite" }];
    Object.assign(project, { owner: next.who, level: "readAndWrite" });
    return undefined;
  });
  owned("link-switch", (project, request) => void (project.link = (request.body as Json).publicAccessLevel));
  of("access-ask", () => undefined);
  const settled = (project: Project, request: { path: string }, may?: string): void => {
    const who = project.asks.find((one) => one.id === request.path.split("/")[4]);
    project.asks = project.asks.filter((one) => one !== who);
    if (who && may) project.members.push({ who, may });
  };
  owned("access-grant", (project, request) => settled(project, request, (request.body as Json).privilegeLevel));
  owned("access-decline", (project, request) => settled(project, request));
  on("invite-accept", (request) => {
    if (segment(request, 5) !== "good-token") return NOT_FOUND;
    const project = site.make("Joint grant", { "main.tex": "x\n" }, { owner: CEM, level: "readAndWrite" });
    site.projects.delete(project.id);
    site.projects.set(segment(request, 2), Object.assign(project, { id: segment(request, 2) }));
    return undefined;
  });
  return site;
}

import type { Fake } from "axi-site-kit/testing";
import { deskOf, ME, NOT_FOUND, segment, type Json, type Overleaf } from "../../../test/e2e/overleaf.ts";

/** The chat of a project, newest first. */
export default function install(fake: Fake): Overleaf {
  const { site, of } = deskOf(fake);
  of("chat", (project, { query }) => project.chat.filter((one) => !query.before || one.timestamp < Number(query.before)).slice(0, Number(query.limit)));
  of("chat-send", (project, request) => void project.chat.unshift(site.message((request.body as Json).content, ME)));
  of("chat-edit", (project, request) => {
    const one = project.chat.find((each) => each.id === segment(request, 4));
    return one ? void Object.assign(one, { content: (request.body as Json).content, edited_at: one.timestamp + 60_000 }) : NOT_FOUND;
  });
  of("chat-delete", (project, request) => void (project.chat = project.chat.filter((one) => one.id !== segment(request, 4))));
  return site;
}

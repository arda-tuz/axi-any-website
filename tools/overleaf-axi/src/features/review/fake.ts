import type { Fake } from "axi-site-kit/testing";
import { deskOf, ME, NOT_FOUND, refuse, segment, type Json, type Overleaf } from "../../../test/e2e/overleaf.ts";

/** Comments and tracked changes: the messages here, the marks in the text in `overleaf.ts`. */
export default function install(fake: Fake): Overleaf {
  const { site, of } = deskOf(fake);
  of("threads", (project) => project.threads);
  of("ranges", (project) => site.files(project).filter(([, node]) => node.kind === "doc").map(([, node]) => ({ id: node.id, ranges: { ...(node.comments.length ? { comments: node.comments } : {}), ...(node.changes.length ? { changes: node.changes } : {}) } })));
  of("comment-say", (project, request) => {
    // The first message makes the comment; the words it is about come over the live channel.
    const thread = (project.threads[segment(request, 4)] ??= { messages: [] });
    thread.messages.push(site.message((request.body as Json).content, ME));
  });
  of("comment-edit", (project, request) => {
    const one = project.threads[segment(request, 4)]?.messages.find((each) => each.id === segment(request, 6));
    return !one ? NOT_FOUND : one.user_id === ME.id ? void Object.assign(one, { content: (request.body as Json).content, edited_at: one.timestamp + 60_000 }) : refuse(403, { message: "restricted" });
  });
  of("comment-unsay", (project, request) => {
    const thread = project.threads[segment(request, 4)];
    return thread ? void (thread.messages = thread.messages.filter((one) => one.id !== segment(request, 6))) : NOT_FOUND;
  });
  // /project/<p>/doc/<d>/thread/<t>[/resolve]
  for (const [id, resolved] of [["comment-resolve", true], ["comment-reopen", false]] as const)
    of(id, (project, request) => {
      const thread = project.threads[segment(request, 6)];
      if (!thread) return NOT_FOUND;
      if (resolved) thread.resolved = true;
      else delete thread.resolved;
      return undefined;
    });
  of("comment-delete", (project, request) => {
    const doc = project.nodes.get(segment(request, 4));
    if (!doc) return NOT_FOUND;
    doc.comments = doc.comments.filter((one) => one.op.t !== segment(request, 6));
    delete project.threads[segment(request, 6)];
    return undefined;
  });
  of("changes-accept", (project, request) => {
    const doc = project.nodes.get(segment(request, 4));
    return doc ? void (doc.changes = doc.changes.filter((one) => !(request.body as Json).change_ids.includes(one.id))) : NOT_FOUND;
  });
  of("changes-track", (project, request) => (project.mayTrack ? void (project.tracking = (request.body as Json).on) : refuse(403, { message: "restricted" })));
  return site;
}

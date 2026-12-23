import type { Fake } from "axi-site-kit/testing";
import { deskOf, ME, newId, NOT_FOUND, refuse, segment, zip, type Json, type Overleaf, type Project } from "../../../test/e2e/overleaf.ts";

/** The history of a project out of its kept versions. */
export default function install(fake: Fake): Overleaf {
  const { site, of } = deskOf(fake);
  const newest = (project: Project): number => project.versions.length - 1;
  /** Two pages, so that whoever wants all has to go on. */
  of("updates", (project, { query }) => {
    const from = query.before ? Number(query.before) : newest(project);
    const last = Math.max(1, from - Math.min(4, Number(query.min_count)) + 1);
    const updates = Array.from({ length: Math.max(0, from - last + 1) }, (_, i) => site.update(project, from - i));
    return { updates, ...(last > 1 ? { nextBeforeTimestamp: last - 1 } : {}) };
  });
  // A version that does not exist is a fault of Overleaf's own server.
  of("tree-diff", (project, { query }) => (Number(query.to) > newest(project) ? refuse(500, "Internal Server Error") : { diff: site.compare(project, Number(query.from), Number(query.to)) }));
  of("text-diff", (project, { query }) => {
    const [old, now] = [query.from, query.to].map((v) => project.versions[Number(v)]?.files.get(String(query.pathname)));
    if (now?.editable === false || old?.editable === false) return { diff: { binary: true } };
    const [a, b] = [old, now].map((one) => one?.content.toString("utf8") ?? "") as [string, string];
    if (a === b) return { diff: a ? [{ u: a }] : [] };
    let [head, tail] = [0, 0];
    while (head < Math.min(a.length, b.length) && a[head] === b[head]) head += 1;
    while (tail < Math.min(a.length, b.length) - head && a.at(-1 - tail) === b.at(-1 - tail)) tail += 1;
    const meta = { users: [ME], start_ts: 1, end_ts: 2 };
    return { diff: [{ u: a.slice(0, head) }, { d: a.slice(head, a.length - tail), meta }, { i: b.slice(head, b.length - tail), meta }, { u: a.slice(a.length - tail) }].filter((one) => Object.values(one)[0]) };
  });
  of("version-files", (project, request) => {
    const version = project.versions[Number(segment(request, 4))];
    return version ? { status: 200, body: zip([...version.files.values()].map((one) => [one.path, one.content])) } : NOT_FOUND;
  });
  of("labels", (project) => project.labels);
  of("label-new", (project, request) => {
    const { comment, version } = request.body as Json;
    const label = { id: newId(), comment, version, user_id: ME.id, created_at: "2026-03-03T10:00:00.000Z", user_display_name: "Sam Sample" };
    project.labels.push(label);
    return label;
  });
  of("label-delete", (project, request) => void (project.labels = project.labels.filter((one) => one.id !== segment(request, 4))));
  const back = (project: Project, request: { body: unknown }): unknown => {
    const { version, pathname } = request.body as Json;
    const old = project.versions[version]?.files.get(pathname);
    if (!old) return NOT_FOUND;
    const node = site.put(project, pathname, old.content);
    site.commit(project, ME, { kind: "file-restore", version, path: pathname, timestamp: "2026-03-03T10:00:00.000Z" });
    return { type: node.kind, id: node.id };
  };
  of("file-restore", back);
  of("file-revert", back);
  of("project-revert", (project, request) => {
    const { version } = request.body as Json;
    const old = project.versions[version];
    if (!old) return NOT_FOUND;
    for (const [path, node] of site.files(project)) if (!old.files.has(path)) site.drop(project, node.id);
    const made = [...old.files.values()].map((one) => ({ path: one.path, node: site.put(project, one.path, one.content) }));
    site.commit(project, ME, { kind: "project-restore", version });
    return made.map(({ path, node }) => ({ id: node.id, type: node.kind, path }));
  });
  return site;
}

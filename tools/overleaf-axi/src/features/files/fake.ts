import type { Fake } from "axi-site-kit/testing";
import { deskOf, hashOf, mayEdit, NOT_FOUND, refuse, segment, type Json, type Node, type Overleaf, type Project } from "../../../test/e2e/overleaf.ts";

/** What the file tree of the editor does: folders, renaming, moving, links to elsewhere. Reading, writing and deleting are in `overleaf.ts`. */
export default function install(fake: Fake): Overleaf {
  const { site, of } = deskOf(fake);
  const free = (project: Project, parent: string, name: string): boolean => ![...project.nodes.values()].some((one) => one.parent === parent && one.name === name);
  const place = (project: Project, node: Node, to: Partial<Node>) => {
    const next = { ...node, ...to };
    if (!free(project, next.parent, next.name)) return refuse(400, "file already exists");
    Object.assign(node, to);
    site.commit(project);
    return undefined;
  };
  of("folder-new", (project, request) => {
    const { name, parent_folder_id: parent } = request.body as Json;
    if (!free(project, parent, name)) return refuse(400, "file already exists");
    return mayEdit(project) ?? { name, _id: site.add(project, { name, parent, kind: "folder" }).id, docs: [], fileRefs: [], folders: [] };
  });
  of("entity-rename", (project, request) => {
    const node = project.nodes.get(segment(request, 4));
    const { name } = request.body as Json;
    return !node ? NOT_FOUND : /[/\\*]/.test(name) ? refuse(400, "invalid element name") : place(project, node, { name });
  });
  of("entity-move", (project, request) => {
    const node = project.nodes.get(segment(request, 4));
    return node ? place(project, node, { parent: (request.body as Json).folder_id }) : NOT_FOUND;
  });
  of("file-blob", (project, request) => {
    const node = [...project.nodes.values()].find((one) => one.data && hashOf(one.data) === segment(request, 4));
    return node ? { status: 200, body: node.data } : NOT_FOUND;
  });
  /** What the other end of a link holds now. */
  const fetched = (data: Json): Buffer | undefined => {
    if (data.url) return Buffer.from(`fetched from ${data.url}, time ${(times += 1)}\n`);
    const other = site.projects.get(data.source_project_id) as Project;
    if (data.build_id) return site.builds.get(data.build_id)?.files.get(data.source_output_file_path);
    const node = site.find(other, String(data.source_entity_path).slice(1));
    return node && site.content(node);
  };
  let times = 0;
  of("file-link", (project, request) => {
    const { name, parent_folder_id: parent, provider, data } = request.body as Json;
    if (!free(project, parent, name)) return refuse(400, "file already exists");
    const got = fetched(data);
    if (!got) return refuse(404, "Source file not found");
    const node = site.add(project, { name, parent, kind: "file", data: got, linked: { provider, ...data } });
    site.commit(project);
    return { new_file_id: node.id };
  });
  of("file-refresh", (project, request) => {
    const node = project.nodes.get(segment(request, 4));
    if (!node?.linked) return NOT_FOUND;
    project.nodes.delete(node.id);
    const fresh = site.add(project, { name: node.name, parent: node.parent, kind: "file", data: fetched(node.linked) as Buffer, linked: node.linked });
    site.commit(project);
    return { new_file_id: fresh.id };
  });
  return site;
}

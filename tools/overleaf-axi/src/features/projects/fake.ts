import type { Fake } from "axi-site-kit/testing";
import { deskOf, ME, partsOf, refuse, unzip, zip, type Json, type Overleaf, type Project } from "../../../test/e2e/overleaf.ts";

/** What the list of projects and its buttons do, and the settings of a project. */
export default function install(fake: Fake): Overleaf {
  const { site, on, of } = deskOf(fake);
  const owner = { first_name: ME.first_name, last_name: ME.last_name, email: ME.email, _id: ME.id };
  const born = (project: Project): Json => ({ project_id: project.id, owner });
  on("project-new", (request) => {
    const { projectName, template } = request.body as Json;
    return born(site.make(projectName, template === "example" ? { "main.tex": "\\section{Example}\n", "sample.bib": "@book{a}\n", "frog.jpg": Buffer.from([255, 216, 255]) } : { "main.tex": "\\documentclass{article}\n" }));
  });
  on("project-zip", async (request) => {
    const { data } = await partsOf(request);
    const files = unzip(data);
    // Overleaf takes the \title of the main file for a name, whatever the zip is called.
    const title = /\\title\{([^}]*)\}/.exec(String(files["main.tex"]))?.[1];
    return { status: 200, body: { project_id: site.make(title ?? "Untitled", files).id } };
  });
  on("project-import", async (request) => ({ status: 200, body: { project_id: site.make((await partsOf(request)).name.replace(/\.\w+$/, ""), { "main.tex": `imported as ${request.query.type}\n` }).id } }));
  of("project-clone", (project, request) => {
    const copy = site.make((request.body as Json).projectName, Object.fromEntries(site.files(project).map(([path, node]) => [path, site.content(node)])));
    return { name: copy.name, lastUpdated: new Date(copy.changed).toISOString(), ...born(copy) };
  });
  of("project-rename", (project, request) => {
    if (project.level !== "owner") return refuse(403, { message: "restricted" });
    project.name = (request.body as Json).newProjectName;
    return "OK";
  });
  for (const [id, change] of Object.entries({ "project-archive": { archived: true, trashed: false }, "project-unarchive": { archived: false }, "project-trash": { trashed: true, archived: false }, "project-untrash": { trashed: false } })) of(id, (project) => (Object.assign(project, change), "OK"));
  // Deleting works from the trash alone.
  of("project-delete", (project) => (project.trashed ? (site.projects.delete(project.id), "OK") : refuse(403, "Forbidden: not in the trash")));
  of("project-leave", (project) => void site.projects.delete(project.id));
  of("project-settings", (project, request) => {
    const { compiler, rootDocId, imageName, spellCheckLanguage } = request.body as Json;
    // A value that Overleaf does not know is an error without a word.
    if (spellCheckLanguage === "tr") return { status: 500, headers: { "content-type": "text/plain" }, body: "", unchecked: true };
    Object.assign(project, compiler ? { compiler } : {}, rootDocId ? { main: rootDocId } : {}, imageName ? { image: imageName } : {}, spellCheckLanguage === undefined ? {} : { spelling: spellCheckLanguage });
  });
  of("project-words", (project, { query }) => {
    const known = !query.file || site.find(project, String(query.file));
    return { texcount: known ? { encode: "ascii", textWords: 781, headWords: 66, outside: 11, headers: 14, elements: 2, mathInline: 6, mathDisplay: 1, errors: 0, messages: "" } : { encode: "ascii", textWords: 0, headWords: 0, outside: 0, headers: 0, elements: 0, mathInline: 0, mathDisplay: 0, errors: 1, messages: "File not found" } };
  });
  on("projects-zips", ({ query }) => ({ status: 200, body: zip(String(query.project_ids).split(",").map((id): [string, Buffer] => { const one = site.projects.get(id) as Project; return [`${one.name}.zip`, zip(site.files(one).map(([path, node]) => [path, site.content(node)]))]; })) }));
  return site;
}

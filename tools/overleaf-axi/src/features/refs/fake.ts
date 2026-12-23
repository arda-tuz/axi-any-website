import type { Fake } from "axi-site-kit/testing";
import { deskOf, type Json, type Overleaf, type Project } from "../../../test/e2e/overleaf.ts";

/** The bibliography of a project: Overleaf's index of its .bib files, and what writes into them. */
export default function install(fake: Fake): Overleaf {
  const { site, of } = deskOf(fake);
  const bib = (project: Project) => site.find(project, "refs.bib") ?? site.put(project, "refs.bib", "");
  const free = (project: Project, key: string): string => (site.references(project).some((one) => one.key === key) ? `${key}a` : key);
  const append = (project: Project, text: string): void => {
    const doc = bib(project);
    site.apply(doc, [{ p: (doc.text as string).length, i: text }]);
    site.commit(project);
  };
  of("refs-list", (project, { query }) => {
    const all = site.references(project).filter((one) => !query.search || JSON.stringify(one).toLowerCase().includes(String(query.search).toLowerCase()));
    const from = Number(query.cursor ?? 0);
    return { items: all.slice(from, from + 1), count: all.length, ...(all.length > from + 1 ? { nextCursor: String(from + 1) } : {}) };
  });
  of("refs-add", (project, request) => {
    const { bibtex } = request.body as Json;
    const key = /\{\s*([^,\s]+)/.exec(bibtex)?.[1] as string;
    // A key that this file has already is answered in the same way, and nothing is written.
    if (!new RegExp(`@\\w+\\{\\s*${key}\\s*,`).test(bib(project).text as string)) append(project, `${bibtex}\n`);
    return { citationKey: key, filePath: "/refs.bib" };
  });
  of("refs-new", (project, request) => {
    const keys = (request.body as Json).entries.map((one: Json) => {
      const key = free(project, one.key);
      append(project, `@${one.type}{${key},\n${one.fields.map((field: Json) => `  ${field.name} = {${field.editableValue}}`).join(",\n")}\n}\n`);
      return key;
    });
    return { status: 201, body: { keys, filePath: "/refs.bib", references: site.references(project).filter((one) => keys.includes(one.key)) } };
  });
  of("refs-dois", (project, request) => ({ dois: (request.body as Json).dois.filter((doi: string) => bib(project).text?.toLowerCase().includes(doi.toLowerCase())) }));
  return site;
}

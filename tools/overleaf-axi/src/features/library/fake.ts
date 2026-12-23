import type { Fake } from "axi-site-kit/testing";
import { deskOf, newId, NOT_FOUND, segment, type Json, type Overleaf } from "../../../test/e2e/overleaf.ts";

/** The own library: what changes it. Its list is in `overleaf.ts`, because the bibliography of a project takes from it too. */
export default function install(fake: Fake): Overleaf {
  const { site, on } = deskOf(fake);
  const at = "2026-03-04T12:00:00.000Z";
  let asked: string[] = [];
  on("lib-add", (request) => {
    const items = (request.body as Json).entries.map((one: Json) => ({ id: newId(), ...one, updatedAt: at }));
    site.library.push(...items);
    return { status: 201, body: { items } };
  });
  on("lib-edit", (request) => {
    const one = site.library.find((each) => each.id === segment(request, 3));
    return one ? Object.assign(one, request.body, { updatedAt: at }) : NOT_FOUND;
  });
  on("lib-delete", (request) => {
    const { ids, permanent } = request.body as Json;
    // For good only out of the trash.
    const from = permanent ? "trash" : "library";
    const chosen = site[from].filter((one) => ids.includes(one.id));
    site[from] = site[from].filter((one) => !ids.includes(one.id));
    if (!permanent) site.trash.push(...chosen);
    return { deletedCount: chosen.length };
  });
  on("lib-restore", (request) => {
    const chosen = site.trash.filter((one) => (request.body as Json).ids.includes(one.id));
    site.trash = site.trash.filter((one) => !chosen.includes(one));
    site.library.push(...chosen);
    return { restoredCount: chosen.length };
  });
  on("lib-file", (request) => {
    asked = (request.body as Json).ids;
    return { downloadUrl: "/library/references/download/file-1" };
  });
  on("library-file", () => ({ status: 200, body: site.library.filter((one) => asked.includes(one.id)).map((one) => `@${one.type}{${one.key}}\n`).join("") }));
  return site;
}

import type { Fake } from "axi-site-kit/testing";
import { deskOf, ME, newId, NOT_FOUND, segment, type Json, type Overleaf } from "../../../test/e2e/overleaf.ts";

/** What changes the tags. Their list is in `overleaf.ts`. */
export default function install(fake: Fake): Overleaf {
  const { site, on } = deskOf(fake);
  on("tag-new", (request) => {
    const tag = { _id: newId(), user_id: ME.id, ...(request.body as Json), project_ids: [] };
    site.tags.push(tag);
    return tag;
  });
  const one = (id: string, change: (tag: Json, body: Json) => void): void =>
    on(id, (request) => {
      const tag = site.tags.find((each) => each._id === segment(request, 2));
      return tag ? void change(tag, request.body) : NOT_FOUND;
    });
  one("tag-edit", (tag, body) => Object.assign(tag, body));
  one("tag-delete", (tag) => (site.tags = site.tags.filter((each) => each !== tag)));
  one("tag-put", (tag, { projectIds }) => (tag.project_ids = [...new Set([...tag.project_ids, ...projectIds])]));
  one("tag-take", (tag, { projectIds }) => (tag.project_ids = tag.project_ids.filter((id: string) => !projectIds.includes(id))));
  return site;
}

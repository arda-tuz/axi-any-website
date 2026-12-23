import { defineApi, page, type Operation } from "axi-site-kit";
import { site } from "../../site.ts";

/** The gallery of templates and examples. */
const make = page("/project/new/template", { summary: "make a project from a template" });
export const operations = {
  "gallery-tag": page("/gallery/tagged/{tag}/page/{number}", { summary: "templates and examples with a tag" }),
  "gallery-recent": page("/latex/templates/recent/page/{number}", { summary: "the newest templates" }),
  "gallery-item": page("/latex/templates/{slug}/{code}", { summary: "one template" }),
  "gallery-front": page("/latex/templates", { summary: "the categories and tags of the gallery" }),
  // Answered with a redirect to the new project, which a page follows: the id stands in the editor's page.
  "template-use": { ...make, method: "POST", body: "json", write: true } satisfies Operation as Operation,
};

export const api = defineApi(site, operations);

import { defineApi, page, rest, type Operation } from "axi-site-kit";
import { site } from "../../site.ts";

/** A page as Markdown. One request for each depth: a slash inside a value of a path would be sent as `%2F`. */
const docs = (path: string): Operation => rest("GET", path, { host: "docs", tokens: false, response: "text", surfaceKey: "/learn", summary: "one page of the help on the editor, as Markdown" });

/** Overleaf's own help: LaTeX explained on its site, the editor explained on docs.overleaf.com. */
export const operations = {
  "learn-page": page("/learn/{section}/{page}", { summary: "one page of the help on LaTeX" }),
  "docs-page": docs("/{a}"),
  "docs-page-2": docs("/{a}/{b}"),
  "docs-page-3": docs("/{a}/{b}/{c}"),
  "docs-page-4": docs("/{a}/{b}/{c}/{d}"),
  "docs-page-5": docs("/{a}/{b}/{c}/{d}/{e}"),
};
export const api = defineApi(site, operations);

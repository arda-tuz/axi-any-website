import { defineApi } from "axi-site-kit";
import { site } from "../../site.ts";
import { internal, official } from "../../ways.ts";
import { operations as shared } from "../../api.ts";

export const operations = {
  // `shallow` stops at the pages inside a page: without it their whole content comes along.
  "block-subtree": internal("loadBlockSubtree", { write: false, requires: ["subtreeRecordMap"], summary: "a page or block with everything in it, closed toggles too, and its comments" }),
  "block-restore": internal("restoreRecord", { write: true, summary: "bring a deleted block back" }),
  "block-purge": internal("purgeRecordTree", { write: true, summary: "delete a block for good" }),
  "rest-block": official("GET", "/v1/blocks/{id}", { summary: "a block as the official API writes it" }),
  "rest-block-children": official("GET", "/v1/blocks/{id}/children", { requires: ["results[].id:string"], summary: "the blocks right inside a page or block" }),
  "rest-block-append": official("PATCH", "/v1/blocks/{id}/children", { requires: ["results[].id:string"], summary: "put new blocks into a page or block, at a place" }),
  "rest-block-update": official("PATCH", "/v1/blocks/{id}", { requires: ["id:string"], summary: "change a block" }),
  "rest-block-delete": official("DELETE", "/v1/blocks/{id}", { requires: ["id:string"], summary: "move a block to the trash" }),
  "rest-page-markdown-insert": official("PATCH", "/v1/pages/{id}/markdown", { summary: "put markdown into a page" }),
  records: shared.records,
  transact: shared.transact,
};

export const api = defineApi(site, operations);

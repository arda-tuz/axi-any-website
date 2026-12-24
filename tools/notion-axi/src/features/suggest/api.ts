import { defineApi } from "axi-site-kit";
import { operations as shared } from "../../api.ts";
import { site } from "../../site.ts";

/** Suggested edits are records like any other: read with their page, made and decided by one transaction. The tools of the MCP server for them want a Business plan. */
export const operations = { records: shared.records, transact: shared.transact };

export const api = defineApi(site, operations);

import { defineApi } from "axi-site-kit";
import { operations as shared } from "../../api.ts";
import { site } from "../../site.ts";
import { internal, official, tool } from "../../ways.ts";

export const operations = {
  "rest-rows": official("POST", "/v1/data_sources/{id}/query", { write: false, requires: ["results[].id:string"], summary: "rows of a data source: filter, order, columns, archived ones" }),
  "rest-row-create": official("POST", "/v1/pages", { summary: "a new row with its properties, content and template" }),
  "rest-database-create": official("POST", "/v1/databases", { summary: "a new database with its first data source" }),
  "rest-database-update": official("PATCH", "/v1/databases/{id}", { summary: "title, description, icon, cover, inline, lock, place or trash of a database" }),
  "rest-source-create": official("POST", "/v1/data_sources", { summary: "one more data source in a database" }),
  "rest-source-update": official("PATCH", "/v1/data_sources/{id}", { summary: "properties, title, icon, database or trash of a data source" }),
  "rest-source-now": official("GET", "/v1/data_sources/{id}", { summary: "a data source as it is this moment, after a change" }),
  "rest-templates": official("GET", "/v1/data_sources/{id}/templates", { summary: "the templates of a data source" }),
  "rest-view": official("GET", "/v1/views/{id}", { summary: "a view with its filter, order, quick filters and settings" }),
  "mcp-query": tool("query-data-sources", { write: false, summary: "rows by SQL, by a filter or by a saved view" }),
  "mcp-create-rows": tool("create-pages", { write: true, summary: "up to 100 rows or a template in one request" }),
  "mcp-create-database": tool("create-database", { write: true, summary: "a new database from a CREATE TABLE statement or of a type of its own" }),
  "mcp-update-source": tool("update-data-source", { write: true, summary: "properties by DDL statements, title, description, page layout of a data source" }),
  "mcp-delete-databases": tool("delete-databases", { write: true, summary: "databases into the trash, up to 20 in one request" }),
  "mcp-db-duplicate": tool("duplicate-page", { write: true, summary: "a copy of a page or database" }),
  "query-collection": internal("queryCollection", { write: false, requires: ["result.reducerResults"], summary: "counts, sums and groups over the rows of a data source" }),
  "db-purge": internal("deleteContentRecords", { write: true, summary: "records gone for good, in the trash or not, several in one request" }),
  "db-restore": internal("restoreRecord", { write: true, summary: "a record back from the trash" }),
  "mcp-create-view": tool("create-view", { write: true, summary: "a new view, also of a data source of another database" }),
  "automation-button": internal("createButtonPropertyAutomation", { write: true, summary: "the automation behind a new button property" }),
  "automation-create": internal("createDatabaseAutomation", { write: true, summary: "a new automation of a database" }),
  "automation-save": internal("saveDatabaseAutomationDefinition", { write: true, summary: "name, trigger, actions and state of an automation" }),
  "automation-enable": internal("setAutomationEnabled", { write: true, summary: "turn an automation on or off" }),
  "automation-delete": internal("deleteDatabaseAutomation", { write: true, summary: "delete an automation" }),
  "automation-action-add": internal("createAutomationAction", { write: true, summary: "one more action of a button" }),
  "automation-action-delete": internal("deleteAutomationAction", { write: true, summary: "take one action away from a button" }),
  "template-repeat": internal("mutateRecurrenceAutomation", { write: true, summary: "make a template repeat, change when, or stop it" }),
  "form-data": internal("getFormData", { write: false, summary: "a form with its questions" }),
  "form-submit": internal("submitForm", { write: true, summary: "send one answer to a form" }),
};

/** The group's own requests and the shared ones it uses, so that a change can have steps of both. */
export const api = defineApi(site, { ...shared, ...operations });

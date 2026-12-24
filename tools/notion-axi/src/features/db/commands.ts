import type { Group } from "axi-site-kit";
import { automation, automations } from "./automations.ts";
import { form, submit } from "./forms.ts";
import { get } from "./get.ts";
import { query } from "./query.ts";
import { add, set } from "./rows.ts";
import { create, duplicate, edit, features, propertyCommand, purge, remove, restore, sourceCommand } from "./structure.ts";
import { template, templates } from "./templates.ts";

const db: Group = {
  name: "db",
  summary: "Databases: properties, rows, queries, templates, automations, forms",
  subcommands: { get, query, add, set, create, edit, property: propertyCommand, source: sourceCommand, features, templates, template, automations, automation, form, submit, duplicate, delete: remove, restore, purge },
  fallback: "get",
};
export default db;

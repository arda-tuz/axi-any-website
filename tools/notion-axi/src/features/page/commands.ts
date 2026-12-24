import type { Group } from "axi-site-kit";
import { analytics, export_, get, links, task, translate } from "./read.ts";
import { create, delete_, duplicate, edit, look, move, notify, purge, restore, set, template, verify, wiki } from "./write.ts";

const page: Group = {
  name: "page",
  summary: "Read, make, change, move, copy, delete, export pages",
  subcommands: { get, create, edit, set, look, move, duplicate, delete: delete_, restore, purge, template, links, export: export_, analytics, notify, verify, wiki, translate, task },
  fallback: "get",
};

export default page;

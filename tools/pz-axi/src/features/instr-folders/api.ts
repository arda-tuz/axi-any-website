import { defineApi } from "axi-site-kit";
import { piazzaRpc } from "../../api.ts";
import { site } from "../../site.ts";

/**
 * The requests of the instr-folders group: Manage Folders of Manage Class. The page is the Manage
 * Class document (the class's `folders` and `config.disable_folders` in `window.USER`); adding,
 * nesting, reordering and deleting send the WHOLE folder list with the class's partial
 * `network.update` (src/manage-class.ts),
 * a rename has a request of its own.
 */
export const operations = {
  // A folder's Edit, Save: the old and the new full name (`parent∕child` for a subfolder). Answers the class's folder list after it.
  "instr-folders-rename": piazzaRpc("network.rename_folder", {
    write: true,
    requires: ["[]:string"],
    summary: "rename a folder of a class (posts keep it under the new name); answers the folder list",
  }),
};

export const api = defineApi(site, operations);

import { defineApi } from "axi-site-kit";
import { site } from "../../site.ts";

/**
 * The requests of the instr-qa-settings group: Customize Q&A of Manage Class. The page is the
 * Manage Class document (its `window.USER` carries every Q&A setting of the class); a setting is
 * saved with the class's partial `network.update`, sent by src/manage-class.ts.
 */
export const operations = {
};

export const api = defineApi(site, operations);

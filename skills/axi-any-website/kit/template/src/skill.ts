import { defineSkills } from "axi-site-kit";
import { api } from "./api.ts";

/**
 * What the two generated skills say about THIS site as a whole. Each feature group adds its own
 * part with a `skill.ts`; everything else in the skills (the command tables, the safety lines,
 * the rules every site CLI shares, the error table, the repair procedure) comes from the
 * commands and from the kit. After a change here or in a command: `npm run build:skills`.
 */
export default defineSkills({
  api,
  usage: {
    description:
      "Read and change what __SITE_NAME__ shows through the __BIN__ CLI: browse and search the catalogue, look at one book with its reviews, rename a book, download its sample. Use whenever a task involves __SITE_NAME__, even if the user only names the site.",
    rules: [],
  },
  maintain: {
    facts: [{ fact: "A request without the `sid` cookie is answered with HTTP 401 or a redirect to `/login`", reliesOn: "`signedOut` in `src/site.ts`" }],
  },
});

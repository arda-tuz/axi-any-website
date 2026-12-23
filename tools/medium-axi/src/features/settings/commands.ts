import { flagString, type Group } from "axi-site-kit";
import { shows } from "../../by-page.ts";

const TABS = ["account", "publishing", "privacy", "notifications", "membership", "security"];
export default {
  name: "settings",
  summary: "The owner's settings, to read",
  kind: "read",
  fallback: "view",
  subcommands: {
    view: shows({
      path: "settings view", summary: "One page of the settings", flags: [{ name: "tab", type: "string", choices: TABS, desc: "Which page", default: "account" }], examples: ["medium-axi settings view", "medium-axi settings view --tab notifications"],
      plan: (parsed) => ({ page: `https://medium.com/me/settings/${flagString(parsed, "tab") ?? "account"}`, holds: "each setting with its present value; changing one is a click there" }),
    }),
  },
} satisfies Group;

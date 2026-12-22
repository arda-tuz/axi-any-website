import { asOf, runCli, type Output } from "axi-site-kit";
import { api } from "./api.ts";
import { registry } from "./registry.ts";

/**
 * The site's part of the home view (`x-axi` with no arguments): who is signed in. Each feature
 * group adds its own part with a `home.ts` (what is there right now, the next commands worth
 * running); all parts are fetched in parallel. The home view is live content, not a manual.
 */
async function home(): Promise<Output> {
  const me = api.client().user ?? (await api.site.hooks.whoami(api.client()));
  return { user: me.name, as_of: asOf(), help: ["Run `x-axi --help` for every command"] };
}

/** The commands are the folders of `src/features/`, found by scanning: nothing lists them here. */
export const main = (): Promise<void> => runCli({ api, home, registry, features: new URL("./features/", import.meta.url) });

import { asOf, runCli, type Output } from "axi-site-kit";
import { api } from "./api.ts";
import { currentUser, currentWorkspace } from "./workspace.ts";

/** The site's part of the home view; each feature group adds its own with a `home.ts`, all of them fetched together. */
async function home(): Promise<Output> {
  const [user, workspace] = await Promise.all([currentUser(), currentWorkspace()]);
  return { user: user.name, workspace: workspace.name, as_of: asOf() };
}

/** The commands are the folders of `src/features/`, found by scanning: nothing lists them here. */
export const main = (): Promise<void> => runCli({ api, home, features: new URL("./features/", import.meta.url) });

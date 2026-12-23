import { asOf, runCli, type Output } from "axi-site-kit";
import { api } from "./api.ts";

/** The home view: where to begin. Medium shows what is the owner's own to its page only, so nothing of it stands here. */
async function home(): Promise<Output> {
  return {
    as_of: asOf(),
    start: [
      { to_see: "a story", run: "medium-axi story view <link>", by: "feed, or browser" },
      { to_see: "what a writer wrote lately", run: "medium-axi people posts @<name>", by: "feed" },
      { to_see: "what a publication has lately", run: "medium-axi pub posts <name>", by: "feed" },
      { to_see: "what is new on a topic", run: "medium-axi topic posts <topic>", by: "feed" },
      { to_see: "the owner's home page", run: "medium-axi feed home", by: "browser" },
      { to_see: "a search", run: 'medium-axi search "<words>"', by: "browser" },
      { to_see: "the owner's lists", run: "medium-axi library lists", by: "browser" },
      { to_see: "the owner's drafts and stories", run: "medium-axi write list", by: "browser" },
    ],
    help: ["Run `medium-axi --help` for every command", "`by: browser` means: the command prints one call for the signed-in browser, whose answer is the content"],
  };
}

/** The commands are the folders of `src/features/`, found by scanning: nothing lists them here. */
export const main = (): Promise<void> => runCli({ api, home, features: new URL("./features/", import.meta.url) });

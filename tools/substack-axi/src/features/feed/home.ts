import { dicts, dict, isAxiError, type Output } from "axi-site-kit";
import { BIN, feedRow } from "../../format.ts";
import { api } from "./api.ts";

/** The part of `substack-axi` without arguments: the top of the tab Following. */
const ITEMS = 5;
export default async function home(): Promise<Output> {
  try {
    const page = dict(await api.call("feed", { query: { tab: "subscribed", type: "secondary" } }));
    const rows = dicts(page.items).map((item) => feedRow(item)).filter((row) => row !== undefined).slice(0, ITEMS).map(({ id, by, at, text, has }) => ({ id, by, at, text: String(text).slice(0, 140), has }));
    return { newest_from_whom_you_follow: rows.length ? rows : "nothing in the tab Following", help: [`Run \`${BIN} feed\` for the tab For you, \`${BIN} feed list --tab following\` for more of these, \`${BIN} inbox\` for the posts of your publications`] };
  } catch (error) {
    if (!isAxiError(error) || error.code === "AUTH_REQUIRED") throw error;
    return { newest_from_whom_you_follow: `not read: ${error.message}` };
  }
}

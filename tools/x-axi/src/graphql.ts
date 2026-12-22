import { persisted, type Dict, type Operation } from "axi-site-kit";
import { switchName, type OperationEntry } from "./client-code.ts";
import { OPERATIONS } from "./operation-table.ts";

/**
 * X's GraphQL: the client sends no document, only the id of a stored one in the path, and its
 * client switches travel as variables. A group's `api.ts` declares an operation by its name:
 *
 *   "post-get": query("TweetResultByRestId", { requires: [...] })
 *   api.call("post-get", { body: variables("TweetResultByRestId", { restId, withFocalTweet: true }) })
 *
 * The id and the switches come from the generated table, so a rebuilt client needs `npm run ids` only.
 */
export type OperationName = keyof typeof OPERATIONS;

/** The switches the signed-in web client sends as `true`; every other one is `false`. */
const ON = new Set(["appviewerislog", "timelineuserbioautotranslation", "xclientsfeaturesappviewerisloggedin", "xclientsfeaturestranslationgroktranslatedpostenabled", "xclientsfeaturestranslationnoteautotranslationenabled", "xclientsfeaturestweetcomponentsgrokanalyzepost", "xclientsfeaturestweetcomponentspostctapostctafetchenabled", "xclientsfeaturestweetliveeventpostcontextliveeventpostcontextenabled"]);

type Options = Omit<Parameters<typeof persisted>[2], "write" | "id" | "hash" | "idKey" | "nameInPath">;

const entry = (name: OperationName): OperationEntry => OPERATIONS[name];
/** The name under which `discover` looks for the operation: with its id, so that a new id is a change. */
export const surfaceKey = (name: OperationName): string => `${entry(name).id}/${name}`;
const path = (name: OperationName): string => `/graphql/${entry(name).id}/${name}`;

/** A read. GET, as the page sends most of them; the two home timelines are `method: "POST"`. */
export const query = (name: OperationName, options: Options = {}): Operation =>
  persisted(path(name), name, { host: "api", method: "GET", nameInPath: true, surfaceKey: surfaceKey(name), ...options, write: false, ...(options.method === "POST" ? { fixed: { body: { queryId: entry(name).id } } } : {}) });

/** A write. Sent once, without the header that X's page computes; see "The page-computed header" in docs/api-notes.md. */
export const mutation = (name: OperationName, options: Options = {}): Operation =>
  persisted(path(name), name, { host: "api", nameInPath: true, surfaceKey: surfaceKey(name), ...options, method: "POST", write: true, fixed: { body: { queryId: entry(name).id } } });

/** The variables of one call: the caller's, and the switches this operation takes. */
export function variables(name: OperationName, own: Dict = {}): Dict {
  const out: Dict = { ...own };
  for (const short of entry(name).switches) out[switchName(short)] = ON.has(short);
  return out;
}

import { dict, form, type Api, type CallInput, type Dict, type Operation } from "axi-site-kit";
import { switchName, SWITCHED_ON, type OperationEntry } from "./client-code.ts";
import { OPERATIONS } from "./operation-table.ts";

/**
 * Threads' GraphQL: the client sends no document, only the id of a stored one, in a form post to one address, and its
 * client switches travel as variables. A group's `api.ts` declares an operation by its name, and a command calls it:
 *
 *   "post-one": query("BarcelonaPostPageTargetQuery", { requires: [...] })
 *   ask("post-one", { postID })
 *
 * Id and switches come from the generated table, so a rebuilt client needs `npm run ids` only.
 */
export type OperationName = keyof typeof OPERATIONS;
type Options = Omit<NonNullable<Parameters<typeof form>[2]>, "write" | "fixed" | "discriminator">;

/** A name that `npm run ids` has not looked up yet has no entry; the script itself loads this file. */
const entry = (name: OperationName): OperationEntry => (OPERATIONS as Record<string, OperationEntry>)[name] ?? { id: "0", kind: "query", switches: [] };
/** The name under which `discover` looks for the operation: with its id, so that a new id is a change. */
export const surfaceKey = (name: OperationName): string => `${entry(name).id}/${name}`;

const operation = (name: OperationName, write: boolean, options: Options): Operation =>
  form("POST", "/api/graphql", {
    unwrap: "data",
    surfaceKey: surfaceKey(name),
    ...options,
    write,
    discriminator: { in: "body", key: "fb_api_req_friendly_name", value: name },
    fixed: { body: { fb_api_req_friendly_name: name, doc_id: entry(name).id } },
  });

export const query = (name: OperationName, options: Options = {}): Operation => operation(name, false, options);
export const mutation = (name: OperationName, options: Options = {}): Operation => operation(name, true, options);

/** The variables of an operation as Threads wants them: the caller's own, and the switches this operation takes. */
const variables = (name: OperationName, own: Dict): string => JSON.stringify({ ...own, ...Object.fromEntries(entry(name).switches.map((short) => [switchName(short), SWITCHED_ON.has(short)])) });

/** For the operations of one `api.ts`: `input` makes the input of a call from its variables, `ask` sends it. */
export function caller<Id extends string>(api: Api<Id>, operations: Record<Id, Operation>): { input: (id: Id, own?: Dict) => CallInput; ask: (id: Id, own?: Dict) => Promise<Dict> } {
  const input = (id: Id, own: Dict = {}): CallInput => ({ body: { variables: variables(operations[id].discriminator?.value as OperationName, own) } });
  return { input, ask: async (id, own) => dict(await api.call(id, input(id, own))) };
}

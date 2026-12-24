import { at, dict, list, str, type CallInput, type Dict } from "axi-site-kit";
import { api } from "./api.ts";

/** What a tool of the MCP server says: its structured answer, else the JSON or the sentence in its text. */
export function toolAnswer(answer: unknown): Dict {
  const result = dict(dict(answer).result);
  if (Object.keys(dict(result.structuredContent)).length) return dict(result.structuredContent);
  const text = str(at(list(result.content)[0], "text"));
  try {
    const said: unknown = JSON.parse(text);
    return Array.isArray(said) ? { results: said } : dict(said);
  } catch {
    return { text };
  }
}

/** Call a tool of the MCP server by its operation id (`mcp-search`) with its arguments. */
export async function callTool(id: string, body: Dict = {}, input: Omit<CallInput, "body"> = {}): Promise<Dict> {
  return toolAnswer(await (api.call as (id: string, input: CallInput) => Promise<unknown>)(id, { ...input, body }));
}

/** The content of a `<tag>` in the text of a `fetch`. */
export const section = (text: string, tag: string): string => new RegExp(`<${tag}(?: [^>]*)?>\\n?([\\s\\S]*?)\\n?</${tag}>`).exec(text)?.[1] ?? "";

/**
 * Reads X's own client code: the script bundles name every GraphQL operation with the id the API
 * wants in its path and with the client switches it takes as variables. X changes the ids when it
 * rebuilds an operation, so they are kept in a generated table (`src/operation-table.ts`) that
 * `npm run ids` writes from here, and `x-axi discover` compares the live bundles with it.
 */
export interface OperationEntry {
  id: string;
  kind: "query" | "mutation";
  /** Short names of the client switches the operation takes (see `switchName`). */
  switches: string[];
}

export const switchName = (short: string): string => `__relay_internal__pv__${short}relayprovider`;

/** Path of a bundle on the assets origin; `{file}` is `entry-client-<hash>.js` or `assets/<name>.js`. */
export const BUNDLE_ROOT = "/x-web/x-web";

export const entryOf = (startPage: string): string | undefined => /entry-client-[0-9a-f]+\.js/.exec(startPage)?.[0];

/**
 * Chat is a program of its own inside the page, built apart. Its manifest names its files; the operations are in one of
 * them, `dm-core-<hash>.js`, as pairs of id and name.
 */
export const CHAT = { origin: "https://chat.x.com", manifest: "/embed-v1.json", root: "/x-web/xchat/embed" };
export const chatCoreOf = (manifest: unknown): string | undefined => /\bdm-core-[\w-]+\.js/.exec(typeof manifest === "string" ? manifest : JSON.stringify(manifest))?.[0];
/** What Chat's operations look like in the client code; the document of each follows its name. */
const CHAT_OPERATION = /this\.\w+=`([\w-]{22})`,this\.\w+=`(\w+)`\}\w+\(\)\{return`(query|mutation)/g;
export const chatOperationsIn = (script: string): Record<string, Pick<OperationEntry, "id" | "kind">> => Object.fromEntries([...script.matchAll(CHAT_OPERATION)].map(([, id, name, kind]) => [name as string, { id: id as string, kind: kind as OperationEntry["kind"] }]));

const ARTIFACT = /params:\{id:`([\w-]{22})`,metadata:\{.{0,400}?\},name:`(\w+)`,operationKind:`(query|mutation)`,text:null(?:,providedVariables:\{([^}]*)\})?/g;
const CHUNK = /["'`/]([A-Za-z0-9_-]+-?[a-f0-9]{12,13}\.js)["'`]/g;

export function operationsIn(script: string): Record<string, OperationEntry> {
  const found: Record<string, OperationEntry> = {};
  for (const [, id, name, kind, provided] of script.matchAll(ARTIFACT)) {
    found[name as string] = {
      id: id as string,
      kind: kind as OperationEntry["kind"],
      switches: [...(provided ?? "").matchAll(/__relay_internal__pv__(\w+)relayprovider/g)].map((m) => m[1] as string).sort(),
    };
  }
  return found;
}

/** Follow every chunk name from the entry bundle on. `fetchChunk` gets the file name without folder; a chunk that is gone answers "". */
export async function crawl(entry: string, fetchChunk: (file: string, isEntry: boolean) => Promise<string>, parallel = 12): Promise<{ operations: Record<string, OperationEntry>; files: number }> {
  const operations: Record<string, OperationEntry> = {};
  const seen = new Set<string>([entry]);
  let front = [entry];
  while (front.length) {
    const next: string[] = [];
    for (let i = 0; i < front.length; i += parallel) {
      const scripts = await Promise.all(front.slice(i, i + parallel).map((file) => fetchChunk(file, file === entry)));
      for (const script of scripts) {
        Object.assign(operations, operationsIn(script));
        for (const [, file] of script.matchAll(CHUNK)) {
          if (!file || file.startsWith("entry-client") || seen.has(file)) continue;
          seen.add(file);
          next.push(file);
        }
      }
    }
    front = next;
  }
  return { operations, files: seen.size };
}

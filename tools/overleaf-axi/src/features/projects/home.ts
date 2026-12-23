import { isAxiError, str, type Output } from "axi-site-kit";
import { BIN, when } from "../../format.ts";
import { allProjects } from "../../refs.ts";

/** The part of `overleaf-axi` without arguments: the projects somebody worked on last. */
export default async function home(): Promise<Output> {
  try {
    const all = (await allProjects()).filter((one) => one.archived !== true && one.trashed !== true);
    return {
      projects: `${all.length}, last changed first; all: \`${BIN} projects list\``,
      ...(all.length ? { last_changed: all.slice(0, 5).map((one) => ({ id: str(one.id), name: str(one.name), changed: when(one.lastUpdated) })) } : {}),
      help: [`Open one: \`${BIN} projects view <id or name>\``],
    };
  } catch (error) {
    if (!isAxiError(error) || error.code === "AUTH_REQUIRED") throw error;
    return { projects: `not read: ${error.message}` };
  }
}

import { DRY_RUN_FLAG, flagBool, type CommandSpec, type FlagSpec, type Parsed } from "./args.ts";
import type { Command, Output } from "./command.ts";
import { fail, isAxiError, KitError } from "./errors.ts";
import type { SiteClient } from "./http.ts";
import { getSite } from "./invocation.ts";
import { provenBy, recipeFields, recipeHelp, writeScript, type Act } from "./recipe.ts";
import { halfway, readsLine, wouldSend, type WriteStep } from "./write.ts";

/**
 * A command for a feature the site takes from its own page only. It checks everything that can be
 * checked over plain HTTP (the item exists, the text fits, the files are there, it is not done
 * already), then hands the rest to a person or an agent with a browser: the page, the steps with
 * the caller's own values in them, and the command that shows afterwards whether it is done.
 *
 * It ends with `code: NEEDS_BROWSER` and exit code 1, so that nobody takes it for done.
 */
export interface HandOver {
  /** What did not happen, and why: `not posted: the shop takes a review from its own page only`. */
  because: string;
  /** Where it goes, in words, like the `target` of a write. */
  target?: string;
  /** The checked input, ready to be used in the steps: the text, the absolute paths of the files. */
  about?: Output;
  /** The address to open. */
  page: string;
  steps: string[];
  /** The same steps as data (`recipe.ts`): printed as one call for a browser tool, so that the agent need not look between two of them. */
  recipe?: Act[];
  /** The recipe ends before the last step: what is left to do by hand, and is not done until then. */
  recipeLeaves?: string;
  /** Set by `--script`: print the recipe as a script for a shell instead. */
  asScript?: boolean;
  /** Set by `--chrome`: the call for Claude in Chrome, whose page scrolls by itself. */
  inChrome?: boolean;
  /** The command that shows afterwards whether it is done. A recipe that ends with `link` needs it only when no address came back. */
  readBack?: string;
  help?: string[];
}

/** Hand over from inside any command, one that does the thing itself in other cases included. */
export function handOver({ because, target, about, page, steps, recipe, recipeLeaves, asScript, inChrome, readBack, help }: HandOver): never {
  const site = getSite();
  const ready = !recipe?.length ? undefined : asScript && site ? writeScript(site, recipe) : recipeFields(recipe, inChrome);
  if (steps.length === 0) throw new Error("handOver: a hand-over without steps helps nobody");
  // A recipe that ends with the address of what it made, or with the page showing it, proves itself: the read is for when that did not come.
  const proof = ready && recipe && !recipeLeaves ? provenBy(recipe) : undefined;
  const how = !ready
    ? []
    : [
        asScript ? "Fastest: run `script`, when that browser is signed in to the site (no page open yet: `chrome-devtools-axi open about:blank` first). It stops at the step that does not fit: go on from there with `steps`" : recipeHelp(proof),
        ...(recipeLeaves ? [`It is NOT done after ${asScript ? "the script" : "the batch"}. Left to do by hand, with \`steps\`: ${recipeLeaves}`] : []),
      ];
  const look = !readBack ? [] : [proof ? `Only when ${proof === "made" ? "no `made:` came back" : "it did not end with `done`"}: \`${readBack}\` shows whether it is done` : `After the steps, run \`${readBack}\` to see whether it is done`];
  fail("NEEDS_BROWSER", because, [...how, ...look, ...(help ?? [])], {
    fields: { outcome: "needs-browser", ...(target ? { target } : {}), ...about, page, ...ready, steps, ...(readBack ? { read_back: readBack } : {}) },
  });
}

/** What a hand-over does over HTTP itself before the page takes over. */
export interface Preparation {
  /** In words, as the help and the skill say it: `keeps the note as a draft`. */
  says: string;
  /** The api the requests belong to. */
  api: { client: () => SiteClient };
  /** Check the input and build the requests, like the `steps` of a write. It runs for a dry run too, so it sends no change itself. */
  plan: (parsed: Parsed) => Promise<{ target: string; steps: WriteStep[] }>;
}

export interface HandOverDefinition {
  spec: CommandSpec;
  /**
   * The command does something itself before it hands over. The kit sends the steps, gives their answers to `plan`, adds `--dry-run`,
   * and says so in help and skill. Without it a hand-over changes nothing.
   */
  prepares?: Preparation;
  /**
   * Check the input and read what the steps have to name. `already` is a sentence for "it is so
   * already": then there is nothing to hand over, and the command ends with `outcome: no-op`.
   */
  plan: (parsed: Parsed, prepared: unknown[]) => Promise<HandOver | { already: string; target: string; help?: string[] }>;
}

const SCRIPT: FlagSpec = { name: "script", type: "boolean", desc: "Print the steps as one shell command (chrome-devtools-axi) instead of a call for a browser tool" };
const CHROME: FlagSpec = { name: "chrome", type: "boolean", desc: "The call for Claude in Chrome (mcp__claude-in-chrome__browser_batch) instead of the built-in browser: a long list without its scroll pictures" };

/** Send what a hand-over prepares, once and in order. A failure in between says what is done, as that of a write does. */
async function prepare({ api, plan }: Preparation, parsed: Parsed): Promise<unknown[]> {
  const { target, steps } = await plan(parsed);
  const answers: unknown[] = [];
  for (const step of steps) {
    try {
      answers.push(await api.client().call(step.operation, step.from ? step.from(answers) : step.input));
    } catch (error) {
      const mayBeSent = error instanceof KitError && error.code === "NETWORK_ERROR" && error.meta?.sent === "maybe";
      if (isAxiError(error) && (answers.length || mayBeSent)) throw halfway({ target }, steps, answers.length, error, mayBeSent, undefined, []);
      throw error;
    }
  }
  return answers;
}

/** The command of a `needs-browser` row: it always hands over, so the skills list it apart and its row may name it. */
export function defineHandOver(definition: HandOverDefinition): Command {
  const { prepares } = definition;
  return {
    spec: {
      ...definition.spec,
      kind: definition.spec.kind ?? "write",
      flags: [...(definition.spec.flags ?? []), ...(prepares ? [DRY_RUN_FLAG] : []), CHROME, SCRIPT],
      handsOver: true,
      ...(prepares ? { prepares: prepares.says } : {}),
      notes: [...(definition.spec.notes ?? []), `${prepares ? `Changes state: it ${prepares.says} (--dry-run prints that request and does not send it)` : "Changes nothing: it checks the input"}, and prints the page and the steps. ${definition.spec.kind === "read" ? "Exit code 1 with `code: NEEDS_BROWSER`: the last answer of the batch is the content" : `Exit code 1 with \`code: NEEDS_BROWSER\`: nothing ${prepares ? "more " : ""}is done until the steps are done in a browser`}`],
    },
    run: async (parsed): Promise<Output> => {
      if (prepares && flagBool(parsed, "dry-run")) {
        const { target, steps } = await prepares.plan(parsed);
        const client = prepares.api.client();
        const { reads } = client.sent;
        return { dry_run: "nothing was sent", ...(reads ? { read_first: readsLine(reads) } : {}), target, effect: `it ${prepares.says}, then prints the steps for a browser`, would_send: await wouldSend(client, steps, steps.length > 1) };
      }
      const prepared = prepares ? await prepare(prepares, parsed) : [];
      const plan = await definition.plan(parsed, prepared);
      if ("already" in plan) return { result: `${plan.already} (no-op)`, target: plan.target, outcome: "no-op", ...(plan.help?.length ? { help: plan.help } : {}) };
      return handOver({ ...plan, ...(prepares ? { about: { prepared: prepares.says, ...plan.about } } : {}), asScript: flagBool(parsed, "script"), inChrome: flagBool(parsed, "chrome") });
    },
  };
}

import { flagBool, type CommandSpec, type FlagSpec, type Parsed } from "./args.ts";
import type { Command, Output } from "./command.ts";
import { fail } from "./errors.ts";
import { getSite } from "./invocation.ts";
import { provenBy, recipeFields, recipeHelp, writeScript, type Act } from "./recipe.ts";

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
  /** The command that shows afterwards whether it is done. A recipe that ends with `link` needs it only when no address came back. */
  readBack?: string;
  help?: string[];
}

/** Hand over from inside any command, one that does the thing itself in other cases included. */
export function handOver({ because, target, about, page, steps, recipe, recipeLeaves, asScript, readBack, help }: HandOver): never {
  const site = getSite();
  const ready = !recipe?.length ? undefined : asScript && site ? writeScript(site, recipe) : recipeFields(recipe);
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

export interface HandOverDefinition {
  spec: CommandSpec;
  /**
   * Check the input and read what the steps have to name. `already` is a sentence for "it is so
   * already": then there is nothing to hand over, and the command ends with `outcome: no-op`.
   */
  plan: (parsed: Parsed) => Promise<HandOver | { already: string; target: string; help?: string[] }>;
}

const SCRIPT: FlagSpec = { name: "script", type: "boolean", desc: "Print the steps as one shell command (chrome-devtools-axi) instead of a call for a browser tool" };

/** The command of a `needs-browser` row: it always hands over, so the skills list it apart and its row may name it. */
export function defineHandOver(definition: HandOverDefinition): Command {
  return {
    spec: {
      ...definition.spec,
      kind: definition.spec.kind ?? "write",
      flags: [...(definition.spec.flags ?? []), SCRIPT],
      handsOver: true,
      notes: [...(definition.spec.notes ?? []), "Changes nothing: it checks the input and prints the page and the steps. Exit code 1 with `code: NEEDS_BROWSER`: nothing is done until the steps are done in a browser"],
    },
    run: async (parsed): Promise<Output> => {
      const plan = await definition.plan(parsed);
      if ("already" in plan) return { result: `${plan.already} (no-op)`, target: plan.target, outcome: "no-op", ...(plan.help?.length ? { help: plan.help } : {}) };
      return handOver({ ...plan, asScript: flagBool(parsed, "script") });
    },
  };
}

import { defineHandOver, flagInt, usage, type Act, type Command, type FlagSpec, type HandOver, type Output, type Parsed, type PositionalSpec } from "axi-site-kit";

/**
 * What Medium gives to its own page only: everything but the feeds. Each command prints one call for
 * the browser the owner is signed in to. A read (`shows`) ends with the content itself, a change
 * (`does`) with what the page shows when it is done.
 */
const WHY = "Medium shows this to a browser only (a check for browsers stands before its pages)";

/** People, publications and topics stand in lists with their name as a heading inside the link; the rest of the address says which. */
export const NAMED = "a:has(h2)";
export const ADDRESS = /^https:\/\/(?:medium\.com\/)?(.+?)\/?$/;
export const LIST = /\/(@[^/]+\/list\/[^/]+)$/;
/** A private list has a small lock beside its number of stories, and nothing else that says so. */
export const LOCKED = { Private: "svg[viewBox='0 0 8 11']" };

/** The id of a story at the end of its address. */
export const STORY = /-([0-9a-f]{8,12})$/;
export type Rows = Omit<Extract<Act, { rows: string }>, "limit">;
/** Stories stand in every list as an `article`. 'Gift story' and 'Member-only' come a second or two after the rest. */
export const STORIES: Rows = { rows: "article", id: STORY, icons: true, settle: 2000 };
/** The owner's own relation to somebody, as the button of a page says it. */
export const RELATION = /^(Follow|Following|Unblock|Edit profile)$/;
/** Where a profile has its button: in the column on the right, or in the main part when the window is too narrow for one. A link 'Following' stands in the menu of the site. */
export const PROFILE = "main,aside";
/** A story or a profile may live on a domain of its own, and only Medium knows. The browser tool ends a batch there. */
const MOVES = "Medium may lead `page` to an address of its own (another site). The browser tool then stops the batch after the first call: send the other calls again, unchanged, as a second browser_batch";
export const moves = (page: string): string[] => (/^https:\/\/medium\.com\/(p\/[0-9a-f]+$|@)/.test(page) ? [MOVES] : []);
/** The last line of every list. */
const COUNTED = "; the last line says how many rows were read and whether more may follow";
interface Common {
  path: string;
  summary: string;
  positionals?: PositionalSpec[];
  flags?: FlagSpec[];
  examples: string[];
  notes?: string[];
  needs?: string[];
}
export interface Shows extends Common {
  /** How many rows without `--limit`; without it the page is read as text. */
  limit?: number;
  plan: (parsed: Parsed) => Shown | Promise<Shown>;
}
interface Shown {
  page: string;
  holds: string;
  first?: Act[];
  rows?: Rows;
  /** So many rows in place of a smaller `--limit`: the caller asked for all of them. */
  least?: number;
  /** The part of the page that is read as text, when it is not the main one. */
  from?: string;
  steps?: string[];
  help?: string[];
}
export function shows({ limit, plan, ...spec }: Shows): Command {
  const flags: FlagSpec[] = [...(spec.flags ?? []), limit ? { name: "limit", type: "int", value: "<n>", desc: "Read so many rows; the page is scrolled for them", default: limit } : { name: "max", type: "int", value: "<characters>", desc: "Read so much of the text", default: 20_000 }];
  return defineHandOver({
    spec: { ...spec, flags, kind: "read", screen: { none: "the browser shows it: the command prints the call, and the answer of that call is the content" } },
    plan: async (parsed) => {
      const asked = flagInt(parsed, limit ? "limit" : "max") ?? limit ?? 20_000;
      if (asked < 1) usage(`--${limit ? "limit" : "max"} is 1 or more`);
      const { page, holds, first = [], rows, least = 0, from, steps = [], help = [] } = await plan(parsed);
      const wanted = Math.max(asked, least);
      return {
        because: `not read here: ${WHY}`,
        about: { [rows ? "rows" : "text"]: rows ? holds + COUNTED : holds },
        page,
        steps: ["Open `page` in the browser that is signed in to Medium", ...steps, rows ? `Read the rows, scroll down until ${wanted} stand there or none come any more` : "Read the text of the page"],
        recipe: [{ open: page }, ...first, rows ? { ...rows, limit: wanted } : { text: wanted, ...(from ? { from } : {}) }],
        help: [...help, ...moves(page)],
      };
    },
  });
}

export interface Does extends Common {
  plan: (parsed: Parsed) => Done | Promise<Done>;
}
interface Done {
  target: string;
  about?: Output;
  page: string;
  steps: string[];
  recipe?: Act[];
  leaves?: string;
  readBack: string;
  help?: string[];
}
export function does({ plan, ...spec }: Does): Command {
  return defineHandOver({
    spec,
    plan: async (parsed): Promise<HandOver> => {
      const { recipe, leaves, steps, help = [], ...rest } = await plan(parsed);
      return {
        because: `not done here: ${WHY}`,
        ...rest,
        help: [...help, ...moves(rest.page)],
        steps: ["Open `page` in the browser that is signed in to Medium", ...steps],
        ...(recipe ? { recipe: [{ open: rest.page }, ...recipe] } : {}),
        ...(leaves ? { recipeLeaves: leaves } : {}),
      };
    },
  });
}

type Pair = Pick<Done, "target" | "page" | "readBack">;
/** A pair of commands around one button that is called `on` before and `off` after. */
export function pair(one: { on: Common; off: Common; names: [string, string]; within?: string; only?: string; plan: (parsed: Parsed) => Pair | Promise<Pair> }): [Command, Command] {
  const make = (common: Common, press: string, then: string): Command =>
    does({
      ...common,
      plan: async (parsed) => ({
        ...(await one.plan(parsed)),
        steps: [`Press '${press}' once. The button is then called '${then}'; when it is called that already, it is done and nothing is pressed`],
        recipe: [{ press, unless: then, ...(one.within ? { within: one.within } : {}), ...(one.only ? { only: one.only } : {}), why: `Presses ${press}` }],
      }),
    });
  return [make(one.on, one.names[0], one.names[1]), make(one.off, one.names[1], one.names[0])];
}

/** One line of the menu 'More options' of a story. */
export const fromMenu = (item: string, why: string): Act[] => [
  { press: "More options", within: ":has(>[data-testid=headerStoryOptionsButton])", why: "Opens the menu of the story" },
  { press: item, within: MENU, why },
];
export const MENU = "[role=dialog][aria-label='More options']";

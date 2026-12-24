/** What to do when the text to replace is not found once: the same words for a dry run and for the site's own refusal. */
export const MATCH_HELP = {
  none: ["Copy the text as `notion-axi page get <page>` prints it, with its `**` and `- `", "It must stand in one block: words of two paragraphs are two `--replace`"],
  several: ["`--all` changes every one of them", "Or give more of the words around it, so that only one place has them"],
};

export const ALLOWANCE_HELP = ["Everything but --sql has no such allowance: --where, --sort, --columns, --group-by, --total, --count, --csv"];

/** Notion explains some refusals with the names of its own parameters: here they say what to give this tool. */
export function plainly(message: string): { message: string; help: string[] } | undefined {
  const none = /^No matches found for\s+"?([\s\S]*?)"?\.\s+Fetch/.exec(message);
  if (none) return { message: `the page has no '${none[1]}'`, help: MATCH_HELP.none };
  const several = /^Multiple matches found for "?([\s\S]*?)"?\.(?: Found (\d+) matches\.)?/.exec(message);
  if (several) return { message: `${several[2] ?? "several"} places of the page have '${several[1]}'`, help: MATCH_HELP.several };
  // The text is long and begins with what cannot be done; when it can be done again stands far behind.
  if (/used up its Query Data Source allowance/.test(message)) return { message: `the workspace has used up its allowance of SQL queries, which it shares with every connected app; it fills up again in ${/resets in (about [^.]+)\./.exec(message)?.[1] ?? "about an hour"}`, help: ALLOWANCE_HELP };
  return undefined;
}

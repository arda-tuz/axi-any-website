import { defineWrite, flagBool, type Api, type Command, type CommandSpec, type Output, type Parsed, type WritePlan } from "axi-site-kit";

/**
 * Every change of this tool: the kit's `defineWrite`, and a dry run that says so when nothing would be sent. Nothing here
 * asks or refuses: a command does at once what it is told. A change whose item cannot be read before and after says so in
 * `noDiff`, with the command to look with.
 */
export function defineChange<Id extends string>(api: Api<Id>, { spec, noDiff, plan }: { spec: CommandSpec; noDiff?: string; plan: (parsed: Parsed) => Promise<WritePlan> }): Command {
  let already: Output | undefined;
  const command = defineWrite(api, {
    spec,
    ...(noDiff ? { noDiff } : {}),
    plan: async (parsed) => {
      const made = await plan(parsed);
      const nothing = made.first ? made.noop?.(made.first) : undefined;
      already = nothing ? { result: `${nothing} (no-op)`, target: made.target, outcome: "no-op" } : undefined;
      return made;
    },
  });
  return { spec: command.spec, run: async (parsed) => {
      const answer = (await command.run(parsed)) as Output;
      return already && flagBool(parsed, "dry-run") ? already : answer;
    } };
}

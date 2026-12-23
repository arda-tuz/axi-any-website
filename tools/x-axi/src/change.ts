import { defineWrite, flagBool, type Api, type Command, type CommandSpec, type Output, type Parsed, type WritePlan } from "axi-site-kit";

/**
 * Every change of this tool goes through here: the kit's `defineWrite`, and two things it does not say. Nothing here asks or refuses:
 * a command does at once what it is told.
 *
 * - `way_back`, in the dry run and in the result: X takes some requests over HTTP and refuses their opposite (a block, but not the
 *   unblock), and some changes nothing brings back. So the agent can tell the user.
 * - A dry run of something that is so already says so, instead of printing a request that would never be sent.
 *
 * `noDiff` is the kit's: why a change has no state to compare, where its plan has no `read`.
 */
export interface Change extends WritePlan {
  /** From `wayBack` where the way back was never proven over HTTP, from `noWayBack` where there is none. Absent where the undo is proven. */
  undo?: string;
}

/** The way back of a change nobody has taken back over HTTP yet: the command to try, and what to press in the page when X refuses it. */
export const wayBack = (command: string, page: string): string => `\`${command}\`; not proven over HTTP: X can refuse it, as it refuses an unblock. Then in the page: ${page}`;
export const noWayBack = (why: string): string => `none: ${why}`;

export function defineChange<Id extends string>(api: Api<Id>, { spec, noDiff, plan }: { spec: CommandSpec; noDiff?: string; plan: (parsed: Parsed) => Promise<Change> }): Command {
  let back: string | undefined;
  let already: Output | undefined;
  const command = defineWrite(api, {
    spec,
    ...(noDiff ? { noDiff } : {}),
    plan: async (parsed) => {
      const { undo, ...made } = await plan(parsed);
      const nothing = made.first ? made.noop?.(made.first) : undefined;
      back = undo;
      already = nothing ? { result: `${nothing} (no-op)`, target: made.target, outcome: "no-op" } : undefined;
      return made;
    },
  });
  return {
    ...command,
    run: async (parsed) => {
      const answer = (await command.run(parsed)) as Record<string, Output>;
      if (already) return flagBool(parsed, "dry-run") ? already : answer;
      if (!back) return answer;
      const { would_send, help, ...top } = answer;
      return { ...top, way_back: back, ...(would_send === undefined ? {} : { would_send }), ...(help === undefined ? {} : { help }) };
    },
  };
}

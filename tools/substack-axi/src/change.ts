import { defineWrite, flagBool, type Api, type CallInput, type Command, type CommandSpec, type Output, type Parsed, type PositionalSpec, type WritePlan } from "axi-site-kit";
import { BIN } from "./format.ts";

/**
 * Every change of this tool: the kit's `defineWrite`, and a dry run that says so when nothing would be sent. Nothing here
 * asks or refuses: a command does at once what it is told.
 *
 * A change whose item cannot be read before and after says so in `noDiff`, with the command to look with.
 */
export function defineChange<Id extends string>(api: Api<Id>, { spec, noDiff, plan }: { spec: CommandSpec; noDiff?: string; plan: (parsed: Parsed) => Promise<WritePlan> }): Command {
  let already: Output | undefined;
  const command = defineWrite(api, {
    spec,
    ...(noDiff ? { noDiff } : {}),
    plan: async (parsed) => {
      const made = await plan(parsed);
      if (Boolean(made.read) === Boolean(noDiff)) throw new Error(`"${spec.path}": a plan has \`read\`, or its command says in \`noDiff\` why there is none`);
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

/** What a switch of Substack is about, as read before the change. */
export interface Subject {
  /** In words. */
  target: string;
  /** Is it on now? Undefined: Substack does not say. */
  now: boolean | undefined;
  /** For the opposite command and the check: `p-1`, `@handle`. */
  ref: string;
  /** The command that shows it. */
  check: string;
  input: CallInput;
  /** Read it again. Absent: Substack shows the new state nowhere; its answer is the proof. */
  again?: () => Promise<boolean>;
}
export interface Switch<Id extends string> {
  /** `post like` and `post unlike`. */
  on: string;
  off: string;
  /** The state in one word: `liked`. */
  state: string;
  summaries: [on: string, off: string];
  positional?: PositionalSpec;
  example: string;
  notes?: string[];
  operations: [on: Id, off: Id];
  /** `on` tells which way it goes: some requests hold it in their body. */
  read: (given: string, on: boolean, parsed: Parsed) => Promise<Subject>;
  flags?: CommandSpec["flags"];
  /** Flags of the first command only. */
  onFlags?: CommandSpec["flags"];
  /** Substack does not say whether it is on (`now` and `again` are missing): why, and where to look. */
  noDiff?: string;
}

/**
 * A pair of commands that turn something on and off. Both read the present state first, send nothing when it is so already,
 * and read it back.
 */
export function defineSwitch<Id extends string>(api: Api<Id>, pair: Switch<Id>): [on: Command, off: Command] {
  const make = (on: boolean): Command =>
    defineChange(api, {
      ...(pair.noDiff ? { noDiff: pair.noDiff } : {}),
      spec: { path: on ? pair.on : pair.off, summary: pair.summaries[on ? 0 : 1], ...(pair.positional ? { positionals: [pair.positional] } : {}), flags: [...(pair.flags ?? []), ...(on ? (pair.onFlags ?? []) : [])], notes: pair.notes ?? [], examples: [`${BIN} ${on ? pair.on : pair.off} ${pair.example}`.trim()] },
      plan: async (parsed) => {
        const subject = await pair.read(parsed.positionals[0] ?? "", on, parsed);
        const { again } = subject;
        const yes = (state: boolean): string => (state ? "yes" : "no");
        return {
          target: subject.target,
          effect: `${pair.state}: ${yes(on)}`,
          operation: pair.operations[on ? 0 : 1],
          input: subject.input,
          done: `${pair.state}: ${yes(on)}`,
          sets: { [pair.state]: yes(on) },
          ...(subject.now === undefined ? {} : { first: { [pair.state]: yes(subject.now) } }),
          ...(again ? { read: async () => ({ [pair.state]: yes(await again()) }), settle: true as const } : {}),
          ...(subject.now === undefined ? {} : { noop: () => (subject.now === on ? `${pair.state} already: ${yes(on)}` : undefined) }),
          check: subject.check,
          help: [`Undo: \`${BIN} ${on ? pair.off : pair.on} ${subject.ref}\``],
        };
      },
    });
  return [make(true), make(false)];
}

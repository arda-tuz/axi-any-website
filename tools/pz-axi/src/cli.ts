import { asOf, builtins, dict, fail, isGroup, readSession, runCli, saveDefault, savedDefault, str, type Command, type Entry, type Group, type Output, type Parsed, type Registry } from "axi-site-kit";
import { api } from "./api.ts";
import { classId, classWords, factsOf, lookUpClasses } from "./known.ts";
import { site } from "./site.ts";

/**
 * The site's part of the home view (`pz-axi` with no arguments): who is signed in, and the saved
 * class with its name and term. Each feature group adds its own part with a `home.ts` (what is
 * there right now, the next commands worth running); all parts are fetched in parallel. The home
 * view is live content, not a manual.
 *
 * The unread posts of the saved class (the feed group's part) already prove the session, so the
 * profile is asked only when no page said lately what the saved class is called.
 */
async function home(): Promise<Output> {
  const saved = savedDefault(site, "class")?.value;
  const facts = saved ? factsOf(saved) : undefined;
  const user = str(readSession(site)?.user?.name);
  const out: Output = {};
  if (saved && facts && user) {
    out.user = user;
    out.as_of = asOf();
    out.class = `${saved}: ${facts.number} ${facts.name}${facts.term ? `, ${facts.term}` : ""}`.replace(/\s+/g, " ");
  } else {
    const profile = dict(await api.call("profile-get"));
    out.user = str(profile.name, "unknown");
    out.as_of = asOf();
    const known = dict(dict(profile.all_classes)[saved ?? ""]);
    if (!saved) out.class = "none saved: commands that work in a class need --class <class> until one is saved";
    else out.class = known.name ? `${saved}: ${str(known.num)} ${str(known.name)}${known.term ? `, ${str(known.term)}` : ""}`.replace(/\s+/g, " ") : `${saved} (not among this account's classes)`;
  }
  out.help = [...(saved ? [] : ["Run `pz-axi config set class <class>` to save the class commands work in (its course number, its name, or the id in its address, https://piazza.com/class/<id>)"]), "Run `pz-axi --help` for every command"];
  return out;
}

/** A builtin group of the kit with some of its commands (or its own words) said for this site. */
function told(name: string, change: (group: Group) => Group | Promise<Group>): Entry {
  const entry = builtins(api)[name] as Entry;
  return {
    ...entry,
    load: async () => {
      const group = await entry.load();
      return isGroup(group) ? change(group) : group;
    },
  };
}

/** `config set class` takes what `--class` takes, and saves the id with the class's name. */
function setClass(set: Command): Command {
  return {
    spec: {
      ...set.spec,
      notes: ["class: the class commands work in: its id, its address (https://piazza.com/class/<id>), its course number or its name; the id is what is saved", ...(set.spec.notes ?? []).filter((note) => !note.startsWith("class:"))],
      examples: ['pz-axi config set class "<course number>"', "pz-axi config set class <id>"],
    },
    run: async (parsed: Parsed) => {
      const [key, value] = parsed.positionals;
      if (key !== "class" || value === undefined) return set.run(parsed);
      const id = classId(value);
      const facts = factsOf(id);
      const shown = facts ? classWords(facts) : id;
      if (savedDefault(site, "class")?.value === id) return { class: `${shown} (already set, no-op)` };
      if (!id) fail("VALIDATION_ERROR", "the class is empty");
      saveDefault(site, "class", id);
      return { class: shown, note: "commands that take --class use this class when the flag is not given" };
    },
  };
}

/** `auth --help` names every way to sign in; `auth login` says where the email address and the password come from. */
const WAYS = [
  "pz-axi auth import --browser any (the session of a browser on this machine that is signed in; nobody types anything)",
  "pz-axi auth import --file <file> (an export of the browser's cookies: a cookies.txt, JSON, or the Cookie header)",
  "pz-axi auth import < <file> (the same export on stdin)",
  "pz-axi auth login (email address and password: from PZ_AXI_EMAIL and PZ_AXI_PASSWORD, else the first two lines of stdin, else asked for in a terminal)",
];
function signInWords(login: Command): Command {
  return {
    ...login,
    spec: {
      ...login.spec,
      summary: "Sign in with the account's email address and password, from the environment, from stdin or asked for in a terminal; never from an argument, and never stored",
      notes: [
        "PZ_AXI_EMAIL and PZ_AXI_PASSWORD are used when set; what is missing is read from stdin, one line each, the email address first; in a terminal it is asked for, the password without echo",
        "Only the session the site answers with is stored (mode 0600). No flag takes a password: command lines are seen by other processes and kept in the shell's history",
        "An account that signs in through its school has no Piazza password: use `pz-axi auth import`",
        "Built from the site's sign-in page and tested against a stand-in of it; if the form ever asks for more (a check that a person is there), nothing is sent and the command says so",
      ],
      examples: ["pz-axi auth login", "pz-axi auth login < <file with the email address and the password on two lines>"],
    },
  };
}

/** `auth import` names the hosts whose cookies it takes: without the site's second name for piazza.com (src/site.ts), which it would list twice. */
async function importCommand(): Promise<Command> {
  const { account: _, ...hosts } = site.hosts ?? {};
  const group = (await (builtins({ ...api, site: { ...site, hosts } }).auth as Entry).load()) as Group;
  return group.subcommands.import as Command;
}

const registry: Registry = {
  auth: told("auth", async (group) => ({
    ...group,
    summary: `${group.summary}. Every way to sign in: ${WAYS.map((way, i) => `${i + 1}. ${way}`).join("; ")}`,
    subcommands: { ...group.subcommands, login: signInWords(group.subcommands.login as Command), import: await importCommand() },
  })),
  config: told("config", (group) => ({ ...group, subcommands: { ...group.subcommands, set: setClass(group.subcommands.set as Command) } })),
};

/** The arguments of a command line that name a class: `--class`, and the class a few commands take as an argument. */
export function classTexts(argv: readonly string[]): string[] {
  // `careers network --class` is a word of the page's own search, looked up among the classes the Network page lists.
  if (argv[0] === "careers") return [];
  const texts = argv.flatMap((arg, i) => (arg === "--class" ? [argv[i + 1] ?? ""] : arg.startsWith("--class=") ? [arg.slice("--class=".length)] : []));
  const [group, command, first, second] = argv;
  if (group === "config" && command === "set" && first === "class") texts.push(second ?? "");
  if ((group === "account" && command !== "join" && CLASS_FIRST.has(command ?? "")) || (group === "instr-class" && command === "import-settings")) texts.push(...argv.slice(2).filter((arg, i, all) => !arg.startsWith("-") && !(all[i - 1] ?? "").startsWith("--")).slice(0, 1));
  // The class a post is copied to.
  if (group === "instr-post-actions" && command === "copy") texts.push(...argv.flatMap((arg, i) => (arg === "--to" ? [argv[i + 1] ?? ""] : arg.startsWith("--to=") ? [arg.slice("--to=".length)] : [])));
  return texts.filter((text) => text !== "" && !text.startsWith("-"));
}
/** The commands of `account` whose first argument is a class. */
const CLASS_FIRST = new Set(["notifications", "color", "move-class", "make-inactive", "drop", "contribute"]);

/** The commands are the folders of `src/features/`, found by scanning: nothing lists them here. */
export async function main(argv = process.argv.slice(2)): Promise<void> {
  // A class may be named by its course number; which id that is must be known before the command starts.
  if (readSession(site) && !argv.includes("--help")) await lookUpClasses(classTexts(argv), async () => dict(dict(await api.call("account-page")).user));
  await runCli({ api, home, features: new URL("./features/", import.meta.url), registry }, argv);
}

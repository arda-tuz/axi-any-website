import { readFileSync } from "node:fs";
import { join } from "node:path";
import { openProjectWorld, type ProjectWorld } from "axi-site-kit/testing";
import { site } from "../../src/site.ts";

/**
 * The test world: a fake of Medium's feeds made of the fixtures (`fixtures/`), a temp state folder, a temp HOME, and `run`,
 * which starts the CLI as a subprocess. Tests assert on stdout and the exit code, because that is all an agent ever sees.
 * There is no session: Medium gives a program its feeds only. What the browser is asked to do is looked at as printed;
 * that the steps work was tried on the live site (`docs/live-checks.md`).
 */
export const ROOT = join(import.meta.dirname, "..", "..");
const ORIGINS = { main: site.origin, ...Object.fromEntries(Object.entries(site.hosts ?? {}).map(([name, { origin }]) => [name, origin])) };
const FEEDS = JSON.parse(readFileSync(join(import.meta.dirname, "feeds.json"), "utf8")) as { pub: string };

export type TestWorld = ProjectWorld;
export function openWorld(options: { log?: boolean } = {}): Promise<TestWorld> {
  return openProjectWorld({
    root: ROOT,
    bin: site.bin,
    origins: ORIGINS,
    session: () => ({}),
    ...(options.log === false ? { log: false } : {}),
    setup: (fake) => {
      // One feed per name: the writer of the fixture, a publication, one that stands on a domain of its own, and nobody else.
      fake.handle("feed", ({ path }) => {
        const name = decodeURIComponent(path.split("/")[2] ?? "");
        return ["@ann_reed", "@Medium"].includes(name) ? undefined : name === "kitchen-notes" ? { body: FEEDS.pub } : name === "own-notes" ? { body: FEEDS.pub.replace("<link>https://medium.com</link>", "<link>https://herbs.example?source=rss----1---4</link>") } : { status: 404, body: "<h1>404</h1>" };
      });
    },
  });
}

/** A world for one test file, closed with the checks every file needs. */
export interface Tool {
  world: TestWorld;
  /** The answer of a command that works. */
  ok: (...args: string[]) => Promise<Record<string, any>>;
  /** What a command prints for the browser: its page, the scripts of its calls as one text, and the whole answer. */
  hands: (...args: string[]) => Promise<{ page: string; calls: string; answer: Record<string, any> }>;
  no: (...args: string[]) => Promise<string>;
  close: () => Promise<void>;
}
export async function openTool(): Promise<Tool> {
  const world = await openWorld();
  const json = async (args: string[], code: number): Promise<Record<string, any>> => {
    const result = await world.run([...args, "--json"]);
    if (result.code !== code) throw new Error(`${args.join(" ")}: exit ${result.code}, not ${code}\n${result.stdout}`);
    return result.json();
  };
  return {
    world,
    ok: (...args) => json(args, 0),
    hands: async (...args) => {
      const answer = await json(args, 1);
      if (answer.code !== "NEEDS_BROWSER") throw new Error(`${args.join(" ")}: ${answer.code}\n${JSON.stringify(answer)}`);
      return { page: answer.page, calls: (answer.batch as Array<{ input: Record<string, unknown> }>).map(({ input }) => String(input.text ?? input.url ?? input.action)).join("\n"), answer };
    },
    no: async (...args) => {
      const result = await world.run(args);
      if (result.code === 0) throw new Error(`${args.join(" ")} worked\n${result.stdout}`);
      return result.stdout;
    },
    close: async () => {
      const [unmatched, problems] = [world.fake.unmatched.map(({ method, path }) => `${method} ${path}`), world.fake.problems];
      await world.close();
      if (unmatched.length || problems.length) throw new Error(`the fake saw what it does not know: ${unmatched.join(", ")} ${problems.join(", ")}`);
    },
  };
}

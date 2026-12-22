/**
 * One capture session against the board site, driven the way an agent drives
 * the desktop app's browser: a seed page of `recon serve` and one short line
 * to install the shim on a page whose policy forbids eval, then one expression
 * per step. Everything the page answered is kept for the tests.
 */
import { spawn, type ChildProcess } from "node:child_process";
import { writeFileSync } from "node:fs";
import { join } from "node:path";
import { INSTALL_LINE } from "../../src/shim/build.ts";
import { startBoardSite, type BoardSite } from "./board-site.ts";
import { launchBrowser, type Browser, type Page } from "./browser.ts";
import { asSavedToolResult, CLI, createWorld, type Result, type World } from "./harness.ts";

export const BOARD = "board";

export interface Serve {
  /** What `recon serve --json` printed when it started. */
  head: { serving: string; install: string[] };
  seed: string;
  stop: () => Promise<number | null>;
}

/** Start `recon serve` on a free port, as a child process, and read what it prints. */
export async function startServe(world: World): Promise<Serve> {
  const child: ChildProcess = spawn(process.execPath, [CLI, "serve", "--port", "0", "--json"], { env: { ...process.env, RECON_DIR: world.ledger, NO_COLOR: "1" }, stdio: ["ignore", "pipe", "pipe"] });
  const text = await new Promise<string>((resolve, reject) => {
    let out = "";
    let err = "";
    child.stdout?.on("data", (chunk) => {
      out += chunk;
      if (out.trimEnd().endsWith("}")) resolve(out);
    });
    child.stderr?.on("data", (chunk) => (err += chunk));
    child.on("exit", (code) => reject(new Error(`recon serve exited with ${code}: ${out}${err}`)));
    child.on("error", reject);
  });
  const head = JSON.parse(text) as Serve["head"];
  const seed = /http:\/\/127\.0\.0\.1:\d+\//.exec(head.serving)?.[0];
  if (!seed) throw new Error(`recon serve did not print its address: ${text}`);
  return {
    head,
    seed,
    stop: () =>
      new Promise((resolve) => {
        if (child.exitCode !== null) return resolve(child.exitCode);
        child.once("exit", (code) => resolve(code));
        child.kill("SIGTERM");
      }),
  };
}

export interface BoardStep {
  label: string;
  feature: string;
  js: string;
  /** Milliseconds to let the page be after the action, before `check()`. */
  settle?: number;
}

export const BOARD_STEPS: BoardStep[] = [
  { label: "refresh the feed", feature: "feed", js: "board.refresh()" },
  { label: "open post p-1", feature: "post", js: 'board.open("p-1")' },
  { label: "open post p-2", feature: "post", js: 'board.open("p-2")' },
  { label: "star post p-2", feature: "star", js: 'board.star("p-2")' },
  { label: "save a draft", feature: "draft", js: 'board.saveDraft("first words")' },
  { label: "count unread", feature: "unread", js: "board.unread()" },
  // A neutral label and a neutral name: the answer of a request that is read again gives the write away.
  { label: "tidy the feed", feature: "tidy", js: "board.markAll().then(() => board.noisy())" },
  { label: "look at the folders", feature: "folders", js: "board.nothing()" },
  { label: "use the old client", feature: "legacy", js: "board.legacy()" },
  // Three links that leave the page in place: a download, a download behind a redirect, a file on another host.
  { label: "download the files", feature: "files", js: '(document.querySelector("#dl").click(), document.querySelector("#att").click(), document.querySelector("#ext").click(), 1)' },
];

export interface BoardSession {
  world: World;
  site: BoardSite;
  serve: Serve;
  browser: Browser;
  page: Page;
  /** The line's answer on a page that was never seeded, then after the seed page. */
  install: { unseeded: string; seeded: string };
  missedBefore: string;
  pageload: string;
  missedAfter: string;
  pagedata: string;
  pagedataShow: string;
  marks: Map<string, string>;
  checks: Map<string, string>;
  snaps: { feed: string; board: string; none: string; noId: string };
  lastMark: string;
  missedEnd: string;
  drain: string;
  drainFile: string;
  ingest: Result;
  /** Requests the site had received when the session ended. */
  seenAtEnd: number;
  close: () => Promise<void>;
}

export async function boardSession(): Promise<BoardSession> {
  const world = createWorld();
  const site = await startBoardSite();
  let browser: Browser | undefined;
  let serve: Serve | undefined;
  try {
    serve = await startServe(world);
    browser = await launchBrowser({ hostRules: site.hostRules });
    const page = await browser.newPage();
    const say = async (expression: string): Promise<string> => String(await page.evaluate(expression));

    await page.goto(`${site.origin}/`);
    await page.evaluate("await window.started.then(() => 1)");
    const unseeded = await say(INSTALL_LINE);
    // Two navigations, as in the desktop app: the seed page, then the site.
    await page.goto(serve.seed);
    await page.goto(`${site.origin}/`);
    await page.evaluate("await window.started.then(() => 1)");
    const seeded = await say(INSTALL_LINE);

    const missedBefore = await say("__recon.missed()");
    const pageload = await say("await __recon.pageload()");
    const missedAfter = await say("__recon.missed()");
    const pagedata = await say("await __recon.pagedata()");
    const pagedataShow = await say('await __recon.pagedata({show: "SETTINGS"})');

    const marks = new Map<string, string>();
    const checks = new Map<string, string>();
    for (const step of BOARD_STEPS) {
      marks.set(step.label, await say(`__recon.mark(${JSON.stringify(step.label)}, ${JSON.stringify({ feature: step.feature })})`));
      await page.evaluate(`await Promise.resolve(${step.js}).then(() => 1)`);
      checks.set(step.label, await say("await __recon.check()"));
    }
    const snaps = {
      feed: await say('__recon.snap("feed", "#feed")'),
      board: await say('__recon.snap("board")'),
      none: await say('__recon.snap("feed", "#no-such-region")'),
      noId: await say("__recon.snap()"),
    };
    const lastMark = await say("__recon.mark()");
    const missedEnd = await say("__recon.missed()");
    const drain = await say('__recon.drain({mode: "full"})');
    const drainFile = join(world.work, "board-drain.json");
    writeFileSync(drainFile, asSavedToolResult(drain, site.origin));
    const ingest = await world.recon(["ingest", BOARD, drainFile, "--json"]);

    const b = browser;
    const sv = serve;
    return {
      world, site, serve, browser, page,
      install: { unseeded, seeded },
      missedBefore, pageload, missedAfter, pagedata, pagedataShow, marks, checks, snaps, lastMark, missedEnd, drain, drainFile, ingest,
      seenAtEnd: site.seen.length,
      close: async () => {
        await b.close();
        await sv.stop();
        await site.close();
        world.close();
      },
    };
  } catch (error) {
    await browser?.close();
    await serve?.stop();
    await site.close();
    world.close();
    throw error;
  }
}

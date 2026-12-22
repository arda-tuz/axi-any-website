import { execFile } from "node:child_process";
import { accessSync, constants, existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { delimiter, join } from "node:path";
import { pathToFileURL } from "node:url";
import { promisify } from "node:util";
import { fail } from "axi-site-kit";

/**
 * Printing an HTML file with a browser of this machine, without a window: a Chromium-family browser
 * prints a PDF and takes a picture from the command line. It gets a profile of its own, thrown away
 * after, so it knows nothing of the user's.
 */

const run = promisify(execFile);
const NAMES = ["google-chrome", "google-chrome-stable", "chromium", "chromium-browser", "microsoft-edge", "microsoft-edge-stable", "brave-browser", "chrome", "msedge"];
const PLACES = [
  "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome",
  "/Applications/Chromium.app/Contents/MacOS/Chromium",
  "/Applications/Microsoft Edge.app/Contents/MacOS/Microsoft Edge",
  "/Applications/Brave Browser.app/Contents/MacOS/Brave Browser",
  "C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe",
  "C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe",
];

const runs = (path: string): boolean => {
  try {
    accessSync(path, constants.X_OK);
    return true;
  } catch {
    return false;
  }
};

/** The browser that prints: `PZ_AXI_BROWSER`, else the first Chromium-family one on PATH or in its usual place. */
export function printer(): string | undefined {
  const named = process.env.PZ_AXI_BROWSER;
  if (named !== undefined) return named && runs(named) ? named : undefined;
  const dirs = (process.env.PATH ?? "").split(delimiter).filter(Boolean);
  for (const name of NAMES) for (const dir of dirs) if (runs(join(dir, name))) return join(dir, name);
  return PLACES.find(runs);
}

/** The width of a picture, in CSS pixels: the drawing's column with its margins. */
const WIDTH = 900;

export async function print(browser: string, html: string, out: { pdf?: string; png?: string }): Promise<void> {
  const dir = mkdtempSync(join(tmpdir(), "pz-axi-print-"));
  const chrome = async (...args: string[]): Promise<string> => {
    try {
      const { stdout } = await run(browser, ["--headless=new", "--disable-gpu", "--no-first-run", "--disable-extensions", "--hide-scrollbars", `--user-data-dir=${join(dir, "profile")}`, ...args], { timeout: 45_000, maxBuffer: 64 * 1024 * 1024 });
      return stdout;
    } catch (error) {
      return fail("IO_ERROR", `the browser ${browser} did not print the drawing: ${(error instanceof Error ? error.message : String(error)).split("\n")[0]}`, ["The HTML file is written: open it and print it from the browser's menu", "PZ_AXI_BROWSER=<path> names another Chromium-family browser"]);
    }
  };
  const made = (path: string): void => {
    if (!existsSync(path)) fail("IO_ERROR", `the browser ${browser} ended without writing ${path}`, ["The HTML file is written: open it and print it from the browser's menu"]);
  };
  try {
    const page = join(dir, "post.html");
    writeFileSync(page, html);
    if (out.pdf) {
      rmSync(out.pdf, { force: true });
      await chrome("--no-pdf-header-footer", `--print-to-pdf=${out.pdf}`, pathToFileURL(page).href);
      made(out.pdf);
    }
    if (out.png) {
      // How tall the drawing is, read by a script that only this copy has.
      const ruler = join(dir, "ruler.html");
      const measure = "<script>addEventListener('load',()=>document.fonts.ready.then(()=>{document.documentElement.dataset.tall=Math.ceil(document.documentElement.getBoundingClientRect().height)}))</script>";
      writeFileSync(ruler, readFileSync(page, "utf8").replace(/<meta http-equiv="Content-Security-Policy"[^>]*>/, "").replace("</body>", `${measure}</body>`));
      const dom = await chrome(`--window-size=${WIDTH},800`, "--virtual-time-budget=4000", "--dump-dom", pathToFileURL(ruler).href);
      const tall = Math.min(16_000, Number(/data-tall="(\d+)"/.exec(dom)?.[1]) || 1200);
      rmSync(out.png, { force: true });
      await chrome(`--window-size=${WIDTH},${tall}`, "--force-device-scale-factor=2", `--screenshot=${out.png}`, pathToFileURL(page).href);
      made(out.png);
    }
  } finally {
    rmSync(dir, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 });
  }
}

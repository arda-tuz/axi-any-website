import { spawn, type ChildProcess } from "node:child_process";
import { existsSync, mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

/**
 * A real headless Chrome that does what a hand-over prints: the calls of a `batch` one after the other, as the browser_batch tool
 * of an agent does them (real keys and a real wheel, through the DevTools protocol), or a `--script` with the `page` object of
 * `chrome-devtools-axi run`. A call that fails ends the run, as it does there.
 */
export const CHROME = ["/usr/bin/google-chrome", "/usr/bin/chromium", "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome"].find((path) => existsSync(path));

export interface BatchCall {
  name: string;
  input: Record<string, any>;
}

export interface Browser {
  /** The answers of the calls that looked at the page; `stopped` is the message of the call that failed. */
  batch: (calls: BatchCall[]) => Promise<{ said: string[]; stopped?: string }>;
  script: (file: string) => Promise<{ said: string[]; stopped?: string }>;
  /** A look at the page afterwards. */
  look: (expression: string) => Promise<any>;
  close: () => Promise<void>;
}

const sleep = (ms: number): Promise<void> => new Promise((done) => setTimeout(done, ms));
const AsyncFunction = Object.getPrototypeOf(async () => {}).constructor as new (...parts: string[]) => (...args: unknown[]) => Promise<unknown>;

/** `site` in every address is replaced by `local`, the test's own server. */
export async function openBrowser(site: string, local: string): Promise<Browser> {
  const dir = mkdtempSync(join(tmpdir(), "site-kit-e2e-chrome-"));
  const chrome: ChildProcess = spawn(CHROME as string, ["--headless=new", "--disable-gpu", "--no-first-run", "--remote-debugging-port=0", "--window-size=1000,800", `--user-data-dir=${dir}`, "about:blank"], { stdio: "ignore" });
  const ended = new Promise<void>((done) => chrome.once("exit", () => done()));
  const close = async (): Promise<void> => {
    chrome.kill();
    await ended;
    rmSync(dir, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 });
  };
  try {
    const portFile = join(dir, "DevToolsActivePort");
    for (let i = 0; i < 200 && !existsSync(portFile); i++) await sleep(50);
    const port = readFileSync(portFile, "utf8").split("\n")[0];
    let target: string | undefined;
    for (let i = 0; i < 100 && !target; i++) {
      target = ((await (await fetch(`http://127.0.0.1:${port}/json/list`)).json()) as Array<{ type: string; webSocketDebuggerUrl: string }>).find((one) => one.type === "page")?.webSocketDebuggerUrl;
      if (!target) await sleep(50);
    }
    const socket = new WebSocket(target as string);
    await new Promise((done, failed) => {
      socket.onopen = done;
      socket.onerror = failed;
    });
    const waiting = new Map<number, { done: (value: any) => void; failed: (error: Error) => void }>();
    let last = 0;
    let loaded: () => void = () => undefined;
    socket.onmessage = ({ data }) => {
      const message = JSON.parse(String(data)) as { id?: number; method?: string; result?: unknown; error?: { message: string } };
      if (message.method === "Page.loadEventFired") loaded();
      const one = message.id === undefined ? undefined : waiting.get(message.id);
      if (message.error) one?.failed(new Error(message.error.message));
      else one?.done(message.result);
    };
    const send = (method: string, params: object = {}): Promise<any> =>
      new Promise((done, failed) => {
        waiting.set(++last, { done, failed });
        socket.send(JSON.stringify({ id: last, method, params }));
      });
    await send("Page.enable");
    await send("Runtime.enable");

    const open = async (url: string): Promise<void> => {
      const load = new Promise<void>((done) => (loaded = done));
      await send("Page.navigate", { url: url.replace(site, local) });
      await load;
    };
    // `replMode` is what lets a call of the browser tool begin with `await`.
    const evaluate = async (expression: string): Promise<any> => {
      const { result, exceptionDetails } = await send("Runtime.evaluate", { expression, awaitPromise: true, returnByValue: true, replMode: true });
      if (exceptionDetails) throw new Error(exceptionDetails.exception?.description?.split("\n    at ")[0] ?? exceptionDetails.text);
      return result.value;
    };
    const press = async (key: string): Promise<void> => {
      const known = { Enter: { key: "Enter", code: "Enter", windowsVirtualKeyCode: 13, text: "\r" } }[key];
      if (!known) throw new Error(`this test browser has no key ${key}`);
      await send("Input.dispatchKeyEvent", { type: "keyDown", ...known });
      await send("Input.dispatchKeyEvent", { type: "keyUp", ...known });
    };
    const type = async (text: string): Promise<void> => {
      for (const key of text) {
        await send("Input.dispatchKeyEvent", { type: "keyDown", key, text: key });
        await send("Input.dispatchKeyEvent", { type: "keyUp", key });
      }
    };
    const run = async (does: (said: string[]) => Promise<void>): Promise<{ said: string[]; stopped?: string }> => {
      const said: string[] = [];
      try {
        await does(said);
        return { said };
      } catch (error) {
        return { said, stopped: (error as Error).message };
      }
    };

    return {
      batch: (calls) =>
        run(async (said) => {
          for (const { name, input } of calls) {
            if (name === "navigate") await open(input.url);
            else if (name === "javascript_tool") said.push([].concat((await evaluate(input.text)) as never).join("\n"));
            else if (name !== "computer") throw new Error(`this test browser has no tool ${name}`);
            else if (input.action === "wait") await sleep(input.duration * 1000);
            else if (input.action === "type") await type(input.text);
            else if (input.action === "key") await press(String(input.text).replace("Return", "Enter"));
            else if (input.action === "scroll") await send("Input.dispatchMouseEvent", { type: "mouseWheel", x: input.coordinate[0], y: input.coordinate[1], deltaX: 0, deltaY: input.scroll_amount * 100 });
            else throw new Error(`this test browser has no action ${input.action}`);
          }
        }),
      script: (file) =>
        run(async (said) => {
          const page = { open, press, type, eval: (code: string) => evaluate(`await (${code})()`) };
          await new AsyncFunction("page", "console", readFileSync(file, "utf8"))(page, { log: (text: unknown) => said.push(String(text)) });
        }),
      look: evaluate,
      close: async () => {
        socket.close();
        await close();
      },
    };
  } catch (error) {
    await close();
    throw error;
  }
}

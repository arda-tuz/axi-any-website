/**
 * A real Chrome for the end-to-end tests, driven over the DevTools pipe.
 *
 * The browser is started headless with a throw-away profile and is spoken to
 * through its own stdio pipes: no debugging port is opened, nothing attaches
 * to a browser the user runs, and no driver package is needed. `evaluate`
 * mirrors what an agent's `javascript_tool` does: one expression, REPL
 * semantics (top-level await), the result returned by value.
 */
import { spawn, type ChildProcess } from "node:child_process";
import { existsSync, mkdtempSync, readdirSync, rmSync } from "node:fs";
import { homedir, tmpdir } from "node:os";
import { delimiter, join } from "node:path";
import type { Readable, Writable } from "node:stream";

function findChrome(): string {
  const fromEnv = process.env.RECON_E2E_CHROME;
  if (fromEnv) return fromEnv;
  const names = ["google-chrome", "google-chrome-stable", "chromium", "chromium-browser"];
  for (const dir of (process.env.PATH ?? "").split(delimiter)) {
    for (const name of names) if (dir && existsSync(join(dir, name))) return join(dir, name);
  }
  const cache = join(homedir(), ".cache", "ms-playwright");
  if (existsSync(cache)) {
    for (const entry of readdirSync(cache).sort().reverse()) {
      const candidate = join(cache, entry, "chrome-linux64", "chrome");
      if (/^chromium-\d+$/.test(entry) && existsSync(candidate)) return candidate;
    }
  }
  throw new Error("no Chrome or Chromium found: set RECON_E2E_CHROME to a browser binary");
}

interface Pending {
  resolve: (value: any) => void;
  reject: (error: Error) => void;
}

export interface Page {
  goto: (url: string) => Promise<void>;
  /** Evaluate one expression in the page, as an agent's javascript_tool does. A promise is awaited only when the expression says `await`. */
  evaluate: <T = unknown>(expression: string) => Promise<T>;
  /** Load the same address again. */
  reload: () => Promise<void>;
  /** Evaluate a script in every new document before the page's own scripts: what a CDP driver's init script does. */
  addInitScript: (source: string) => Promise<void>;
  /** Put files into a file input, as a browser tool's file upload does: the bytes never pass through the caller's text. */
  setFiles: (selector: string, files: string[]) => Promise<void>;
  /** Poll an expression until it is truthy. */
  waitFor: (expression: string, timeoutMs?: number) => Promise<void>;
  /** Start recording the page's network traffic as the browser itself sees it (cookies and all). */
  startHar: () => Promise<void>;
  /** The recording so far as a HAR 1.2 document, like the one DevTools saves. */
  har: () => Promise<{ log: { version: string; creator: { name: string; version: string }; entries: unknown[] } }>;
  close: () => Promise<void>;
}

export interface Browser {
  newPage: () => Promise<Page>;
  close: () => Promise<void>;
}

export async function launchBrowser(options: { hostRules?: string } = {}): Promise<Browser> {
  const profile = mkdtempSync(join(tmpdir(), "recon-e2e-chrome-"));
  const args = [
    "--headless=new",
    "--remote-debugging-pipe",
    `--user-data-dir=${profile}`,
    "--no-first-run",
    "--no-default-browser-check",
    "--disable-extensions",
    "--disable-background-networking",
    "--disable-component-update",
    "--disable-default-apps",
    "--disable-sync",
    "--disable-gpu",
    "--mute-audio",
    "--password-store=basic",
    ...(options.hostRules ? [`--host-resolver-rules=${options.hostRules}`] : []),
    ...(process.env.RECON_E2E_CHROME_ARGS ? process.env.RECON_E2E_CHROME_ARGS.split(/\s+/).filter(Boolean) : []),
    "about:blank",
  ];
  const child: ChildProcess = spawn(findChrome(), args, { stdio: ["ignore", "ignore", "pipe", "pipe", "pipe"] });
  let stderr = "";
  child.stderr?.on("data", (chunk) => (stderr = (stderr + String(chunk)).slice(-4000)));
  const toChrome = child.stdio[3] as Writable;
  const fromChrome = child.stdio[4] as Readable;

  let nextId = 1;
  const pending = new Map<number, Pending>();
  const listeners = new Set<(message: any) => void>();
  let buffer = Buffer.alloc(0);
  let exited = false;
  fromChrome.on("data", (chunk: Buffer) => {
    buffer = Buffer.concat([buffer, chunk]);
    for (let end = buffer.indexOf(0); end !== -1; end = buffer.indexOf(0)) {
      const message = JSON.parse(buffer.subarray(0, end).toString("utf8"));
      buffer = buffer.subarray(end + 1);
      if (message.id !== undefined) {
        const waiter = pending.get(message.id);
        pending.delete(message.id);
        if (message.error) waiter?.reject(new Error(`${message.error.message}`));
        else waiter?.resolve(message.result);
      } else for (const listener of listeners) listener(message);
    }
  });
  child.on("exit", () => {
    exited = true;
    for (const waiter of pending.values()) waiter.reject(new Error(`the browser exited: ${stderr.slice(-600)}`));
    pending.clear();
  });

  const send = (method: string, params: Record<string, unknown> = {}, sessionId?: string): Promise<any> => {
    if (exited) return Promise.reject(new Error(`the browser is not running: ${stderr.slice(-600)}`));
    const id = nextId++;
    return new Promise((resolve, reject) => {
      pending.set(id, { resolve, reject });
      toChrome.write(`${JSON.stringify({ id, method, params, ...(sessionId ? { sessionId } : {}) })}\0`);
    });
  };

  // Fails here, with Chrome's own message, when the browser cannot start.
  await send("Browser.getVersion");

  const newPage = async (): Promise<Page> => {
    const { targetId } = await send("Target.createTarget", { url: "about:blank" });
    const { sessionId } = await send("Target.attachToTarget", { targetId, flatten: true });
    await send("Page.enable", {}, sessionId);
    await send("Runtime.enable", {}, sessionId);

    const evaluate = async <T>(expression: string): Promise<T> => {
      const result = await send("Runtime.evaluate", { expression, awaitPromise: true, returnByValue: true, replMode: true }, sessionId);
      if (result.exceptionDetails) {
        const detail = result.exceptionDetails;
        throw new Error(`page evaluation failed: ${detail.exception?.description ?? detail.text}`);
      }
      return result.result.value as T;
    };
    const waitFor = async (expression: string, timeoutMs = 8000): Promise<void> => {
      const deadline = Date.now() + timeoutMs;
      let last: unknown;
      for (;;) {
        try {
          last = await evaluate(expression);
          if (last) return;
        } catch (error) {
          // The page may be between two documents; try again until the deadline.
          last = error;
        }
        if (Date.now() > deadline) throw new Error(`timed out waiting for: ${expression} (last: ${String(last)})`);
        await new Promise((resolve) => setTimeout(resolve, 25));
      }
    };
    const untilLoaded = (): Promise<void> =>
      new Promise<void>((resolve) => {
        const listener = (message: any): void => {
          if (message.sessionId === sessionId && message.method === "Page.loadEventFired") {
            listeners.delete(listener);
            resolve();
          }
        };
        listeners.add(listener);
      });
    const goto = async (url: string): Promise<void> => {
      const loaded = untilLoaded();
      const result = await send("Page.navigate", { url }, sessionId);
      if (result.errorText) throw new Error(`navigation to ${url} failed: ${result.errorText}`);
      await loaded;
    };
    const reload = async (): Promise<void> => {
      const loaded = untilLoaded();
      await send("Page.reload", {}, sessionId);
      await loaded;
    };
    const addInitScript = async (source: string): Promise<void> => {
      await send("Page.addScriptToEvaluateOnNewDocument", { source }, sessionId);
    };
    const setFiles = async (selector: string, files: string[]): Promise<void> => {
      const { root } = await send("DOM.getDocument", { depth: 0 }, sessionId);
      const { nodeId } = await send("DOM.querySelector", { nodeId: root.nodeId, selector }, sessionId);
      if (!nodeId) throw new Error(`no element matches ${selector}`);
      await send("DOM.setFileInputFiles", { nodeId, files }, sessionId);
    };

    // HAR recording from the Network domain: what DevTools' "Save all as HAR" would hold.
    const pairs = (headers: Record<string, string> = {}): { name: string; value: string }[] => Object.entries(headers).map(([name, value]) => ({ name, value: String(value) }));
    const entries: any[] = [];
    const open = new Map<string, any>();
    // The headers as they went over the wire come in events of their own, in no fixed order with the request's other
    // events (they can even be first), and the hops of a redirect share one id: kept in order here, joined in `har()`.
    const wire = new Map<string, { sent: any[]; received: any[] }>();
    const onNetwork = (message: any): void => {
      if (message.sessionId !== sessionId || typeof message.method !== "string" || !message.method.startsWith("Network.")) return;
      const p = message.params;
      const entry = open.get(p.requestId);
      if (message.method === "Network.requestWillBeSentExtraInfo" || message.method === "Network.responseReceivedExtraInfo") {
        const events = wire.get(p.requestId) ?? { sent: [], received: [] };
        wire.set(p.requestId, events);
        events[message.method === "Network.requestWillBeSentExtraInfo" ? "sent" : "received"].push(pairs(p.headers));
      } else if (message.method === "Network.requestWillBeSent") {
        if (entry && p.redirectResponse) {
          entry.response = { status: p.redirectResponse.status, headers: pairs(p.redirectResponse.headers), content: { mimeType: p.redirectResponse.mimeType ?? "", size: 0 } };
          entry.done = true;
          entry.onWire = p.redirectHasExtraInfo;
        }
        const next = {
          id: p.requestId,
          startedDateTime: new Date(p.wallTime * 1000).toISOString(),
          time: 0,
          started: p.timestamp,
          _resourceType: String(p.type ?? "other").toLowerCase(),
          request: { method: p.request.method, url: p.request.url, headers: pairs(p.request.headers), ...(p.request.postData !== undefined ? { postData: { mimeType: p.request.headers["Content-Type"] ?? p.request.headers["content-type"] ?? "", text: p.request.postData } } : {}) },
          response: { status: 0, headers: [], content: { mimeType: "", size: 0 } },
        };
        entries.push(next);
        open.set(p.requestId, next);
      } else if (!entry) {
        if (message.method === "Network.webSocketCreated") {
          const socket = { id: p.requestId, startedDateTime: new Date().toISOString(), time: 0, _resourceType: "websocket", request: { method: "GET", url: p.url, headers: [] }, response: { status: 101, headers: [], content: { mimeType: "", size: 0 } }, _webSocketMessages: [] as unknown[], done: true };
          entries.push(socket);
          open.set(p.requestId, socket);
        }
      } else if (message.method === "Network.responseReceived") {
        entry.response = { status: p.response.status, headers: pairs(p.response.headers), content: { mimeType: p.response.mimeType ?? "", size: 0 } };
        entry._resourceType = String(p.type ?? entry._resourceType).toLowerCase();
        entry.onWire = p.hasExtraInfo;
      } else if (message.method === "Network.loadingFinished" || message.method === "Network.loadingFailed") {
        entry.time = Math.max(0, Math.round((p.timestamp - entry.started) * 1000));
        entry.done = true;
        // Bodies are fetched as each request ends: the browser drops them when the page navigates.
        if (message.method === "Network.loadingFinished" && entry._resourceType !== "websocket") {
          entry.body = send("Network.getResponseBody", { requestId: p.requestId }, sessionId).catch(() => null);
        }
      } else if (message.method === "Network.webSocketFrameSent" || message.method === "Network.webSocketFrameReceived") {
        entry._webSocketMessages?.push({ type: message.method.endsWith("Sent") ? "send" : "receive", time: Date.now() / 1000, opcode: p.response.opcode, data: p.response.payloadData });
      }
    };
    const startHar = async (): Promise<void> => {
      listeners.add(onNetwork);
      await send("Network.enable", {}, sessionId);
    };
    const har: Page["har"] = async () => {
      const out: unknown[] = [];
      for (const entry of entries) {
        const { id, started: _started, done: _done, onWire, body, ...rest } = entry;
        // `onWire` is false for an answer from the cache: it has no such events, the next hop's are not its own.
        const events = onWire === false ? undefined : wire.get(id);
        rest.request.headers = events?.sent.shift() ?? rest.request.headers;
        rest.response.headers = events?.received.shift() ?? rest.response.headers;
        const got = await body;
        if (got) {
          rest.response.content.text = got.body;
          rest.response.content.size = got.body.length;
          if (got.base64Encoded) rest.response.content.encoding = "base64";
        }
        out.push(rest);
      }
      return { log: { version: "1.2", creator: { name: "recon-e2e", version: "1" }, entries: out } };
    };
    return { goto, reload, addInitScript, setFiles, evaluate, waitFor, startHar, har, close: async () => void (await send("Target.closeTarget", { targetId })) };
  };

  const close = async (): Promise<void> => {
    if (!exited) {
      await Promise.race([send("Browser.close").catch(() => undefined), new Promise((resolve) => setTimeout(resolve, 3000))]);
      if (!exited) child.kill("SIGKILL");
      await new Promise<void>((resolve) => (exited ? resolve() : child.once("exit", () => resolve())));
    }
    rmSync(profile, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 });
  };

  return { newPage, close };
}

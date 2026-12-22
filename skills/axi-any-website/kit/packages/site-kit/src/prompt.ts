import type { SiteClient } from "./http.ts";

/**
 * Sign-in is the one place a site CLI asks for input. In a terminal the prompts go to stderr, so
 * stdout stays structured, and a secret is read without echo. Without a terminal the answers are
 * the lines of stdin, in the order the prompts ask for them.
 */
export function isInteractive(): boolean {
  return Boolean(process.stdin.isTTY && process.stderr.isTTY);
}

let piped: Promise<string[]> | undefined;

/** The next line of a piped stdin; "cancelled" when the prompts ask for more than was piped. */
async function pipedLine(): Promise<string> {
  piped ??= readStdinText().then((text) => text.split(/\r?\n/));
  const lines = await piped;
  if (lines.length === 0 || (lines.length === 1 && lines[0] === "")) throw new Error("cancelled");
  return (lines.shift() as string).trim();
}

export async function promptVisible(label: string): Promise<string> {
  if (!isInteractive()) return pipedLine();
  const { createInterface } = await import("node:readline");
  const rl = createInterface({ input: process.stdin, output: process.stderr, terminal: true });
  return new Promise((resolve) => {
    rl.question(label, (answer) => {
      rl.close();
      resolve(answer.trim());
    });
  });
}

export function promptHidden(label: string): Promise<string> {
  if (!isInteractive()) return pipedLine();
  const stdin = process.stdin;
  return new Promise((resolve, reject) => {
    process.stderr.write(label);
    stdin.setRawMode(true);
    stdin.resume();
    stdin.setEncoding("utf8");
    let value = "";
    let escape = false;
    const finish = (): void => {
      stdin.setRawMode(false);
      stdin.pause();
      stdin.off("data", onData);
      process.stderr.write("\n");
    };
    const onData = (chunk: string): void => {
      for (const ch of chunk) {
        if (escape) {
          // Swallow the rest of a terminal escape sequence (arrow keys and the like).
          if (/[a-zA-Z~]/.test(ch)) escape = false;
          continue;
        }
        if (ch === "\r" || ch === "\n" || ch === "\u0004") {
          finish();
          resolve(value);
          return;
        }
        if (ch === "\u0003") {
          finish();
          reject(new Error("cancelled"));
          return;
        }
        if (ch === "\u001b") {
          escape = true;
          continue;
        }
        if (ch === "\u007f" || ch === "\b") {
          value = [...value].slice(0, -1).join("");
          continue;
        }
        if (ch < " ") continue;
        value += ch;
      }
    };
    stdin.on("data", onData);
  });
}

export async function readStdinText(): Promise<string> {
  const chunks: Buffer[] = [];
  for await (const chunk of process.stdin) chunks.push(chunk as Buffer);
  return Buffer.concat(chunks).toString("utf8");
}

/** What a site's `login` hook gets: two prompts and an empty session to sign in with. */
export interface LoginIO {
  /** Ask for something that may be shown while typed (an email address). */
  ask: (label: string) => Promise<string>;
  /** Ask for a secret; a terminal does not echo it, and it is not stored. */
  askHidden: (label: string) => Promise<string>;
  /** A client with an empty session. Cookies the site sets while signing in are collected in it. */
  client: SiteClient;
}

/** The hook signs in through `io.client`; the kit then checks the session and stores it. */
export type LoginResult = void;

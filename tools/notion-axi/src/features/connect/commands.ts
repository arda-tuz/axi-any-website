import { fork } from "node:child_process";
import { createHash, randomBytes } from "node:crypto";
import { existsSync, mkdirSync, readFileSync, rmSync } from "node:fs";
import { createServer, type AddressInfo } from "node:net";
import { extname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { at, dict, fail, flagBool, flagString, handOver, head, moves, readSession, resolveOrigin, SiteClient, stateDir, str, usage, view, writeJsonAtomic, writeSession, type Command, type Group } from "axi-site-kit";
import { connectionFile } from "../../connections.ts";
import { short } from "../../ids.ts";
import { site } from "../../site.ts";
import { currentWorkspace } from "../../workspace.ts";
import { operations } from "./api.ts";
import { finishInBackground, heldByNtn, ntn, startLogin } from "./ntn.ts";
import { connections, mcpNow, restNow, WAYS, type Connection, type Way } from "./state.ts";

const BIN = "notion-axi";
const PAGE = "https://app.notion.com/?target=integrations";
const FIX: Record<Way, string> = { page: `${BIN} auth import --browser any`, rest: `${BIN} connect rest`, mcp: `${BIN} connect mcp` };
const inUse = (): Promise<{ id: string; name: string } | undefined> => currentWorkspace().catch(() => undefined);
const elsewhere = (one: Connection, space: { id: string } | undefined): boolean => Boolean(one.workspace.id && space && one.workspace.id !== space.id);

/** The next command asks for the token anew instead of taking the one kept in the session. */
function forget(way: "rest" | "mcp"): void {
  const session = readSession(site);
  if (!session?.tokens[way]) return;
  const { [way]: _, ...tokens } = session.tokens;
  writeSession(site, { ...session, tokens });
}

const show: Command = {
  spec: { path: "connect show", summary: "The three ways into Notion this tool uses: whether each works, for which workspace, and how long", examples: [`${BIN} connect`], screen: "item" },
  run: async () => {
    const [all, space] = await Promise.all([connections(), inUse()]);
    const rows = all.map((one) => ({ way: one.way, is: WAYS[one.way], state: elsewhere(one, space) ? "works, for another workspace" : one.state, workspace: one.workspace.name || (one.way === "page" && one.state === "works" ? "all of the account" : "-"), as: one.who, lasts: one.lasts, from: one.from }));
    const broken = all.filter((one) => one.state === "missing" || one.state === "refused" || elsewhere(one, space));
    return {
      ...head(view("connections of this tool"), { page: PAGE }),
      workspace_in_use: space?.name ?? "-",
      connections: rows,
      ...moves([...broken.map((one) => ({ action: `connect ${WAYS[one.way]}`, command: FIX[one.way] })), { action: "work in another workspace", command: `${BIN} workspace use <name>` }]),
    };
  },
};

const AGAIN = { name: "again", type: "boolean" as const, desc: "Make a new connection although the present one works" };
/** What a command that connects says when there is nothing to do. */
async function already(way: "rest" | "mcp"): Promise<Record<string, unknown> | undefined> {
  const [now, space] = await Promise.all([way === "rest" ? restNow() : mcpNow(), inUse()]);
  return now.state === "works" && !elsewhere(now, space) ? { result: `${WAYS[way]} is connected already (no-op)`, outcome: "no-op", workspace: now.workspace.name || "-", lasts: now.lasts, help: [`A new connection: \`${BIN} connect ${way} --again\``] } : undefined;
}

/** A token the person has: asked whose it is before it is stored, with a request of its own so that no other token can answer for it. */
async function storeToken(path: string): Promise<Record<string, unknown>> {
  let token: string;
  try {
    token = readFileSync(path === "-" ? 0 : path, "utf8").trim();
  } catch {
    return fail("VALIDATION_ERROR", `the file ${path} cannot be read`);
  }
  if (!token || /\s/.test(token)) usage(path === "-" ? "stdin holds no token" : `${path} holds no token`, ["The file holds the token and nothing else"]);
  const answer = await fetch(`${resolveOrigin(site, "api")}/v1/users/me`, { headers: { authorization: `Bearer ${token}`, "notion-version": "2026-12-01", accept: "application/json", "user-agent": `${site.bin}/${site.version}` }, signal: AbortSignal.timeout(20_000) }).catch(() => fail("NETWORK_ERROR", "api.notion.com was not reached"));
  const bot = dict(await answer.json().catch(() => ({})));
  if (!answer.ok) return fail("AUTH_REQUIRED", `Notion does not accept this token (HTTP ${answer.status}); nothing was stored`, ["Make one under Settings, Connections, Personal access tokens"]);
  const workspace = { id: str(at(bot, "bot.workspace_id")), name: str(at(bot, "bot.workspace_name"), "-") };
  mkdirSync(stateDir(site), { recursive: true });
  writeJsonAtomic(join(stateDir(site), workspace.id ? `rest-${workspace.id}.json` : "rest.json"), { token });
  forget("rest");
  const space = await inUse();
  return { result: "connected the official API with this token", workspace: workspace.name, ...(space && workspace.id && space.id !== workspace.id ? { note: `the workspace in use is '${space.name}': \`${BIN} workspace use ${short(workspace.id)}\` changes to this one` } : {}), help: [`Run \`${BIN} connect\` to see all three connections`] };
}

const rest: Command = {
  spec: {
    path: "connect rest",
    summary: "Connect the official API: prints an address where a person allows it, and finishes by itself",
    kind: "write",
    flags: [
      { name: "finish", type: "boolean", desc: "Wait here until the person has allowed it (up to 5 minutes)" },
      { name: "token-file", type: "string", value: "<path|->", desc: "Use a token you have, from a file or stdin" },
      AGAIN,
    ],
    notes: ["Works through `ntn`, Notion's own command line tool, which keeps the token in the key store of this machine", "Ends with `code: NEEDS_BROWSER` until the person has allowed it"],
    examples: [`${BIN} connect rest`, `${BIN} connect rest --token-file ./token.txt`],
  },
  run: async (parsed) => {
    const file = flagString(parsed, "token-file");
    if (file !== undefined) return storeToken(file);
    if (flagBool(parsed, "finish")) {
      const { ok, out } = await ntn(["login", "poll"], { timeoutMs: 300_000, anyWorkspace: true });
      forget("rest");
      const now = await restNow();
      if (now.state !== "works") fail("AUTH_REQUIRED", `the official API is not connected yet${ok || !out ? "" : `: ${out.split("\n")[0]}`}`, [`Start again: \`${BIN} connect rest\``]);
      return { result: "connected the official API", workspace: now.workspace.name || "-", lasts: now.lasts, help: [`Run \`${BIN} connect\` to see all three connections`] };
    }
    if (!flagBool(parsed, "again")) {
      const done = await already("rest");
      if (done) return done;
    }
    const [{ address, code }, space] = await Promise.all([startLogin(), inUse()]);
    finishInBackground();
    forget("rest");
    return handOver({
      because: "only a person who is signed in to Notion can give this tool access",
      target: `the official API${space ? ` for the workspace '${space.name}'` : ""}`,
      about: { code_to_compare: code, waiting: "a process in the background finishes the connection as soon as it is allowed" },
      page: address,
      steps: [`Open ${address} in a browser that is signed in to Notion`, `Compare the code on the page: it has to be ${code}`, `Choose the workspace${space ? ` '${space.name}'` : ""}, and let the person allow the access`],
      readBack: `${BIN} connect`,
      help: [`To wait for it instead: \`${BIN} connect rest --finish\``],
    });
  },
};

const freePort = (): Promise<number> =>
  new Promise((resolve, reject) => {
    const probe = createServer();
    probe.on("error", reject);
    probe.listen(0, "127.0.0.1", () => {
      const { port } = probe.address() as AddressInfo;
      probe.close(() => resolve(port));
    });
  });

/** The process that waits for the browser; it lives on after this command and ends by itself after ten minutes. */
function listen(input: Record<string, string>): Promise<void> {
  const here = fileURLToPath(import.meta.url);
  return new Promise((resolve, reject) => {
    const child = fork(join(here, "..", `listen${extname(here)}`), [], { detached: true, stdio: "ignore", env: { ...process.env, NOTION_AXI_GRANT: JSON.stringify(input) } });
    child.once("message", () => {
      child.disconnect();
      child.unref();
      resolve();
    });
    child.once("exit", () => reject(new Error("the process that waits for the browser did not start")));
  });
}

const mcp: Command = {
  spec: {
    path: "connect mcp",
    summary: "Connect the MCP server: prints an address where a person allows it, and finishes by itself",
    kind: "write",
    flags: [AGAIN],
    notes: ["The browser has to be on this machine: Notion sends it back to an address of this machine, where a process waits for ten minutes", "Ends with `code: NEEDS_BROWSER` until the person has allowed it"],
    examples: [`${BIN} connect mcp`],
  },
  run: async (parsed) => {
    if (!flagBool(parsed, "again")) {
      const done = await already("mcp");
      if (done) return done;
    }
    const [port, space] = await Promise.all([freePort(), inUse()]);
    const redirect = `http://127.0.0.1:${port}/callback`;
    const client = dict(await SiteClient.withSession(site, operations, { via: "import" }).call("connect-register", { body: { client_name: site.bin, redirect_uris: [redirect], grant_types: ["authorization_code", "refresh_token"], response_types: ["code"], token_endpoint_auth_method: "none" } }));
    const [verifier, state] = [randomBytes(48).toString("base64url"), randomBytes(16).toString("base64url")];
    mkdirSync(stateDir(site), { recursive: true });
    await listen({ folder: stateDir(site), port: String(port), state, verifier, client_id: str(client.client_id) });
    const address = new URL(`${resolveOrigin(site, "mcp")}/authorize`);
    const asks = { response_type: "code", client_id: str(client.client_id), redirect_uri: redirect, state, code_challenge: createHash("sha256").update(verifier).digest("base64url"), code_challenge_method: "S256", resource: `${site.hosts?.mcp?.origin}/mcp` };
    for (const [key, value] of Object.entries(asks)) address.searchParams.set(key, value);
    return handOver({
      because: "only a person who is signed in to Notion can give this tool access",
      target: `the MCP server${space ? ` for the workspace '${space.name}'` : ""}`,
      about: { waiting: "a process on this machine waits ten minutes for the browser and finishes the connection" },
      page: address.href,
      steps: ["Open the address of `page` in a browser on this machine that is signed in to Notion", `Choose the workspace${space ? ` '${space.name}'` : ""}, and let the person allow the access`, `The browser then shows '${BIN} is connected to ...'`],
      readBack: `${BIN} connect`,
    });
  },
};

const off: Command = {
  spec: { path: "connect off", summary: "Forget a connection on this machine", kind: "write", positionals: [{ name: "way", desc: "rest or mcp", required: true }], notes: [`The page session ends with \`${BIN} auth logout\``, `Notion still lists the program: \`${BIN} workspace disconnect <name>\` ends it there too`], examples: [`${BIN} connect off mcp`] },
  run: async (parsed) => {
    const way = parsed.positionals[0];
    if (way !== "rest" && way !== "mcp") return usage(way === "page" ? "the page session is no connection of this command" : `there is no connection '${way}'`, [way === "page" ? `Run \`${BIN} auth logout\`` : "Give rest or mcp"]);
    const file = connectionFile(site, way);
    const stored = existsSync(file);
    if (stored) rmSync(file);
    const held = way === "rest" && Boolean(await heldByNtn());
    if (held) await ntn(["logout"]);
    forget(way);
    if (!stored && !held) return { result: `${WAYS[way]} was not connected (no-op)`, outcome: "no-op" };
    return { result: `forgot the connection to ${WAYS[way]}`, removed: [stored ? "the stored connection" : "", held ? "the token `ntn` held" : ""].filter(Boolean).join(", "), ...(process.env.NOTION_API_TOKEN && way === "rest" ? { note: "NOTION_API_TOKEN is still set and is used" } : {}), help: [`Connect again: \`${BIN} connect ${way}\``, `End it at Notion too: \`${BIN} workspace connections\``] };
  },
};

const connect: Group = {
  name: "connect",
  summary: "The three connections of this tool: page session, official API, MCP server",
  subcommands: { show, rest, mcp, off },
  fallback: "show",
};

export default connect;

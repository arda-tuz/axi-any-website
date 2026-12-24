import { execFile, spawn } from "node:child_process";
import { fail, savedDefault } from "axi-site-kit";
import { site } from "../../site.ts";

/** Notion's own command line tool: it signs in with a code, and keeps a token for each workspace in the key store of the machine. */
const INSTALL = ["Install it: `curl -fsSL https://ntn.dev | bash` or `npm install -g ntn`", "Or make a token on the page (Settings, Connections, Personal access tokens), put it into a file and run `notion-axi connect rest --token-file <file>`"];

const environment = (): NodeJS.ProcessEnv => {
  const workspace = savedDefault(site, "workspace")?.value;
  return { ...process.env, ...(workspace ? { NOTION_WORKSPACE_ID: workspace } : {}) };
};

export function ntn(args: string[], options: { timeoutMs?: number; anyWorkspace?: boolean } = {}): Promise<{ ok: boolean; out: string }> {
  return new Promise((resolve, reject) =>
    execFile("ntn", args, { timeout: options.timeoutMs ?? 20_000, env: options.anyWorkspace ? process.env : environment() }, (error, stdout, stderr) => {
      if (error && (error as NodeJS.ErrnoException).code === "ENOENT") {
        try {
          fail("VALIDATION_ERROR", "Notion's command line tool `ntn` is not installed, and it makes this connection", INSTALL);
        } catch (missing) {
          reject(missing as Error);
        }
      } else resolve({ ok: !error, out: `${stdout}${stderr}`.trim() });
    }),
  );
}

/** The token `ntn` holds for the workspace in use; empty when it holds none or is not there. */
export const heldByNtn = (): Promise<string> => ntn(["auth", "token", "--plain"]).then(({ ok, out }) => (ok ? out : ""), () => "");

/** Start signing in: the address and the code to compare. The workspace is chosen on Notion's page. */
export async function startLogin(): Promise<{ address: string; code: string }> {
  const { ok, out } = await ntn(["login", "--no-browser"], { anyWorkspace: true });
  const address = /https:\/\/\S+/.exec(out)?.[0];
  if (!ok || !address) fail("NOTION_ERROR", `\`ntn login\` gave no address: ${out.slice(0, 200) || "it said nothing"}`, ["Run `ntn login` yourself to see why"]);
  return { address, code: new URL(address).searchParams.get("verificationCode") ?? "" };
}

/** `ntn login poll` waits for the person and stores the token itself, so it may outlive this command. */
export function finishInBackground(): void {
  const child = spawn("ntn", ["login", "poll"], { detached: true, stdio: "ignore" });
  child.on("error", () => undefined);
  child.unref();
}

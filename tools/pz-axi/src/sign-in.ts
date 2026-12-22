import { decodeEntities, fail, isAxiError, reportDrift, type LoginIO } from "axi-site-kit";
import { site } from "./site.ts";

/**
 * SITE HOOK `login`: Piazza's own sign-in form (`/account/login`, a plain HTML form: email, password,
 * "Remember me", and the csrf token of the page), filled in with an email address and a password.
 *
 * - Both come from the environment (`PZ_AXI_EMAIL`, `PZ_AXI_PASSWORD`), else from the prompts, which read
 *   the lines of stdin when there is no terminal. No flag takes them: a command line is seen by every
 *   process of the machine and kept in the shell's history.
 * - They are sent to the form and forgotten: what is stored is the session the site answers with.
 * - The form is sent only while it asks for nothing else. Should it ask for a proof that a person or a
 *   real browser is there, that proof is not made up: signing in is then a browser's (`auth import`).
 *
 * Built from the page's HTML (read signed out, 2026-12-22) and tested against the fake alone: no
 * account was signed in with it live.
 */

export const EMAIL_VARIABLE = `${site.envPrefix}_EMAIL`;
export const PASSWORD_VARIABLE = `${site.envPrefix}_PASSWORD`;

const FIELDS = new Set(["from", "email", "password", "remember", "csrf_token"]);
const FROM_BROWSER = `Sign in at ${site.origin} in a browser, then run \`${site.bin} auth import --browser any\``;

const attribute = (tag: string, name: string): string => decodeEntities(new RegExp(`\\s${name}\\s*=\\s*"([^"]*)"`, "i").exec(tag)?.[1] ?? "");

/** The value of a variable, taken out of the environment so that nothing started later inherits it. */
function take(name: string): string | undefined {
  const value = process.env[name];
  delete process.env[name];
  return value === "" ? undefined : value;
}

export async function signIn({ ask, askHidden, client }: LoginIO): Promise<void> {
  const [knownEmail, knownPassword] = [take(EMAIL_VARIABLE), take(PASSWORD_VARIABLE)];
  const email = (knownEmail ?? (await ask(`${site.name} email: `))).trim();
  const password = knownPassword ?? (await askHidden("Password: "));
  if (!email || !password) fail("VALIDATION_ERROR", `the ${email ? "password" : "email address"} is empty`, ["Nothing was sent"]);

  const page = String(await client.call("sign-in-page"));
  const form = /<form\b[^>]*\bid="login-form"[\s\S]*?<\/form>/i.exec(page)?.[0];
  const inputs = new Map([...(form ?? "").matchAll(/<(?:input|textarea|select)\b[^>]*>/gi)].map(([tag]) => [attribute(tag, "name"), attribute(tag, "value")]));
  inputs.delete("");
  if (!form || !inputs.has("email") || !inputs.has("password") || !inputs.get("csrf_token")) {
    reportDrift(site, "the sign-in page no longer has the form this tool fills in", { where: "sign-in-page", expected: `the inputs ${[...FIELDS].join(", ")}`, observed: [...inputs.keys()] });
  }
  const more = [...inputs.keys()].filter((name) => !FIELDS.has(name));
  if (more.length) fail("AUTH_REQUIRED", `${site.name}'s sign-in form asks for more than an email address and a password (${more.join(", ")}): this tool does not answer that`, ["The password was not sent", FROM_BROWSER]);

  let answer = "";
  try {
    answer = String(await client.call("sign-in", { body: { from: inputs.get("from") ?? "", email, password, remember: "on", csrf_token: inputs.get("csrf_token") } }));
  } catch (error) {
    // Being sent back to the start page is the site's "no" to this form.
    if (!isAxiError(error) || error.code !== "AUTH_REQUIRED") throw error;
  }
  if (client.missing().length) {
    const said = /\bvar ERROR_MSG = "((?:[^"\\]|\\.)*)"/.exec(answer)?.[1]?.replace(/\\(.)/g, "$1").replace(/<[^>]*>/g, " ").trim();
    fail("AUTH_REQUIRED", `${site.name} did not sign this account in${said ? `: "${said.slice(0, 200)}"` : ""}`, [
      "Nothing was stored. Check the email address and the password",
      `An account that signs in through its school has no password here. ${FROM_BROWSER}`,
    ]);
  }
}

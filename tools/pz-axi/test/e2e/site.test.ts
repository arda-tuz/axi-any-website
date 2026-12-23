import assert from "node:assert/strict";
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { after, before, test } from "node:test";
import type { FakeResponse } from "axi-site-kit/testing";
import { site } from "../../src/site.ts";
import { fixtureOf, NOT_VALID_ANSWER, openWorld, rpcError, SESSION, type TestWorld } from "./harness.ts";

/**
 * Tests of the site as a whole: the session (cookie + csrf token), the error envelope, the home
 * view, the surface reader. Each feature group has its own test file next to its code
 * (`src/features/<group>/<group>.test.ts`).
 */
let world: TestWorld;
const PROFILE = "post-logic-api-user_profile.get_profile-61f646";

before(async () => {
  world = await openWorld();
  await world.signIn();
});

after(async () => {
  // Every request the CLI sent was one the page was seen sending, and the fake stayed inside the fixtures' shapes.
  assert.deepEqual(world.fake.unmatched.map((r) => `${r.method} ${r.path}`), []);
  assert.deepEqual(world.fake.problems, []);
  await world.close();
});

test("home shows who is signed in", async () => {
  const result = await world.run([]);
  assert.equal(result.code, 0, result.stdout);
  assert.match(result.stdout, /user: Sample Student/);
  assert.equal((await world.run(["--json"])).json().user, "Sample Student");
});

test("the csrf token is read once from a signed-in page and reused until the site rejects it", async () => {
  const before = world.fake.sent("page-account").length;
  assert.ok(before >= 1, "signing in read the csrf token from /account_settings");
  assert.equal((await world.run(["auth", "status", "--fresh"])).code, 0);
  assert.equal(world.fake.sent("page-account").length, before, "a stored token is used as it is");
  // The site rejects the token once ("Request not valid"): the tool reads a fresh one and sends the call again.
  world.fake.override(PROFILE, { status: 200, body: NOT_VALID_ANSWER }, 1);
  const status = await world.run(["auth", "status", "--fresh"]);
  assert.equal(status.code, 0, status.stdout);
  assert.match(status.stdout, /Sample Student/);
  assert.equal(world.fake.sent("page-account").length, before + 1);
});

test("an error sentence in a 200 answer becomes an error code", async () => {
  world.fake.override(PROFILE, rpcError("Not enrolled"), 1);
  const forbidden = await world.run(["auth", "status", "--fresh"]);
  assert.equal(forbidden.code, 1, forbidden.stdout);
  assert.match(forbidden.stdout, /code: FORBIDDEN/);
  assert.match(forbidden.stdout, /Not enrolled/);
  world.fake.override(PROFILE, rpcError("Something odd happened"), 1);
  const refused = await world.run(["auth", "status", "--fresh"]);
  assert.equal(refused.code, 1, refused.stdout);
  assert.ok(refused.stdout.includes(`code: ${site.errorCode}`), refused.stdout);
});

test("home names the saved class, and asks for one when none is saved", async () => {
  const none = await world.run([]);
  assert.match(none.stdout, /class: "?none saved/);
  assert.match(none.stdout, /config set class <class>/);
  const set = await world.run(["config", "set", "class", "ktestclass00001"]);
  assert.equal(set.code, 0, set.stdout);
  const saved = await world.run([]);
  assert.match(saved.stdout, /class: "?ktestclass00001: TEST 101 Sample Class, Fall 2026/);
});

test("user ids become names and roles in one request (network.get_users)", async () => {
  const users = await world.run(["api", "users-get", "-p", "nid=ktestclass00001", "-p", 'ids=["ktest0000000001"]', "--json"]);
  assert.equal(users.code, 0, users.stdout);
  assert.match(users.stdout, /Sample Student/);
  assert.match(users.stdout, /student/);
});

test("the site's client code still names every endpoint the tool uses", async () => {
  const surface = (await world.run(["discover", "--json"])).json();
  assert.equal(surface.breaking, "none");
  // Without a saved class any class of the account serves: a missing setting is no change of the site.
  const saved = (await world.run(["config", "--json"])).json().settings.class;
  assert.equal((await world.run(["config", "unset", "class"])).code, 0);
  const without = (await world.run(["discover", "--json"])).json();
  if (/^[a-z0-9]+$/i.test(String(saved))) await world.run(["config", "set", "class", String(saved)]);
  assert.equal(without.breaking, "none");
});

test("a renamed field in an answer of the site stops the command with the CHANGED code", async () => {
  // The planted shape change of docs/scope.md. `fake.drift` changes an answer just before it is
  // sent, whoever built it (the fixture's body or a handler), for the next request only.
  world.fake.drift(PROFILE, (body: { result: Record<string, unknown> }) => {
    const { name, ...rest } = body.result;
    return { ...body, result: { ...rest, full_name: name } };
  }, 1);
  const changed = await world.run(["auth", "status", "--fresh"]);
  assert.equal(changed.code, 1, changed.stdout);
  assert.ok(changed.stdout.includes(`code: ${site.changedCode}`), changed.stdout);
  assert.match(changed.stdout, /name/);
  // The site is itself again, and the report of the change is on record until someone clears it.
  assert.equal((await world.run(["auth", "status", "--fresh"])).code, 0);
  assert.match((await world.run(["doctor", "--clear"])).stdout, /drift_reports: 1 deleted/);
});

test("a signed-out session is reported with the way back in", async () => {
  // The site forgot the session: every call is "Request not valid", and the token page redirects to the start page.
  world.fake.override(PROFILE, { status: 200, body: NOT_VALID_ANSWER }, 2);
  world.fake.override("page-account", { status: 302, headers: { location: "/" }, body: "" }, 1);
  const expired = await world.run(["auth", "status", "--fresh"]);
  assert.equal(expired.code, 0, expired.stdout);
  assert.match(expired.stdout, /session: expired/);
  assert.match(expired.stdout, /auth import --browser any/);
  world.fake.restore();
  await world.run(["auth", "logout"]);
  const home = await world.run([]);
  assert.equal(home.code, 0);
  assert.match(home.stdout, /session: not signed in/);
  assert.match(home.stdout, /auth import/);
  await world.signIn();
});

/** Invented credentials of the fake's one account; ugly on purpose. */
const EMAIL = "sample.student+axi@example.edu";
const PASSWORD = "p&ss=w%C3%B6rd \"<1>\" $HOME 漢";

test("auth login signs in with email and password from the environment or stdin, stores only the session, and prints neither", async () => {
  const forms: Array<Record<string, unknown>> = [];
  let refusal = "";
  world.fake.allowAnonymous(["sign-in-page", "sign-in"]);
  world.fake.handle("sign-in", (request): FakeResponse => {
    const sent = request.body as Record<string, unknown>;
    forms.push(sent);
    if (sent.email === EMAIL && sent.password === PASSWORD && sent.csrf_token === SESSION.csrf) return { status: 200, headers: { "set-cookie": `piazza_session=${SESSION.sid}; path=/; secure; HttpOnly` }, body: "<!DOCTYPE html><html><body>signed in</body></html>" };
    if (!refusal) return { status: 302, headers: { location: "/" }, body: "" };
    return { status: 200, body: `<!DOCTYPE html><html><body><script>\n  var ERROR_MSG = "${refusal}";\n</script></body></html>` };
  });
  /** Nothing the tool printed or keeps on disk holds the password (nor its encoded forms). */
  const nowhere = (output: string): void => {
    const files = readdirSync(world.state, { recursive: true, withFileTypes: true }).filter((one) => one.isFile()).map((one) => readFileSync(join(one.parentPath, one.name), "utf8"));
    for (const text of [output, ...files]) for (const secret of [PASSWORD, encodeURIComponent(PASSWORD), JSON.stringify(PASSWORD).slice(1, -1)]) assert.ok(!text.includes(secret), "the password is written nowhere");
  };

  await world.run(["auth", "logout"]);
  const byEnv = await world.run(["auth", "login"], { env: { PZ_AXI_EMAIL: EMAIL, PZ_AXI_PASSWORD: PASSWORD } });
  assert.equal(byEnv.code, 0, byEnv.stdout);
  assert.match(byEnv.stdout, /session: signed in\nuser: Sample Student/);
  assert.deepEqual(forms.at(-1), { from: "/signup", email: EMAIL, password: PASSWORD, remember: "on", csrf_token: SESSION.csrf });
  nowhere(byEnv.stdout + byEnv.stderr);
  assert.match((await world.run(["auth", "status"])).stdout, /session: valid[\s\S]*via: login/);

  await world.run(["auth", "logout"]);
  const byStdin = await world.run(["auth", "login"], { stdin: `${EMAIL}\n${PASSWORD}\n` });
  assert.equal(byStdin.code, 0, byStdin.stdout);
  nowhere(byStdin.stdout + byStdin.stderr);
  // One from the environment, the other from stdin.
  await world.run(["auth", "logout"]);
  assert.equal((await world.run(["auth", "login"], { env: { PZ_AXI_EMAIL: EMAIL }, stdin: `${PASSWORD}\n` })).code, 0);

  // Refused: the site's words, nothing stored, and the way for an account of a school.
  await world.run(["auth", "logout"]);
  for (const words of ["", 'Incorrect \\"email\\" or password.']) {
    refusal = words;
    const wrong = await world.run(["auth", "login"], { stdin: `${EMAIL}\nwrong one\n` });
    assert.equal(wrong.code, 1, wrong.stdout);
    assert.match(wrong.stdout, /code: AUTH_REQUIRED/);
    if (words) assert.match(wrong.stdout, /Incorrect .*email.* or password\./);
    assert.match(wrong.stdout, /signs in through its school/);
    assert.doesNotMatch(wrong.stdout, /wrong one/);
    assert.match((await world.run(["auth", "status"])).stdout, /session: not signed in/);
  }
  const short = await world.run(["auth", "login"], { stdin: `${EMAIL}\n` });
  assert.notEqual(short.code, 0, short.stdout);

  // A form that asks for more is not answered: the password stays here.
  const asked = forms.length;
  const page = String(fixtureOf("sign-in-page").response.body).replace("</form>", '<input type="hidden" name="human_check" value=""/></form>');
  world.fake.override("sign-in-page", { status: 200, body: page }, 1);
  const more = await world.run(["auth", "login"], { stdin: `${EMAIL}\n${PASSWORD}\n` });
  assert.equal(more.code, 1, more.stdout);
  assert.match(more.stdout, /asks for more than an email address and a password \(human_check\)/);
  assert.equal(forms.length, asked);
  // No argument takes a password.
  assert.equal((await world.run(["auth", "login", "--password", "x"])).code, 2);
  const help = (await world.run(["auth", "--help"])).stdout;
  for (const way of [/auth import --browser any/, /auth import --file/, /on stdin/, /PZ_AXI_EMAIL and PZ_AXI_PASSWORD/]) assert.match(help, way);
  await world.signIn();
});

test("an unknown command or subcommand is named in the error", async () => {
  assert.match((await world.run(["fead"])).stdout, /unknown command: fead/);
  assert.match((await world.run(["feed", "lost"])).stdout, /has no such subcommand: lost/);
});

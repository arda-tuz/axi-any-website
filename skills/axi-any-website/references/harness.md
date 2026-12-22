# Knowing your harness

Do this once, at the start, and write the result into the project's `docs/harness.md` (a dozen lines: what
you chose, what you probed, what does not work). It takes a few minutes and saves the build from the wrong
tool.

## 1. The browser tool

**Find all of them.** Your tool list may show only part of what exists. Look for tools that are loaded on
demand (a tool-search or "deferred tools" mechanism), for skills that describe a browser, and for MCP servers
that offer one. Read each one's description completely: they say what the tool cannot do.

**Choose.**

| Where you run | Use |
|---|---|
| Claude desktop app | the built-in browser (tools named `mcp__Claude_Browser__*`) |
| Claude Code in a terminal | the Claude in Chrome extension (tools named `mcp__claude-in-chrome__*`) |
| Any other harness | its most capable browser tool, by the order below |

Order of what matters, for a harness not in the table:
1. It evaluates JavaScript in the page. Without this the capture cannot run: look for another tool.
2. It uses the user's own signed-in session (their real browser or a profile that keeps sign-ins).
3. It is fast per step: several actions in one call, page text or an accessibility tree instead of
   screenshots, waits that end on a condition.
4. It has the most tools: network log, console, downloads, uploads, viewport size, several tabs.
A harness that runs on top of another harness may offer its own browser tool: prefer the outer one.

**Probe before you rely on it** (one call each, on any page):
- evaluate `1+1`, then something that returns an object: are results returned as JSON? how large may they be?
- read the network log: does it show methods, request bodies, response bodies?
- does a batch call exist, and does it stop at the first error?
- which sites may it open without asking the user, and how do you ask?
- set a desktop viewport (about 1280 by 800) and check that the page uses its desktop layout.
Note what the tool cannot do (dialogs, file choosers, cross-origin frames) so you do not find out mid-walk.

## 2. Running work in parallel

Find out what this harness gives you to run several agents at once: a sub-agent tool, agent teams, scripted
workflows, background sessions, worktrees. For the one you choose, learn: how many may run at once; whether a
sub-agent can read and write the project folder, run shell commands and reach the network; whether it can use
the browser (assume not, and plan so that it does not need to); whether it starts with your context or with
only the brief (the builders and the reviewer must start with only the brief); how its result comes back.

Inside a harness that runs on top of another one (an orchestrator around a coding agent), use the outer
harness's way of starting agents, not the inner one's: the outer one is what the user sees and controls.

Respect any limit the user gave on the number of agents. If nothing can run in parallel, work through the same
packets yourself, one group at a time, with the same brief.

## 3. Asking the user

Find the harness's way to put several questions at once, and whether the user is there. Ask in one batch, at
the end of the walk. Never stop the build on a question: write it under "Waiting for the user" in
`PROGRESS.md`, take the default the skill gives, and go on.

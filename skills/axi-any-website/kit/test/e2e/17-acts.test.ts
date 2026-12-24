import assert from "node:assert/strict";
import { writeFileSync } from "node:fs";
import { createServer, type Server } from "node:http";
import type { AddressInfo } from "node:net";
import { join } from "node:path";
import { after, before, test } from "node:test";
import { type BatchCall, type Browser, CHROME, openBrowser } from "./browser.ts";
import { BOOKS, copyOf, dropCopy, edit, openWorld, runIn, SITE, theProject, type Project, type TestWorld } from "./support.ts";

/**
 * The acts of a recipe, each printed by a command and then done in a real Chrome on a page that asks for exactly this act: a button
 * that listens to the mouse and not to a click, an editor that takes a paste only, a list that loads while it is scrolled. Every
 * case runs twice, from the `batch` and from the `--script`, and the page is asked what arrived.
 */
let copy: Project;
let world: TestWorld;
let browser: Browser;
let server: Server;

const ACTS = String.raw`import { defineHandOver, type Act } from "axi-site-kit";
import { api } from "./api.ts";

const at = (path: string): Act => ({ open: api.site.origin + path });
const HTML = "<h2>It's a \"title\"</h2><p>One <b>bold</b> word</p>";
const CASES: Record<string, Act[]> = {
  "mouse": [at("/desk"), { press: "Clap", mouse: 3, why: "Claps" }, { shows: "3 claps" }],
  "click": [at("/desk"), { press: "Clap", why: "Clicks, which this button ignores" }],
  "follow": [at("/desk"), { press: "Follow", unless: "Following", why: "Follows" }],
  "follow-again": [at("/desk?following"), { press: "Follow", unless: "Following", why: "Follows" }],
  "tick": [at("/desk"), { tick: "Reading list", on: true, within: "form" }, { tick: /^Private/, on: false }],
  "tick-again": [at("/desk"), { tick: "Reading list", on: false, within: "form" }, { tick: /^Private/, on: true }],
  "paste": [at("/desk"), { paste: HTML, into: "#story" }],
  "paste-refused": [at("/desk"), { paste: HTML, into: "#deaf" }],
  "paste-model": [at("/model"), { paste: HTML, into: "#model" }],
  "paste-empty": [at("/model?hint"), { paste: HTML, into: "#model" }],
  "paste-hint": [at("/model?hint&letters"), { paste: HTML, into: "#model" }],
  "paste-other": [at("/model?eats"), { paste: HTML, into: "#model" }],
  "lexical": [at("/desk"), { fill: "Reply", text: "It's new\n\nsecond line", within: "#thread" }],
  "wrapped": [at("/model"), { press: "Edit", why: "Opens the box" }, { shows: "Editing" }],
  "only": [at("/model"), { press: "Follow", unless: "Following", only: "button", why: "Follows" }],
  "only-off": [at("/model"), { press: "Follow", unless: "Following", why: "Follows" }],
  "slate": [at("/desk"), { fill: "Message", text: "It's new", within: "#chat" }],
  "type": [at("/desk"), { type: "Ist", into: "City" }, { press: "Istanbul", within: "[role=listbox]", why: "Takes the city" }, { shows: "Chosen: Istanbul" }],
  "still": [at("/desk"), { press: "Lists", why: "Opens the panel" }, { there: "New list", within: "#panel", still: 700 }, { press: "Add a note", within: "#panel", has: "New list", why: "Opens the box in it" }, { fill: "Note", text: "deneme", within: "#panel" }],
  "still-not": [at("/desk"), { press: "Lists", why: "Opens the panel" }, { press: "Add a note", within: "#panel", has: "New list", why: "Opens the box in it" }],
  "near-child": [at("/thread"), { press: "Options", within: "[role=dialog]", has: "Responses", near: "deneme cevap", why: "Opens the menu of the answer" }, { shows: "Menu of 2" }],
  "near-parent": [at("/thread"), { press: "Options", within: "[role=dialog]", near: "What a story", why: "Opens the menu" }, { shows: "Menu of 1" }],
  "near-sibling": [at("/thread"), { press: "Options", within: "[role=dialog]", near: "third row", why: "Opens the menu" }, { shows: "Menu of 3" }],
  "near-first": [at("/thread"), { press: "Options", within: "[role=dialog]", has: "deneme cevap", why: "Opens the first menu" }],
  "near-two": [at("/thread"), { press: "Options", within: "[role=dialog]", near: "same words", why: "Opens the menu" }],
  "near-two-nested": [at("/thread"), { press: "Options", within: "[role=dialog]", near: "twice", why: "Opens the menu" }],
  "near-fill": [at("/thread"), { there: "Options", within: "[role=dialog]", near: "third row", still: 700 }, { fill: "Answer", text: "It's for the third", within: "[role=dialog]", near: "third row" }, { press: "Options", within: "[role=dialog]", near: "third row", key: "Return", why: "Opens the menu" }],
  "key": [at("/desk"), { press: "Send", key: "Return", why: "Sends" }],
  "address": [at("/desk"), { press: "Create", why: "Makes it" }, { address: "/made/" }],
  "address-loads": [at("/desk"), { press: "Import", why: "Makes it" }, { address: "/edit", loads: true }],
  "address-never": [at("/desk"), { address: "/nowhere/" }],
  "around": [at("/people"), { rows: "a[href*='/@']", limit: 5, id: /\/(@[^/]+)$/, around: true }],
  "around-one": [at("/people?one"), { rows: "a[href*='/@']", limit: 5, id: /\/(@[^/]+)$/, around: true }],
  "around-headed": [at("/people?headed"), { rows: "a[href*='/@']", limit: 5, id: /\/(@[^/]+)$/, around: "div>h2" }],
  "rows": [at("/wall"), { rows: "li", limit: 25, id: /\/w-(\d+)$/ }],
  "rows-ten": [at("/wall"), { rows: "li", limit: 10, id: /\/w-(\d+)$/ }],
  "rows-wheel": [at("/wall?wheel"), { rows: "li", limit: 25, id: /\/w-(\d+)$/ }],
  "rows-window": [at("/wall?window"), { rows: "li", limit: 25, id: /\/w-(\d+)$/ }],
  "rows-end": [at("/wall?few"), { rows: "li", limit: 25, id: /\/w-(\d+)$/ }],
  "rows-long": [at("/wall?few"), { rows: "li", limit: 80, id: /\/w-(\d+)$/ }],
  "rows-drawn": [at("/wall?wheel"), { rows: "li", limit: 8, id: /\/w-(\d+)$/, drawn: 5 }],
  "rows-all": [at("/posts"), { rows: "article", limit: 3, id: /\/p-(\d+)$/, icons: true, marks: { Private: "svg[viewBox='0 0 8 11']" }, settle: 1200, rest: /^See all/ }],
  "rows-nested": [at("/answers"), { rows: "a", around: true, nested: true, limit: 9, id: /\/a-(\d+)$/, more: /^\d+ repl(y|ies)$/ }],
  "rows-lost": [at("/lost"), { rows: "article", limit: 3, id: /\/p-(\d+)$/ }],
  "text": [at("/late"), { text: 200 }],
  "text-from": [at("/sides"), { text: 200, from: ":has(main):has(aside)" }],
  "text-from-none": [at("/late"), { text: 200, from: ":has(main):has(aside)" }],
  "text-lost": [at("/lost"), { text: 200 }],
};

export const act = defineHandOver({
  spec: { path: "books act", summary: "Do one act of a recipe", positionals: [{ name: "case", desc: "Which", required: true }], examples: ["bookshop-axi books act mouse"] },
  plan: async (parsed) => ({ because: "not done: the page alone can", page: api.site.origin, steps: ["Do it"], recipe: CASES[parsed.positionals[0] as string] as Act[] }),
});
`;

const page = (body: string, script: string): string => `<!doctype html><meta charset="utf-8"><body>${body}<script>const $ = (id) => document.getElementById(id), later = (ms, does) => setTimeout(does, ms), asked = new URLSearchParams(location.search);${script}</script>`;

const DESK = page(
  `<button id="clap">Clap</button> <span id="claps">0 claps</span> <button id="follow"></button>
<form><label><input type="checkbox" id="reading"> Reading  list</label></form><label><input type="checkbox" id="private" checked> Private (only you)</label>
<div id="story" contenteditable="true">old text</div><div id="deaf" contenteditable="true">old text</div>
<div id="thread"><div id="lexical" contenteditable="true" role="textbox" aria-label="Reply" data-lexical-editor="true"><p>old words</p></div></div>
<div id="chat"><div id="slate" contenteditable="true" role="textbox" aria-label="Message" data-slate-editor="true">old words</div></div>
<input id="city" aria-label="City"><ul role="listbox" id="cities"></ul><p id="chosen"></p>
<button id="lists">Lists</button><div id="panel"></div>
<button id="send">Send</button><button id="create">Create</button><button id="import">Import</button>`,
  `
// Claps are counted by how the mouse goes down and up; a click is not heard.
window.seen = { claps: 0, follows: 0, ticks: 0, keys: "", sent: 0 };
let down = false;
$("clap").onmousedown = () => { down = true; };
$("clap").onmouseup = () => { if (down) $("claps").textContent = ++seen.claps + " claps"; down = false; };
const follow = (on) => { $("follow").textContent = on ? "Following" : "Follow"; };
follow(asked.has("following"));
$("follow").onclick = () => { seen.follows++; later(200, () => follow($("follow").textContent === "Follow")); };
$("reading").onchange = $("private").onchange = () => { seen.ticks++; };
// This editor keeps its own text: it takes a paste and nothing else, in place of what is selected.
$("story").onbeforeinput = (e) => e.preventDefault();
$("story").onpaste = (e) => { e.preventDefault(); seen.whole = getSelection().toString() === $("story").innerText; seen.html = e.clipboardData.getData("text/html"); seen.plain = e.clipboardData.getData("text/plain"); $("story").innerHTML = seen.html; };
// Like Slate: the text is a model, changed by beforeinput alone; it hears of a new selection a moment late; what else changes the page is drawn over.
const slate = $("slate"); let model = "old words", all = false;
const draw = () => { slate.textContent = model; };
document.addEventListener("selectionchange", () => later(150, () => { all = getSelection().toString() === model; }));
slate.addEventListener("beforeinput", (e) => { e.preventDefault(); if (e.inputType === "insertText") model = all ? e.data : model + e.data; all = false; later(20, draw); });
slate.addEventListener("input", draw);
// Like Lexical: the same, but the text comes as a paste, one paragraph for each line; what insertText brings loses its line breaks.
const lexical = $("lexical"); let lines = ["old words"], whole = false;
const paint = () => { lexical.innerHTML = lines.map((line) => "<p>" + (line || "<br>") + "</p>").join(""); };
document.addEventListener("selectionchange", () => later(150, () => { whole = lexical.contains(getSelection().anchorNode) && getSelection().toString().trim() === lines.join("\\n\\n").trim(); }));
const take = (added) => { lines = whole ? added : [lines[0] + added[0], ...added.slice(1)]; whole = false; later(20, paint); };
lexical.addEventListener("beforeinput", (e) => { e.preventDefault(); if (e.inputType === "insertText") take([e.data.replace(/\\n/g, "")]); });
lexical.addEventListener("paste", (e) => { e.preventDefault(); take(e.clipboardData.getData("text/plain").split("\\n")); });
// Suggestions come for keys that were really pressed.
$("city").onkeydown = (e) => { if (e.isTrusted) seen.keys += e.key; };
$("city").oninput = () => later(150, () => { $("cities").innerHTML = seen.keys === "Ist" ? "<li role=option>Istanbul</li><li role=option>Istria</li>" : ""; for (const li of $("cities").children) li.onclick = () => { $("chosen").textContent = "Chosen: " + li.textContent; }; });
// The panel draws its list, throws it away 400 ms later and draws it again: a box opened in between is gone.
$("lists").onclick = () => { const panel = () => { const drawn = Date.now(); $("panel").innerHTML = "<button>New list</button><button>Add a note</button>"; $("panel").lastChild.onclick = () => { seen.stood = Date.now() - drawn; $("panel").insertAdjacentHTML("beforeend", "<textarea aria-label=Note></textarea>"); }; }; panel(); later(400, panel); };
$("send").onclick = (e) => { if (e.isTrusted) seen.sent++; };
$("create").onclick = () => later(400, () => history.pushState(0, "", "/made/42"));
$("import").onclick = () => later(300, () => { location.href = "/imported/7/edit"; });
`,
);
/**
 * An editor with a model of its own that looks at the selection only when a key goes up, and puts a label of its own beside the text (`eats`: it loses a word).
 * Beside it a link and a button that have one name, and a menu whose wrapper has the text of its line.
 */
const MODEL = page(
  `<nav><a href="#">Following</a></nav><button id="follow">Follow</button><div role="group" id="group"><div role="menuitem" tabindex="0" id="edit">Edit</div></div><p id="says"></p>
<div id="model" contenteditable="true"><p>old text</p></div>`,
  `
window.seen = { follows: 0 };
$("follow").onclick = () => { seen.follows++; $("follow").textContent = "Following"; };
$("edit").onclick = () => { $("says").textContent = "Editing"; };
const model = $("model"); let all = false;
if (asked.has("hint")) model.innerHTML = "<p><span" + (asked.has("letters") ? "" : " style='user-select:none'") + ">Your story</span><br></p>";
model.onbeforeinput = (e) => e.preventDefault();
model.onkeyup = () => { all = getSelection().toString().trim() === model.innerText.trim(); };
model.onpaste = (e) => { e.preventDefault(); if (asked.has("hint")) { all = !getSelection().isCollapsed && getSelection().anchorNode.nodeType !== 3; if (!all) return; } const html = e.clipboardData.getData("text/html"); later(80, () => { model.innerHTML = (asked.has("eats") ? html.replace("bold", "") : html) + (all ? "" : model.innerHTML) + "<span contenteditable=false>Auto</span>"; }); };
`,
);
/** Stories: a lock without a name, a number beside an icon, a mark that comes late, and a button that hides the others. */
const POSTS = page(
  `<main id="list"></main><button>See all (40)</button><button style="display:none">See all (9)</button>`,
  `
const story = (n, lock) => "<article><a href='/p-" + n + "'><h2>Story " + n + "</h2></a>" + (lock ? "<svg viewBox='0 0 8 11' width=8 height=11></svg>" : "") + "<div><svg width=9 height=9><desc>clap icon</desc></svg><p>1" + n + "</p></div></article>";
later(100, () => { $("list").innerHTML = story(1, true) + story(2) + story(3); });
// The mark comes only after two more things are loaded, one after the other, and a while after the rows.
later(1000, async () => { await fetch("/more?1"); await new Promise((r) => later(900, r)); await fetch("/more?2"); await new Promise((r) => later(900, r)); $("list").children[1].insertAdjacentHTML("afterbegin", "<p>Gift story</p>"); });
`,
);
/** Answers below answers: only where they stand says what belongs to what, and some come after a press. */
const ANSWERS = page(
  `<main id="list"></main>`,
  `
const answer = (n, left, more = "") => "<div style='margin-left:" + left + "px'><a href='/a-" + n + "'>Day " + n + "</a><p>Words " + n + "</p>" + more + "</div>";
$("list").innerHTML = answer(1, 0, "<button id=more>2 replies</button>") + answer(4, 0);
$("more").onclick = (e) => { e.target.textContent = "Hide replies"; later(300, () => e.target.parentElement.insertAdjacentHTML("afterend", answer(2, 39) + answer(3, 78))); };
`,
);
const SIDES = page(`<nav>Menu</nav><div><main>The middle of the page. </main><aside>Beside it: Following. ${"More words. ".repeat(9)}</aside></div>`, "");
const LOST = page(`<h1>Page not found</h1>${[1, 2, 3].map((n) => `<article><a href="/p-${n}">Read this instead ${n}</a></article>`).join("")}`, "");
/** Rows without a class that says so: a picture, a name and a text around links of one person, below a title and beside tabs. */
const person = (name: string): string => `<div><div><a href="/@${name}?from=list"><img alt="" width="9" height="9"></a></div><div><div><a href="/@${name}">${name}</a></div><p>writes about ${name}</p></div><a href="/about">more</a></div>`;
const PEOPLE = page(`<div><div><a href="/@me" style="display:none">me</a></div><div><h1>People to follow</h1><div role="tab">Suggested</div></div><div><div id="rows"></div><div><div role="textbox">What are your thoughts?</div><button>Respond</button></div></div></div>`, `later(300, () => { $("rows").innerHTML = asked.has("headed") ? "<div><h2>1 person</h2></div>" + ${JSON.stringify(`<div>${person("ada")}</div>`)} + "<div><h2>Topics</h2></div><p>None yet</p>" : asked.has("one") ? ${JSON.stringify(person("ada"))} : ${JSON.stringify(`<div>${person("ada")}${person("bob")}${person("cem")}</div>`)}; });`);
/** Answers in a window, one inside the row of the other, each with a button of the same name that stands equally deep in its row. */
const THREAD = page(
  `<main>deneme cevap <button>Options</button></main><div role="dialog"><h2>Responses</h2><div id="list"></div><p id="menu"></p></div>`,
  `
window.seen = { pressed: [] }; let n = 0;
const row = (text, inner = "") => "<div class=row><div><button>Options</button></div><p>" + text + "</p><input aria-label=Answer>" + inner + "</div>";
$("list").innerHTML = row("What a story", row("deneme  cevap")) + row("The third row") + row("The same words") + row("Again the same words") + row("Said twice", row("Yes, twice"));
document.querySelectorAll("[role=dialog] button").forEach((button, i) => { const id = [1, 2, 3, 4, 5, 6, 7][i]; button.onclick = () => { seen.pressed.push(id); $("menu").textContent = "Menu of " + id; }; });
`,
);
/** Ten rows at a time, the next ten when the end comes into sight; `wheel`: only for a real scroll; `window`: the upper rows are taken away again. */
const WALL = page(
  `<ul id="list"></ul>`,
  `
const list = $("list"), end = asked.has("few") ? 13 : 60; let n = 0, busy = false;
const add = () => { busy = false; for (let i = 0; i < 10 && n < end; i++) list.insertAdjacentHTML("beforeend", "<li style='height:90px'><a href='/w-" + ++n + "'>Row " + n + "</a></li>"); if (asked.has("window")) while (list.children.length > 12) list.firstChild.remove(); };
const look = () => { if (!busy && list.lastChild && list.lastChild.getBoundingClientRect().top < innerHeight + 50) { busy = true; later(150, add); } };
later(200, add);
if (asked.has("wheel")) addEventListener("wheel", () => { if (!busy) { busy = true; later(150, add); } }); else later(300, () => setInterval(look, 50));
`,
);
const LATE = page(`<nav>Menu</nav><main id="main">Loading</main>`, `later(1000, () => { $("main").textContent = "The story begins here. ".repeat(20); });`);

before(async () => {
  copy = copyOf(theProject());
  writeFileSync(join(copy.root, BOOKS, "acts.ts"), ACTS);
  edit(join(copy.root, BOOKS, "commands.ts"), (text) => text.replace('import { api } from "./api.ts";', 'import { act } from "./acts.ts";\nimport { api } from "./api.ts";').replace("rename, sample },", "rename, sample, act },"));
  const built = await runIn(copy, "npm", ["run", "build"]);
  assert.equal(built.code, 0, built.stdout + built.stderr);
  world = await openWorld(copy.root);
  await world.signIn();
  server = createServer((request, response) => {
    const path = request.url ?? "/";
    const body = path.startsWith("/people") ? PEOPLE : path.startsWith("/wall") ? WALL : path.startsWith("/late") ? LATE : path.startsWith("/thread") ? THREAD : path.startsWith("/imported") ? page("<p>The editor</p>", "") : ({ model: MODEL, posts: POSTS, answers: ANSWERS, sides: SIDES, lost: LOST } as Record<string, string>)[/^\/(\w+)/.exec(path)?.[1] ?? ""] ?? DESK;
    setTimeout(() => response.writeHead(path === "/lost" ? 404 : 200, { "content-type": "text/html" }).end(body), path.startsWith("/imported") ? 700 : 0);
  });
  await new Promise<void>((done) => server.listen(0, "127.0.0.1", done));
  if (CHROME) browser = await openBrowser(SITE.origin, `http://127.0.0.1:${(server.address() as AddressInfo).port}`);
});

after(async () => {
  await browser?.close();
  server?.close();
  await world?.close();
  dropCopy(copy);
});

const printed = async (name: string): Promise<{ batch: BatchCall[]; help: string[] }> => (await world.run(["books", "act", name, "--json"])).json() as { batch: BatchCall[]; help: string[] };
const names = (batch: BatchCall[]): string[] => batch.map(({ name, input }) => (name === "computer" ? `computer ${input.action}` : name));
/** Do one case both ways; `look` is asked of the page after each. */
async function both(name: string, look = "0"): Promise<Array<{ way: string; last: string | undefined; stopped: string | undefined; seen: any }>> {
  const out = [];
  const { batch } = await printed(name);
  for (const way of ["batch", "script"]) {
    const file = way === "script" ? /< (.+)$/.exec(((await world.run(["books", "act", name, "--script", "--json"])).json() as { script: string }).script)?.[1] : undefined;
    const { said, stopped } = file ? await browser.script(file) : await browser.batch(batch);
    out.push({ way, last: said.at(-1), stopped, seen: await browser.look(look) });
  }
  return out;
}
const inChrome = { skip: CHROME ? false : "no Chrome on this machine", timeout: 120_000 };

test("press: `mouse` reaches a button that ignores a click; `unless` presses once, and not at all when it is so already", inChrome, async () => {
  for (const { way, last, seen } of await both("mouse", "seen.claps")) assert.deepEqual([last, seen], ["done", 3], way);
  for (const { way, last, seen } of await both("click", "seen.claps")) assert.deepEqual([last, seen], ["pressed, nothing looked at after it", 0], way);
  for (const { way, last, seen } of await both("follow", "[seen.follows, document.getElementById('follow').textContent]")) assert.deepEqual([last, seen], ["done", [1, "Following"]], way);
  for (const { way, last, seen } of await both("follow-again", "[seen.follows, document.getElementById('follow').textContent]")) assert.deepEqual([last, seen], ["already so: Following", [0, "Following"]], way);
  assert.match((await printed("follow")).help[0] ?? "", /last answer `done` means that the page shows the result/);
});

test("press with a key: a call of its own, for a page that listens to a person only", inChrome, async () => {
  assert.deepEqual(names((await printed("key")).batch), ["navigate", "javascript_tool", "computer key"]);
  for (const { way, last, seen } of await both("key", "seen.sent")) assert.deepEqual([last, seen], ["ready", 1], way);
});

test("tick: a checkbox is checked or not as asked, and one that is so already is left alone", inChrome, async () => {
  const boxes = "[seen.ticks, document.getElementById('reading').checked, document.getElementById('private').checked]";
  for (const { way, last, seen } of await both("tick", boxes)) assert.deepEqual([last, seen], ["done", [2, true, false]], way);
  for (const { way, last, seen } of await both("tick-again", boxes)) assert.deepEqual([last, seen], ["done", [0, false, true]], way);
});

test("paste: the editor gets the HTML and its plain text in place of all it held; one that takes no paste stops the call", inChrome, async () => {
  const html = `<h2>It's a "title"</h2><p>One <b>bold</b> word</p>`;
  for (const { way, last, seen } of await both("paste", "[seen.whole, seen.html, seen.plain.split(/\\n+/)]")) assert.deepEqual([last, seen], ["done", [true, html, [`It's a "title"`, "One bold word"]]], way);
  for (const { way, stopped } of await both("paste-refused")) assert.match(stopped ?? "", /the editor takes no paste/, way);
});

test("paste: an editor that reads the selection from a key alone loses all of its old text; one that ends up with other words stops the call", inChrome, async () => {
  for (const { way, last, stopped, seen } of await both("paste-model", "document.getElementById('model').innerText.split(/\\n+/).join('|')")) assert.deepEqual([last, stopped, seen], ["done", undefined, `It's a "title"|One bold word|Auto`], way);
  // An empty one shows a hint, one that cannot be selected or one that can, and takes a paste only where the selection holds more than its letters.
  for (const name of ["paste-empty", "paste-hint"] as const) for (const { way, last, stopped } of await both(name)) assert.deepEqual([last, stopped], ["done", undefined], way);
  for (const { way, stopped } of await both("paste-other")) assert.match(stopped ?? "", /the editor holds another text/, way);
});

test("press: a wrapper with the text of its only control is not the control; `only` leaves out what has the same name but is something else", inChrome, async () => {
  for (const { way, last, stopped } of await both("wrapped")) assert.deepEqual([last, stopped], ["done", undefined], way);
  for (const { way, last, seen } of await both("only", "seen.follows")) assert.deepEqual([last, seen], ["done", 1], way);
  // What happens without it: the link of the sidebar says that it is done.
  for (const { way, last, seen } of await both("only-off", "seen.follows")) assert.deepEqual([last, seen], ["already so: Following", 0], way);
});

test("fill: an editor like Lexical takes the text as a paste, after a moment, with its line breaks", inChrome, async () => {
  for (const { way, last, stopped, seen } of await both("lexical", "[lines, document.getElementById('lexical').children.length]")) assert.deepEqual([last, stopped, seen], ["done", undefined, [["It's new", "", "second line"], 3]], way);
});

test("fill: an editor like Slate, which takes `beforeinput` only, holds the new text in place of the old", inChrome, async () => {
  for (const { way, last, stopped, seen } of await both("slate", "[model, document.getElementById('slate').textContent]")) assert.deepEqual([last, stopped, seen], ["done", undefined, ["It's new", "It's new"]], way);
});

test("there with `still`: the next step waits until a panel that is drawn twice stands still", inChrome, async () => {
  const box = "new Promise((done) => setTimeout(() => done(document.querySelector('#panel textarea')?.value), 600))";
  for (const { way, last, stopped, seen } of await both("still", `await ${box}`)) {
    assert.deepEqual([last, stopped, seen], ["done", undefined, "deneme"], way);
    assert.ok((await browser.look("seen.stood")) >= 700, `${way}: the last drawing had not stood for 700 ms`);
  }
  // Without it the box is opened in the first drawing, and is lost with it.
  for (const { way, last, seen } of await both("still-not", `await ${box}`)) assert.deepEqual([last, seen], ["pressed, nothing looked at after it", undefined], way);
});

test("near: of several controls with one name the one in the row with these words, also when a row stands inside another; two rows with them stop the step", inChrome, async () => {
  for (const [name, id] of [["near-child", 2], ["near-parent", 1], ["near-sibling", 3]] as const)
    for (const { way, last, stopped, seen } of await both(name, "seen.pressed")) assert.deepEqual([last, stopped, seen], ["done", undefined, [id]], `${name}, ${way}`);
  // What `has` alone does: the window holds the words, and the first button in it is pressed.
  for (const { way, seen } of await both("near-first", "seen.pressed")) assert.deepEqual(seen, [1], way);
  for (const [name, words] of [["near-two", "same words"], ["near-two-nested", "twice"]] as const)
    for (const { way, stopped, seen } of await both(name, "seen.pressed")) {
      assert.match(stopped ?? "", new RegExp(`2 rows with ${words}: which one is not sure \\| Responses`), `${name}, ${way}`);
      assert.deepEqual(seen, [], `${name}, ${way}: nothing is pressed`);
    }
  const filled = "[seen.pressed, [...document.querySelectorAll('[role=dialog] input')].map((box) => box.value).join('|')]";
  for (const { way, last, stopped, seen } of await both("near-fill", filled)) assert.deepEqual([last, stopped, seen], ["ready", undefined, [[3], "||It's for the third||||"]], way);
  // The words cost nothing where no step uses them.
  assert.doesNotMatch(JSON.stringify((await printed("near-first")).batch), /which one is not sure/);
});

test("type: real keys, as a call of their own, bring the suggestions", inChrome, async () => {
  const { batch } = await printed("type");
  assert.deepEqual(names(batch), ["navigate", "javascript_tool", "computer type", "javascript_tool"]);
  assert.deepEqual(batch[2]?.input, { action: "type", text: "Ist", action_summary: "Types into the box" });
  for (const { way, last, seen } of await both("type", "[seen.keys, document.getElementById('chosen').textContent]")) assert.deepEqual([last, seen], ["done", ["Ist", "Chosen: Istanbul"]], way);
});

test("address: the last answer is the address of what was made, also when the site loads that page anew", inChrome, async () => {
  const plain = await printed("address");
  assert.deepEqual(names(plain.batch), ["navigate", "javascript_tool", "javascript_tool"]);
  assert.match(plain.help[0] ?? "", /`made: <address>` is the proof/);
  for (const { way, last } of await both("address")) assert.match(last ?? "", /^made: http:\/\/127\.0\.0\.1:\d+\/made\/42$/, way);
  const loads = await printed("address-loads");
  assert.deepEqual(names(loads.batch), ["navigate", "javascript_tool", "computer wait", "javascript_tool"]);
  assert.deepEqual(loads.batch[2]?.input, { action: "wait", duration: 4 });
  for (const { way, last } of await both("address-loads")) assert.match(last ?? "", /^made: http:\/\/127\.0\.0\.1:\d+\/imported\/7\/edit$/, way);
  for (const { way, stopped } of await both("address-never")) assert.match(stopped ?? "", /still at http:\/\/127\.0\.0\.1:\d+\/desk\S* \| \S/, way);
});

test("rows with `around`: a row is all that belongs to one link, for several rows and for a single one", inChrome, async () => {
  const row = (name: string): string => `@${name} | ${name} | writes about ${name} | more`;
  for (const { way, last } of await both("around")) assert.equal(last, `${["ada", "bob", "cem"].map(row).join("\n")}\n-- 3 rows, no more came`, way);
  for (const { way, last } of await both("around-one")) assert.equal(last, `${row("ada")}\n-- 1 rows, no more came`, `${way}: neither the title and the tabs of the page nor the box for an answer`);
  for (const { way, last } of await both("around-headed")) assert.equal(last, `${row("ada")}\n-- 1 rows, no more came`, `${way}: nor the headings of a page with several lists`);
});

test("rows: more than ten are read with real scrolls in between, and none is lost or read twice", inChrome, async () => {
  const { batch } = await printed("rows");
  assert.deepEqual(names(batch), ["navigate", ...Array(3).fill(["javascript_tool", "computer scroll"]).flat(), "javascript_tool"]);
  assert.deepEqual(batch[2]?.input, { action: "scroll", coordinate: [300, 300], scroll_direction: "down", scroll_amount: 10 });
  assert.deepEqual([batch[3]?.input.text, batch[5]?.input.text, batch[7]?.input.text], ["await $r(1)", "await $r(1)", "await $r()"]);
  assert.ok(batch[1]?.input.text.length < 1100, `${batch[1]?.input.text.length} characters`);
  assert.deepEqual(names((await printed("rows-ten")).batch), ["navigate", "javascript_tool"]);
  // Claude in Chrome draws the page at all times and answers each scroll with a picture: one read, no scroll.
  const chrome = (await world.run(["books", "act", "rows", "--chrome", "--json"])).json() as { batch: BatchCall[] };
  assert.deepEqual(names(chrome.batch), ["navigate", "javascript_tool"]);
  assert.equal((await browser.batch(chrome.batch)).said.at(-1), `${Array.from({ length: 25 }, (_, i) => `${i + 1} | Row ${i + 1}`).join("\n")}\n-- 25 rows, there may be more`);

  const rows = (n: number, all = false): string => `${Array.from({ length: n }, (_, i) => `${i + 1} | Row ${i + 1}`).join("\n")}\n-- ${n} rows, ${all ? "no more came" : "there may be more"}`;
  for (const { way, last } of await both("rows")) assert.equal(last, rows(25), way);
  for (const { way, last } of await both("rows-ten")) assert.equal(last, rows(10), way);
  for (const { way, last } of await both("rows-end")) assert.equal(last, rows(13, true), `${way}: the end of the list`);
  for (const { way, last } of await both("rows-window")) assert.equal(last, rows(25), `${way}: a page that takes the upper rows away`);
  // A pane that is not on screen draws nothing: only the scroll calls of the batch bring the next rows.
  const [scrolled] = await both("rows-wheel");
  assert.equal(scrolled?.last, rows(25));
  // A list that ends early is not waited for with every scroll that was planned: two in vain are enough.
  const started = Date.now();
  const [long] = await both("rows-long");
  assert.equal(long?.last, rows(13, true));
  assert.ok(Date.now() - started < 20_000, `${Date.now() - started} ms`);
  // The same for a short list on a page that draws only five rows by itself.
  assert.ok(names((await printed("rows-drawn")).batch).includes("computer scroll"));
  assert.equal((await both("rows-drawn"))[0]?.last, rows(8));
});

test("rows: a mark that comes late, an icon without a name, a number said once, and what a button hides", inChrome, async () => {
  const wanted = ["1 | Story 1 | clap icon 11 | Private", "2 | Gift story | Story 2 | clap icon 12", "3 | Story 3 | clap icon 13", "-- 3 rows, there may be more; See all (40)"];
  for (const { way, last } of await both("rows-all")) assert.equal(last, wanted.join("\n"), way);
});

test("rows with `nested`: an answer to an answer stands below it, a step further in, also when it comes after a press", inChrome, async () => {
  const wanted = ["1 | Day 1 | Words 1 | Hide replies", "> 2 | Day 2 | Words 2", "> > 3 | Day 3 | Words 3", "4 | Day 4 | Words 4", "-- 4 rows, no more came"];
  for (const { way, last } of await both("rows-nested")) assert.equal(last, wanted.join("\n"), way);
});

test("rows and text: a page that is not there is an error, whatever else stands on it", inChrome, async () => {
  for (const name of ["rows-lost", "text-lost"]) for (const { way, stopped } of await both(name)) assert.match(stopped ?? "", /404: no such page \| http.*\/lost/, `${name}, ${way}`);
});

test("text: the content is waited for, not what stands there while the page loads", inChrome, async () => {
  const { batch, help } = await printed("text");
  assert.deepEqual(names(batch), ["navigate", "javascript_tool"]);
  assert.match(help[0] ?? "", /Its last answer IS the content/);
  for (const { way, last } of await both("text")) assert.equal(last, "The story begins here. ".repeat(20).slice(0, 200), way);
  // Another part than the main one, and the main one where the page does not have that part.
  for (const { way, last } of await both("text-from")) assert.match(last ?? "", /^The middle of the page\.\s+Beside it: Following\./, way);
  for (const { way, last } of await both("text-from-none")) assert.equal(last, "The story begins here. ".repeat(20).slice(0, 200), way);
});

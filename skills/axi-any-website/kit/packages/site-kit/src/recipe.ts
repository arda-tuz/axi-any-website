import { createHash } from "node:crypto";
import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import type { Output } from "./command.ts";
import type { Site } from "./site.ts";
import { cachePath } from "./state.ts";

/**
 * A recipe: the browser steps of a hand-over as data, so that an agent does them in ONE call instead of
 * looking, clicking and looking again. What takes time is not the page but the agent: about two seconds for
 * every turn, and about 0.7 s for every 100 tokens it has to write. It has to repeat the call word for word,
 * so the call is kept as short as it can be: one script with the steps of one page, and in it only the
 * helpers that these steps use.
 *
 * Every step names a control the way a person does, by its visible or accessible name, and waits for it. A
 * step that does not find its control throws, which stops the batch there and says what stood on the page.
 */
export type Act =
  /** Go to an address. `deep`: the page keeps what the steps need in shadow roots, so look into them too (a longer script). */
  | { open: string; deep?: true }
  /**
   * Wait for the control with this name (a text: exactly; a RegExp: matching) and click it. With `key` it gets a real key
   * press instead, for a page that ignores a click made by a script: that is a call of its own, and the page has to be on screen.
   */
  | { press: string | RegExp; within?: string; has?: string; key?: string; why: string }
  /** Wait for a control with this name and touch nothing: a label that says a choice was taken. */
  | { there: string | RegExp; within?: string; has?: string }
  /** Wait for the text box with this name (the last of several with `last`) and put the text into it, in one piece. */
  | { fill: string | RegExp; text: string; within?: string; last?: boolean }
  /** Files for the file input inside `within`. Needs a call of its own: the recipe is split here. */
  | { upload: string[]; within?: string }
  /** Wait until the text box with this name is empty: a message that was sent has left it. */
  | { emptied: string | RegExp; within?: string }
  /** Wait until nothing matches this selector any more: a window that closes when its work is done. */
  | { gone: string; within?: undefined }
  /** Wait until this text stands in the page (or in `within`). The text typed into a box can count too: after a `fill`, wait for `emptied` first. */
  | { shows: string; within?: string }
  /** Wait until this text stands there no more, for half a second: a 'Sending' comes a moment after the message it belongs to. */
  | { ends: string; within?: string }
  /**
   * Say the address of what was just made: the first link like this in a row (`within`) that holds the text `has` (empty: any row).
   * It has to be a new one. `after`: the number at the end of the address is higher than this one, for a site whose numbers grow
   * with time. Without it: the link did not stand there before the last `press`; an old row that the page draws late could then
   * still be taken for the new one. The work is done by then, so a miss says so and stops nothing.
   */
  | { link: RegExp; within: string; has: string; after?: string };

const quoted = (text: string): string => `'${text.replace(/\\/g, "\\\\").replace(/'/g, "\\'").replace(/\n/g, "\\n").replace(/\r/g, "\\r").replace(/\u2028/g, "\\u2028").replace(/\u2029/g, "\\u2029")}'`;
const named = (name: string | RegExp): string => (typeof name === "string" ? quoted(flat(name)) : pattern(name));
/** `g` and `y` make a RegExp remember where it stopped, which a repeated look must not. */
const pattern = (wanted: RegExp): string => String(new RegExp(wanted.source, wanted.flags.replace(/[gy]/g, "")));
type InPage = Exclude<Act, { open: string } | { upload: string[] }>;
/** A text as the page draws it: one space wherever there is a gap or a new line. */
const flat = (text: string): string => text.replace(/\s+/g, " ").trim();
/** The words a step looks for. For a button the end of a long text is enough: it stands there only when all of the text does. */
const held = (act: InPage): string => ("has" in act && act.has ? ("press" in act ? [...flat(act.has)].slice(-40).join("").trim() : flat(act.has)) : "");
/** Every element that matches, inside shadow roots too or not. */
const DEEP = "Q=(s,r=document)=>[...r.querySelectorAll(s),...[...r.querySelectorAll('*')].flatMap(e=>e.shadowRoot?Q(s,e.shadowRoot):[])]";
const FLAT = "Q=(s,r=document)=>[...r.querySelectorAll(s)]";
/** The controls a person can press, and the boxes a person can type into. */
const PRESSED = "'button,a,input,textarea,[role]'";
const TYPED = "'textarea,input:not([type=file]),[contenteditable=true],[role=textbox]'";

/**
 * The steps of one call as one expression. Its helpers, each written only when a step needs it, and only with the parts it
 * needs: `D` is the page, `Q` finds elements, `T` is the text of one, `N` says whether one has this name, `W` waits until `f` holds for `h` ms, `C` waits for a control in the
 * last `s` and answers it, `F` fills a text box. `C` holds the focus on the control for a moment: a page that is still
 * starting draws a button before it listens to it, and takes the focus away when it does start. One that takes no focus
 * has to be the same one for that moment.
 */
function inPage(acts: InPage[], result: string, deep: boolean, seen: { press: Act; within: string } | undefined): string {
  const all = acts.flatMap((act) => [act.within ?? ("gone" in act ? act.gone : "body"), ...(held(act) ? [held(act)] : [])]);
  // A text that stands in several steps is written once: every character is one the agent has to repeat.
  const once = [...new Set(all)].filter((text) => all.filter((other) => other === text).length > 1 && text.length > 6);
  const say = (text: string): string => (once.includes(text) ? `$${once.indexOf(text)}` : quoted(text));
  const place = (act: InPage): string => say(act.within ?? "body");
  const controls = acts.filter((act) => "press" in act || "there" in act || "fill" in act);
  const names = [...controls.map((act) => ("press" in act ? act.press : "there" in act ? act.there : (act as { fill: string | RegExp }).fill)), ...acts.flatMap((act) => ("emptied" in act ? [act.emptied] : []))];
  const [fills, holds, last] = [acts.some((act) => "fill" in act), controls.some(held), acts.some((act) => "fill" in act && act.last)];
  const control = (name: string | RegExp, act: InPage): string => `await C(${named(name)},${place(act)}${held(act) ? `,${say(held(act))}` : ""})`;
  const body = acts.map((act): string => {
    if ("press" in act) {
      const before = act === seen?.press ? `self.$o=Q(${say(seen.within)}).flatMap(b=>Q('a',b)).map(a=>a.href);` : "";
      return act.key ? `${before}${control(act.press, act)};` : `${before}(${control(act.press, act)}).click();`;
    }
    if ("there" in act) return `${control(act.there, act)};`;
    if ("fill" in act) return `await F(${quoted(act.text)},${named(act.fill)},${place(act)}${act.last ? ",1" : ""});`;
    if ("emptied" in act) return `await W(()=>${act.within ? `Q(${place(act)}).flatMap(b=>Q(${TYPED},b))` : `Q(${TYPED})`}.some(e=>N(${named(act.emptied)},e)&&!(e.value??e.innerText).trim()),'text still in the box');`;
    if ("gone" in act) return `await W(()=>!Q(${say(act.gone)})[0],'still open');`;
    if ("ends" in act) return `await W(()=>!Q(${place(act)}).some(b=>T(b).includes(${quoted(flat(act.ends))})),${quoted(`still ${act.ends}`)},500);`;
    // The step before may have found the new item's text only: its address can come a moment later.
    if ("link" in act) return `const u=await W(()=>Q(${place(act)})${held(act) ? `.filter(b=>T(b).includes(${say(held(act))}))` : ""}.flatMap(b=>Q('a',b)).map(a=>a.href).find(u=>${pattern(act.link)}.test(u)&&${act.after ? `u.match(/\\d+$/)>${BigInt(act.after)}n` : "!self.$o?.includes(u)"}),'',0,6e3).catch(()=>0);`;
    return `await W(()=>Q(${place(act)}).some(b=>T(b).includes(${quoted(flat(act.shows))})),${quoted(`no ${act.shows}`)});`;
  });
  const helpers = [
    ...once.map((text, i) => `$${i}=${quoted(text)}`),
    "D=document",
    deep ? DEEP : FLAT,
    "S=s=>(s+'').replace(/\\s+/g,' ').trim()",
    `T=(b,v='')=>S(${deep ? "[b,...Q('*',b).flatMap(e=>[...(e.shadowRoot?.children??[])])].map(e=>e.innerText||'').join(' ')" : "b.innerText"}+' '+v)`,
    "W=async(f,m,h=0,x=15e3)=>{for(let t=Date.now(),k=t,e;Date.now()-t<x;await new Promise(r=>setTimeout(r,40)))if(!(e=f()))k=Date.now();else if(Date.now()-k>=h)return e;throw Error(m+' | '+(Q('[role=dialog]').pop()||D.body).innerText.slice(0,300))}",
    ...(names.length ? [`N=(n,e,t=S(e.ariaLabel||e.placeholder||e.labels?.[0]?.innerText||e.textContent||e.value))=>${names.some((name) => name instanceof RegExp) ? "n.test?n.test(t):t==n" : "t==n"}`] : []),
    ...(controls.length
      ? [
          `C=(n,s${holds || fills ? ",h=''" : ""}${fills ? `,k=${PRESSED},l` : ""},p)=>W(()=>{const b=D.readyState=='complete'&&Q(s).pop(),e=b&&${holds ? "T(b,Q('textarea,input',b).map(i=>i.value)).includes(h)&&" : ""}Q(${fills ? "k" : PRESSED},b)${last ? "[l?'findLast':'find']" : ".find"}(e=>N(n,e)&&!e.disabled&&e.ariaDisabled!='true'&&e.getClientRects()[0]);const f=()=>${deep ? "e.getRootNode()" : "D"}.activeElement==e;return e&&(f()||(e.focus(),!f()&&p==e)||void(p=e))&&e},'no '+n,250)`,
        ]
      : []),
    ...(fills ? [`F=async(t,n,s,l)=>{const e=await C(n,s,'',${TYPED},l),f=s=>s.replace(/\\s+/g,'');if(!e.contains(${deep ? "e.getRootNode()" : "D"}.activeElement))throw Error('the box takes no focus');D.execCommand('selectAll');D.execCommand('insertText',false,t);await W(()=>f(e.value??e.innerText)==f(t),'other text in the box')}`] : []),
  ];
  return `(async()=>{const ${helpers.join(",")};${body.join("")}return ${result}})()`;
}
/** What a call answers when its last step is this one. */
const answer = (act: InPage | undefined): string => (!act ? "'done'" : "link" in act ? "u?'made: '+u:'done, address not on the page yet'" : "press" in act ? (act.key ? "'ready'" : "'pressed, nothing looked at after it'") : "'done'");

interface Call {
  name: string;
  input: Record<string, string>;
}

/** One list of browser calls per stretch between two uploads, in the form a `browser_batch` tool takes as `actions`. */
export function toBatches(acts: Act[]): Array<{ calls: Call[]; upload?: string[] }> {
  const out: Array<{ calls: Call[]; upload?: string[] }> = [{ calls: [] }];
  // Steps with no real key press between them are one call: each call is words that the agent has to repeat.
  let steps: InPage[] = [];
  let deep = false;
  // Which links stood there already is noted before the press that makes the new one.
  const at = acts.findIndex((act) => "link" in act && !act.after);
  const press = acts.slice(0, Math.max(at, 0)).findLast((act) => "press" in act);
  const seen = press ? { press, within: (acts[at] as { within: string }).within } : undefined;
  const close = (before = ""): void => {
    if (steps.length) (out.at(-1) as { calls: Call[] }).calls.push({ name: "javascript_tool", input: { action: "javascript_exec", text: `await${inPage(steps, answer(steps.at(-1)), deep, seen)}` } });
    if (before) (out.at(-1) as { calls: Call[] }).calls.push({ name: "javascript_tool", input: { action: "javascript_exec", text: before } });
    steps = [];
  };
  const push = (call: Call, before = ""): void => {
    close(before);
    (out.at(-1) as { calls: Call[] }).calls.push(call);
  };
  for (const act of acts) {
    if ("open" in act) {
      push({ name: "navigate", input: { url: act.open } });
      deep = act.deep ?? false;
    } else if ("upload" in act) {
      // The input is there as soon as its window is: wait for it, then list the file inputs; their refs exist in this call's answer only.
      const [input, find] = [quoted(act.within ?? "body"), deep ? DEEP : FLAT];
      push({ name: "find", input: { query: 'type="file"' } }, `await(async()=>{const ${find};for(let i=0;i<300;i++){if(Q(${input}).some(b=>Q('input[type=file]',b)[0]))return 'there';await new Promise(r=>setTimeout(r,50))}throw Error('no file input')})()`);
      (out.at(-1) as { upload?: string[] }).upload = act.upload;
      out.push({ calls: [] });
    } else {
      steps.push(act);
      if ("press" in act && act.key) push({ name: "computer", input: { action: "key", text: act.key, action_summary: act.why } });
    }
  }
  close();
  return out.filter((one) => one.calls.length);
}

/** The same recipe for `chrome-devtools-axi run`, which any harness with a shell has. Uploads have no form there. */
export function toScript(acts: Act[]): string | undefined {
  if (acts.some((act) => "upload" in act)) return undefined;
  return `${toBatches(acts)
    .flatMap(({ calls }) => calls)
    .map(({ name, input }) => {
      if (name === "navigate") return `await page.open(${JSON.stringify(input.url)});`;
      if (name === "computer") return `await page.press(${JSON.stringify((input.text ?? "").replace("Return", "Enter"))});`;
      return `console.log(await page.eval(${JSON.stringify(`async()=>${(input.text ?? "").replace(/^await/, "")}`)}));`;
    })
    .join("\n")}\n`;
}

/** What the last step of a recipe proves: the address of the new item, a page that shows the result, or nothing. */
export const provenBy = (acts: Act[]): "made" | "done" | undefined => {
  const last = acts.at(-1) ?? {};
  return "link" in last ? "made" : "there" in last || "shows" in last || "ends" in last || "emptied" in last ? "done" : undefined;
};
const PROOF = { made: " Its answer `made: <address>` is the proof that it is done: check nothing more.", done: " Its last answer `done` means that the page shows the result: check nothing more." };
export const recipeHelp = (proof?: "made" | "done"): string =>
  `Send \`batch\`, word for word, as the \`actions\` of ONE browser_batch call, now: it takes the tab in front (another one: its tabId in every \`input\`) and waits for every control by itself.${proof ? PROOF[proof] : ""} A step that does not fit stops the batch and says what is there: go on from it with \`steps\`, by hand`;

/** What a hand-over prints of its recipe. */
export function recipeFields(acts: Act[]): Output {
  const batches = toBatches(acts);
  const out: Output = {};
  batches.forEach(({ calls, upload }, i) => {
    out[i === 0 ? "batch" : `batch_${i + 1}`] = calls;
    if (upload) out[i === 0 ? "then_upload" : `then_upload_${i + 1}`] = { with: "the browser's file_upload tool, one call per file, on the LAST ref that `find` listed", paths: upload };
  });
  return out;
}

/** Write the script next to the tool's other caches and say how it is run. */
export function writeScript(site: Site, acts: Act[]): Output {
  const text = toScript(acts);
  if (!text) return { script: "none: a file is uploaded, which needs the browser's own upload tool" };
  const dir = cachePath(site, "recipes");
  mkdirSync(dir, { recursive: true, mode: 0o700 });
  const file = join(dir, `${createHash("sha256").update(text).digest("hex").slice(0, 12)}.js`);
  writeFileSync(file, text, { mode: 0o600 });
  return { script: `chrome-devtools-axi run < ${file}` };
}

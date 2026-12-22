import { createHash } from "node:crypto";
import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import type { Output } from "./command.ts";
import type { Site } from "./site.ts";
import { cachePath } from "./state.ts";

/**
 * A recipe: the browser steps of a hand-over as data, so that an agent does them in ONE call instead of
 * looking, clicking and looking again. What takes time in a browser is not the page but the agent's turn
 * between two steps.
 *
 * Every step names a control the way a person does, by its role's visible or accessible name, and waits for
 * it. A press is a real key press: the script only finds the control and puts the focus on it. A step that
 * does not find its control throws, which stops the batch there and says what stood on the page instead.
 */
export type Act =
  /** Go to an address. */
  | { open: string }
  /** Wait for the control with this name (a text: exactly; a RegExp: matching), focus it, press a key on it (Return). */
  | { press: string | RegExp; within?: string; has?: string; key?: string; why: string }
  /** Wait for a control with this name and touch nothing: a label that says a choice was taken. */
  | { there: string | RegExp; within?: string; has?: string }
  /** Wait for the text box with this name (the last of several with `last`) and put the text into it, in one piece. */
  | { fill: string | RegExp; text: string; within?: string; last?: boolean }
  /** Files for the file input inside `within`. Needs a call of its own: the recipe is split here. */
  | { upload: string[]; within?: string }
  /** Wait until nothing matches this selector any more: a window that closes when its work is done. */
  | { gone: string; within?: undefined }
  /** Wait until this text stands in the page (or in `within`). */
  | { shows: string; within?: string }
  /** Wait until this text stands there no more: a 'Sending' beside a new message. */
  | { ends: string; within?: string }
  /** Say the address of what was just made: the first link like this in a row (`within`) that holds the text `has`. The work is done by then, so a miss says so and stops nothing. */
  | { link: RegExp; within: string; has: string };

const quoted = (text: string): string => `'${text.replace(/\\/g, "\\\\").replace(/'/g, "\\'").replace(/\n/g, "\\n").replace(/\r/g, "\\r").replace(/\u2028|\u2029/g, " ")}'`;
const named = (name: string | RegExp): string => (typeof name === "string" ? quoted(name) : String(name));
const DEFAULT_KEY = "Return";

/**
 * The helper a recipe puts into the page once per page load. `axi(name, within, has)` finds the control and holds
 * the focus on it for six looks: a page that is still starting draws a button before it listens to it, and takes
 * the focus away when it does start. `kind` narrows it: 'box' is the first text box, 'last' the last one.
 * `axi.until` waits for a condition. `axi.all` looks into shadow roots too, where some pages keep whole panes, and
 * `axi.text` is what stands there, what was typed into text boxes included.
 */
const HELPER = [
  "window.axi=async(n,w='body',h='',kind='')=>{let k=0,s='',e;",
  "const ok=()=>{const b=axi.all(w).pop();s=b?axi.text(b):'';",
  "const m=i=>{const t=(i.getAttribute('aria-label')||i.placeholder||i.textContent||'').trim();return n.test?n.test(t):t===n};",
  "const c=b&&s.includes(h)?axi.all(kind?'textarea,input:not([type=file]),[contenteditable=true],[role=textbox]':'button,a,textarea,input,[role],[contenteditable=true]',b).filter(i=>m(i)&&!i.disabled&&i.getAttribute('aria-disabled')!=='true'&&i.getClientRects().length):[];",
  "e=kind==='last'?c.pop():c[0];if(!e||document.readyState!=='complete')return k=0;",
  "let a=document.activeElement;while(a&&a.shadowRoot&&a.shadowRoot.activeElement)a=a.shadowRoot.activeElement;if(a===e)return ++k>5;k=0;e.focus();return 0};",
  "await axi.until(ok,()=>'no control '+n+(h?' beside '+h:'')+'. There is: '+(s||'nothing').slice(0,300));return e};",
  "axi.until=async(ok,why,ms=15000)=>{for(const t=Date.now();!ok();await new Promise(r=>setTimeout(r,50)))if(Date.now()-t>ms)throw Error(why())};",
  "axi.all=(s,r=document)=>[...r.querySelectorAll(s),...[...r.querySelectorAll('*')].filter(e=>e.shadowRoot).flatMap(e=>axi.all(s,e.shadowRoot))];",
  "axi.text=(b,typed=1)=>[b.innerText,...(typed?axi.all('textarea,input',b).map(i=>i.value):[]),...axi.all('*',b).filter(e=>e.shadowRoot).flatMap(e=>[...e.shadowRoot.children].map(c=>c.innerText||''))].join(' ');",
].join("");
/** Only in a recipe that fills a box. */
const FILL = "axi.fill=async(t,...at)=>{const e=await axi(...at),f=s=>s.replace(/\\s+/g,''),v=()=>e.value??e.innerText;document.execCommand('selectAll');document.execCommand('insertText',false,t);await axi.until(()=>f(v())===f(t),()=>'the box holds: '+v().slice(0,300),3000)};";

type InPage = Exclude<Act, { open: string } | { upload: string[] }>;
/** What a step runs in the page. */
function script(act: InPage): string {
  const inside = quoted(act.within ?? "body");
  if ("press" in act) return `await axi(${named(act.press)},${inside}${act.has ? `,${quoted(act.has)}` : ""});`;
  if ("there" in act) return `await axi(${named(act.there)},${inside}${act.has ? `,${quoted(act.has)}` : ""});`;
  if ("fill" in act) return `await axi.fill(${quoted(act.text)},${named(act.fill)},${inside},'','${act.last ? "last" : "box"}');`;
  if ("gone" in act) return `await axi.until(()=>!axi.all(${quoted(act.gone)}).length,()=>'still open: '+axi.text(axi.all(${quoted(act.gone)}).pop()).slice(0,300));`;
  if ("ends" in act) return `await axi.until(()=>!axi.all(${inside}).some(b=>axi.text(b,0).includes(${quoted(act.ends)})),()=>'it still says: '+${quoted(act.ends)});`;
  if ("link" in act) {
    return `{let u;const ok=()=>u=axi.all(${inside}).filter(b=>axi.text(b,0).includes(${quoted(act.has)})).flatMap(b=>axi.all('a',b)).map(a=>a.href).find(h=>${String(act.link)}.test(h));await axi.until(ok,()=>'',6000).catch(()=>0);axi.made=u?'made: '+u:'done, but its address is not on the page yet'}`;
  }
  return `await axi.until(()=>axi.all(${inside}).some(b=>axi.text(b,0).includes(${quoted(act.shows)})),()=>'not on the page: '+${quoted(act.shows)});`;
}
/** What a call answers when its last step is this one. */
const answer = (act: InPage): string => ("link" in act ? "axi.made" : "press" in act ? "'ready'" : "'done'");
const helper = (acts: Act[]): string => HELPER + (acts.some((act) => "fill" in act) ? FILL : "");

interface Call {
  name: string;
  input: Record<string, string>;
}

/** One list of browser calls per stretch between two uploads, in the form a `browser_batch` tool takes as `actions`. */
export function toBatches(acts: Act[]): Array<{ calls: Call[]; upload?: string[] }> {
  const out: Array<{ calls: Call[]; upload?: string[] }> = [{ calls: [] }];
  let helped = false;
  // Steps with no key press between them are one call: each call is a round trip, and words that the agent has to repeat.
  let open: { body: string; answer: string } | undefined;
  const close = (): void => {
    if (open) (out.at(-1) as { calls: Call[] }).calls.push({ name: "javascript_tool", input: { action: "javascript_exec", text: (helped ? "" : helper(acts)) + open.body + open.answer } });
    if (open) helped = true;
    open = undefined;
  };
  const push = (call: Call): void => {
    close();
    (out.at(-1) as { calls: Call[] }).calls.push(call);
  };
  for (const act of acts) {
    if ("open" in act) {
      push({ name: "navigate", input: { url: act.open } });
      helped = false;
    } else if ("upload" in act) {
      // The input is there as soon as its window is: wait for it, then list the file inputs; their refs exist in this call's answer only.
      open = { body: `${open?.body ?? ""}await axi.until(()=>axi.all(${quoted(`${act.within ?? "body"} input[type=file]`)}).length,()=>'no file input');`, answer: "'there'" };
      push({ name: "find", input: { query: 'type="file"' } });
      (out.at(-1) as { upload?: string[] }).upload = act.upload;
      out.push({ calls: [] });
    } else {
      open = { body: (open?.body ?? "") + script(act), answer: answer(act) };
      if ("press" in act) push({ name: "computer", input: { action: "key", text: act.key ?? DEFAULT_KEY, action_summary: act.why } });
    }
  }
  close();
  return out.filter((one) => one.calls.length);
}

/** The same recipe for `chrome-devtools-axi run`, which any harness with a shell has. Uploads have no form there. */
export function toScript(acts: Act[]): string | undefined {
  if (acts.some((act) => "upload" in act)) return undefined;
  const lines: string[] = [`const HELPER = ${JSON.stringify(helper(acts))};`];
  for (const act of acts) {
    if ("open" in act) lines.push(`await page.open(${JSON.stringify(act.open)});`, "await page.eval(`(()=>{${HELPER}})()`);");
    else if (!("upload" in act)) {
      lines.push(`console.log(await page.eval(${JSON.stringify(`async()=>{${script(act)}return ${answer(act)}}`)}));`);
      if ("press" in act) lines.push(`await page.press(${JSON.stringify((act.key ?? DEFAULT_KEY).replace("Return", "Enter"))});`);
    }
  }
  return `${lines.join("\n")}\n`;
}

export const RECIPE_HELP = "Fastest: send `batch` as the `actions` of ONE browser_batch call, as it is (a browser tool that wants a tab id gets it in every `input`). It stops at the step that does not fit and says what is there: go on from that step with `steps`, by hand";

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

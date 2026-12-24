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
   * `mouse`: the button listens to the mouse going down and up, not to a click (one that counts how long it is held), so many times.
   * `unless`: the name the same control has when the thing is done already ("Following"): then nothing is pressed, and the call ends there and says so.
   * After the press it waits for that name.
   *
   * `has` and `near` are two things. `has` asks whether the box (the last element `within` finds) holds this text: is it the right window?
   * It says nothing about which of several controls in that box is meant: the first one is taken. `near` does: of all controls with this
   * name in the box, the one in the row that holds these words. A row inside another row counts for itself. When the words stand in
   * several rows, the step stops, says so and presses nothing.
   *
   * `only`: a selector the control itself has to match, for a page where something else has the same name: `button` leaves out
   * the link 'Following' of a sidebar.
   */
  | { press: string | RegExp; within?: string; has?: string; near?: string; only?: string; key?: string; mouse?: number; unless?: string | RegExp; why: string }
  /** Wait for the checkbox with this name and make it checked or not; one that is so already is left alone. */
  | { tick: string | RegExp; on: boolean; within?: string }
  /**
   * Put formatted text (HTML) in place of all that stands in the editor this selector finds, as a paste: for an editor that keeps its own model
   * of the text. Afterwards the editor has to hold exactly these letters, digits and pictures; what it adds itself in parts that cannot be edited does not count.
   */
  | { paste: string; into: string; within?: undefined }
  /** Type the text with real keys into the box with this name, for a page that looks at the keys (suggestions). A call of its own, and the page has to be on screen. */
  | { type: string; into: string | RegExp; within?: string }
  /** Wait until the address of the page contains this text, and say the address: the page goes to what it has just made. The last step. `loads`: the site loads that page anew, which would cut a look from inside off: give it four seconds first. */
  | { address: string; loads?: true }
  /**
   * Wait for a control with this name and touch nothing: a label that says a choice was taken. `still`: it has to stand there so many ms
   * as the same element without a break, before the next step: for a panel that draws its list, throws it away and draws it again.
   * `near`, `only`: as for `press`.
   */
  | { there: string | RegExp; within?: string; has?: string; near?: string; only?: string; still?: number }
  /** Wait for the text box with this name (the last of several with `last`, the one in the row with these words with `near`) and put the text into it, in one piece. */
  | { fill: string | RegExp; text: string; within?: string; near?: string; last?: boolean }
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
  | { link: RegExp; within: string; has: string; after?: string }
  /**
   * Read a list the page shows, for a site that gives its data to its own page only: scroll until `limit` elements like `rows`
   * stood there, or nothing new comes, and answer one line for each: `<id> | <its lines>`. `id`: the first group of this pattern in
   * the address of a link of the row, without its query (a row without such a link is left out). `more`: the button that loads the next ones, by its
   * words. `icons`: the numbers beside icons get the icon's own name. `marks`: what an icon without a name says, as `{ <words>: <selector> }`: a row
   * that holds such an element gets the words. `nested`: a row that stands further to the right belongs to the one above it, and gets a `>` for each step;
   * the rows are then said in the order of the page. `settle`: the page adds marks to its rows late: when enough of them are there, wait until for so many ms nothing in them has changed and nothing more was loaded, 12 s at most.
   * `rest`: the names of buttons that hide more of the list ('See all (50)'); the last line names those that are on the page. `drawn`: so many rows
   * stand there without a scroll, when it is not ten. `around`: `rows` finds links,
   * and a row is the widest element around one that holds no link of another id, no title of the page, no tab and no text box: for a page whose class names say nothing. A text: a selector
   * of something else that no row holds, such as the headings between the rows, for a list that can have a single row.
   * It is the last step: its answer is the content, and its last line says how many rows were read and whether more may follow. An address that
   * leads nowhere (404) is an error, not a list. A browser pane that is not on screen draws nothing, and a page that loads
   * on sight then stops after its first rows: for more than ten the call has real scrolls between the reads, each of which draws.
   * The rows read so far are kept between them, for a page that takes the upper rows away while it is scrolled.
   */
  | { rows: string; limit: number; id?: RegExp; around?: true | string; nested?: true; more?: RegExp; rest?: RegExp; icons?: boolean; marks?: Record<string, string>; settle?: number; drawn?: number }
  /**
   * Read the text of the page: its main part, at most so many characters. The last step: its answer is the content. It waits until the
   * text has stood still for 1.2 s and is not nearly empty, 12 s at most: a page is often still empty right after it was opened.
   * `from`: another part than the main one, when the page has it (the last element this selector finds). A 404 is an error here too.
   */
  | { text: number; from?: string };

const quoted = (text: string): string => `'${text.replace(/\\/g, "\\\\").replace(/'/g, "\\'").replace(/\n/g, "\\n").replace(/\r/g, "\\r").replace(/\u2028/g, "\\u2028").replace(/\u2029/g, "\\u2029")}'`;
const named = (name: string | RegExp): string => (typeof name === "string" ? quoted(flat(name)) : pattern(name));
/** `g` and `y` make a RegExp remember where it stopped, which a repeated look must not. */
const pattern = (wanted: RegExp): string => String(new RegExp(wanted.source, wanted.flags.replace(/[gy]/g, "")));
type InPage = Exclude<Act, { open: string } | { upload: string[] } | { rows: string } | { text: number; from?: string } | { address: string }>;
/** A text as the page draws it: one space wherever there is a gap or a new line. */
const flat = (text: string): string => text.replace(/\s+/g, " ").trim();
/** A name that is one of two. */
const either = (one: string | RegExp, other: string | RegExp | undefined): string | RegExp => {
  if (!other) return one;
  const source = (name: string | RegExp): string => (typeof name === "string" ? `^${flat(name).replace(/[\\^$.*+?()[\]{}|/]/g, "\\$&")}$` : name.source);
  return new RegExp(`${source(one)}|${source(other)}`, one instanceof RegExp ? one.flags : "");
};
/** The words a step looks for. For a button the end of a long text is enough: it stands there only when all of the text does. */
const held = (act: InPage): string => ("has" in act && act.has ? ("press" in act ? [...flat(act.has)].slice(-40).join("").trim() : flat(act.has)) : "");
/** The words of the row a control has to belong to. */
const beside = (act: Act): string => ("near" in act && act.near ? flat(act.near) : "");
/** Every element that matches, inside shadow roots too or not. */
const DEEP = "Q=(s,r=document)=>[...r.querySelectorAll(s),...[...r.querySelectorAll('*')].flatMap(e=>e.shadowRoot?Q(s,e.shadowRoot):[])]";
const FLAT = "Q=(s,r=document)=>[...r.querySelectorAll(s)]";
/** The controls a person can press, and the boxes a person can type into. What only holds controls has their text too, and stands before them. */
const PRESSED = "'button,a,input,textarea,[role]:not([role=group],[role=none],[role=presentation],[role=menu],[role=dialog],[role=list])'";
const TYPED = "'textarea,input:not([type=file]),[contenteditable=true],[role=textbox]'";

/**
 * The steps of one call as one expression. Its helpers, each written only when a step needs it, and only with the parts it
 * needs: `D` is the page, `P` a pause, `Q` finds elements, `T` is the text of one, `N` says whether one has this name, `W` waits until `f` holds for `h` ms, `C` waits for a control in the
 * last `s` and answers it, `R` takes the one of several controls that stands in the row with the words `w`, `F` fills a text box. `C` holds the focus on the control for a moment: a page that is still
 * starting draws a button before it listens to it, and takes the focus away when it does start. One that takes no focus
 * has to be the same one for that moment.
 */
function inPage(acts: InPage[], result: string, deep: boolean, seen: { press: Act; within: string } | undefined): string {
  const all = acts.flatMap((act) => [act.within ?? ("gone" in act ? act.gone : "paste" in act ? act.into : "body"), ...[held(act), beside(act)].filter(Boolean)]);
  // A text that stands in several steps is written once: every character is one the agent has to repeat.
  const once = [...new Set(all)].filter((text) => all.filter((other) => other === text).length > 1 && text.length > 6);
  const say = (text: string): string => (once.includes(text) ? `$${once.indexOf(text)}` : quoted(text));
  const place = (act: InPage): string => say(act.within ?? "body");
  const controls = acts.filter((act) => "press" in act || "there" in act || "fill" in act || "tick" in act || "type" in act);
  const names = [...controls.map((act) => ("press" in act ? either(act.press, act.unless) : "tick" in act ? act.tick : "type" in act ? act.into : "there" in act ? act.there : (act as { fill: string | RegExp }).fill)), ...acts.flatMap((act) => ("emptied" in act ? [act.emptied] : []))];
  const [fills, holds, last] = [acts.some((act) => "fill" in act), controls.some(held), acts.some((act) => "fill" in act && act.last)];
  // How long a control has to stand still is a parameter of `C` only when a step asks for more than the usual moment.
  const stills = acts.some((act) => "there" in act && act.still);
  const nears = acts.some(beside);
  const only = (act: InPage): string => ("only" in act && act.only ? quoted(act.only) : "");
  const kinds = fills || acts.some(only);
  const control = (name: string | RegExp, act: InPage): string => {
    const still = ("there" in act && act.still) || 250;
    const more = [...(stills ? [String(still)] : []), ...(nears ? [beside(act) && say(beside(act))] : []), ...(holds || kinds ? [held(act) && say(held(act))] : []), only(act)];
    // What is as it is by itself is left out at the end.
    while (more.length && (!more.at(-1) || more.at(-1) === "250")) more.pop();
    return `await C(${[named(name), place(act), ...more.map((value) => value || "''")].join(",")})`;
  };
  const body = acts.map((act): string => {
    if ("press" in act) {
      const before = act === seen?.press ? `self.$o=Q(${say(seen.within)}).flatMap(b=>Q('a',b)).map(a=>a.href);` : "";
      if (act.unless) return `{const e=${control(either(act.press, act.unless), act)};if(N(${named(act.unless)},e))return 'already so: '+S(e.innerText||e.ariaLabel);e.click();${control(act.unless, act)}}`;
      if (act.mouse) return `${before}{const e=${control(act.press, act)};for(let i=0;i<${act.mouse};i++)for(const t of['mousedown','mouseup'])e.dispatchEvent(new MouseEvent(t,{bubbles:true})),await P(60)}`;
      return act.key ? `${before}${control(act.press, act)};` : `${before}(${control(act.press, act)}).click();`;
    }
    if ("tick" in act) return `{const e=${control(act.tick, act)};if(e.checked!=${act.on})e.click();await W(()=>e.checked==${act.on},'not ticked',800)}`;
    if ("type" in act) return `${control(act.into, act)};`;
    if ("paste" in act)
      // An editor with a model of its own reads the selection when a key goes up; without it a tab that is not in front pastes at the old place.
      // An empty editor that shows a hint has nothing to select, or only the letters of the hint, which it does not take for its text: when the
      // selection ends within one paragraph, it is put around all the editor holds.
      return `{const e=await W(()=>D.readyState=='complete'&&Q(${say(act.into)}).pop(),'no editor',1e3),d=new DataTransfer,h=${quoted(act.paste)},x=new DOMParser().parseFromString(h.replace(/<br>|<\\/(p|h\\d|li|div|pre)>/g,'$&\\n'),'text/html').body,X=n=>{n=n.cloneNode(1);n.querySelectorAll('figure,[contenteditable=false]').forEach(e=>e.remove());return n.textContent.normalize('NFKC').replace(/[^\\p{L}\\p{N}]/gu,'')},I=n=>n.querySelectorAll('img').length;e.focus();D.execCommand('selectAll');const s=getSelection();let c=s.rangeCount&&s.getRangeAt(0).commonAncestorContainer;c=c.closest?c:c.parentNode;s+''&&!c.closest('p,h1,h2,h3,h4,li,pre')||s.selectAllChildren(e);e.dispatchEvent(new KeyboardEvent('keyup',{bubbles:true}));await P(500);d.setData('text/html',h);d.setData('text/plain',x.textContent.trim());if(e.dispatchEvent(new ClipboardEvent('paste',{clipboardData:d,bubbles:true,cancelable:true})))throw Error('the editor takes no paste');await W(()=>X(e)==X(x)&&I(e)==I(x),'the editor holds another text',I(x)?3e3:500)}`;
    if ("there" in act) return `${control(act.there, act)};`;
    if ("fill" in act) return `await F(${quoted(act.text)},${named(act.fill)},${place(act)}${beside(act) ? `,0,${say(beside(act))}` : act.last ? ",1" : ""});`;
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
    "P=t=>new Promise(r=>setTimeout(r,t))",
    "S=s=>(s+'').replace(/\\s+/g,' ').trim()",
    `T=(b,v='')=>S(${deep ? "[b,...Q('*',b).flatMap(e=>[...(e.shadowRoot?.children??[])])].map(e=>e.innerText||'').join(' ')" : "b.innerText"}+' '+v)`,
    `W=async(f,m,h=0,x=15e3)=>{for(let t=Date.now(),k=t,e;Date.now()-t<x;await P(40))if(!(e=f()))k=Date.now();else if(Date.now()-k>=h)return e;throw Error(${nears ? "(R.m||m)" : "m"}+' | '+(Q('[role=dialog]').pop()||D.body).innerText.slice(0,300))}`,
    // Each control climbs to the first element that holds the words. One whose element holds them only because another control's row does is
    // out; of two that end at the same element the nearer one is meant. Two that are left: `R.m` says so when the wait is over.
    ...(nears
      ? [
          `R=(l,b,w)=>{l=l.map(e=>{let p=e,i=0;for(;p!=b&&!T(p).includes(w);i++)p=p.parentElement${deep ? "??p.getRootNode().host" : ""};return{e,p,i}});l=l.filter(x=>l.reduce((t,y)=>y.p!=x.p&&x.p.contains(y.p)?t.replace(T(y.p),''):t,T(x.p)).includes(w)&&!l.some(y=>y.p==x.p&&y.i<x.i));R.m=l[1]?l.length+' rows with '+w+': which one is not sure':'';return l[1]?0:l[0]?.e}`,
        ]
      : []),
    ...(names.length ? [`N=(n,e,t=S(e.ariaLabel||e.placeholder||e.labels?.[0]?.innerText||e.textContent||e.value))=>${names.some((name) => name instanceof RegExp) ? "n.test?n.test(t):t==n" : "t==n"}`] : []),
    ...(controls.length
      ? [
          `C=(n,s${stills ? ",o=250" : ""}${nears ? ",w=''" : ""}${holds || kinds ? ",h=''" : ""}${kinds ? `,k=${PRESSED}` : ""}${fills ? ",l" : ""},p)=>W(()=>{const b=D.readyState=='complete'&&Q(s).pop(),e=b&&${holds ? "T(b,Q('textarea,input',b).map(i=>i.value)).includes(h)&&" : ""}${nears ? `(a=>w?R(a,b,w):${last ? "a.at(l?-1:0)" : "a[0]"})(` : ""}Q(${kinds ? "k" : PRESSED},b)${nears ? ".filter" : last ? "[l?'findLast':'find']" : ".find"}(e=>N(n,e)&&!e.disabled&&e.ariaDisabled!='true'&&e.getClientRects()[0])${nears ? ")" : ""};const f=()=>${deep ? "e.getRootNode()" : "D"}.activeElement==e;return e&&(f()||(e.focus(),!f()&&p==e)||void(p=e))&&e},'no '+n,${stills ? "o" : "250"})`,
        ]
      : []),
    ...(fills ? [`F=async(t,n,s,l${nears ? ",w" : ""})=>{const e=await C(n,s,${stills ? "250," : ""}${nears ? "w," : ""}'',${TYPED},l),f=s=>s.replace(/\\s+/g,'');if(!e.contains(${deep ? "e.getRootNode()" : "D"}.activeElement))throw Error('the box takes no focus');D.execCommand('selectAll');const{slateEditor:a,lexicalEditor:x}=e.dataset;if(a||x){await P(400);const c=new DataTransfer;c.setData('text/plain',t);e.dispatchEvent(a?new InputEvent('beforeinput',{inputType:'insertText',data:t,bubbles:1,cancelable:1}):new ClipboardEvent('paste',{clipboardData:c,bubbles:1,cancelable:1}))}else D.execCommand('insertText',false,t);await W(()=>f(e.value??e.innerText)==f(t),'other text in the box')}`] : []),
  ];
  return `(async()=>{const ${helpers.join(",")};${body.join("")}return ${result}})()`;
}
/** An address that leads nowhere still shows a page, often with other things to read on it. */
const FOUND = "if(performance.getEntriesByType('navigation')[0]?.responseStatus==404)throw Error('404: no such page | '+location.href);";
/** What a page says is answered line by line: Claude in Chrome cuts every string of an answer at 1000 characters, but not how many there are. */
const PIECES = "s=>s.match(/.{1,900}/gu)??[]";
/** Whether real scrolls stand between the reads of this list. */
const scrolled = ({ limit, drawn = 10 }: Extract<Act, { rows: string }>): boolean => limit > drawn;
/** The list of a page as lines, as short as it can be: every character is one the agent has to repeat. */
function readRows(act: Extract<Act, { rows: string }>, draws: boolean): string {
  const { rows, limit, id, around, nested, more, rest, icons, marks, settle } = act;
  const far = scrolled(act) && !draws;
  const key = around ? "K(e)" : id ? `[...e.querySelectorAll('a')].map(a=>a.href.split('?')[0].match(${pattern(id)})?.[1]).find(Boolean)` : "e.innerText";
  const stop = quoted(`h1,nav,[role=tab],[role=textbox]${typeof around === "string" ? `,${around}` : ""}`);
  // A number beside an icon is said once, with the name of the icon.
  const numbers = icons ? "const u=[...e.querySelectorAll('desc,svg title')].map(d=>[d.textContent,d.closest('svg').nextElementSibling?.textContent]).filter(d=>d[1]);" : "";
  const line = `[...e.innerText.split('\\n').filter(s=>/[\\p{L}\\d]/u.test(s)${icons ? "&&!u.some(d=>d[1]==s.trim())" : ""})${icons ? ",...new Set(u.map(d=>d.join(' ')))" : ""}${Object.entries(marks ?? {}).map(([words, selector]) => `,...e.querySelector(${quoted(selector)})?[${quoted(words)}]:[]`).join("")}].join(' | ')`;
  // `$r.x`: how many real scrolls in a row brought nothing. After two the list has ended, and the calls that are left answer at once.
  const count = `const r=[...m].slice(0,${limit})${nested ? ",X=[...new Set(r.map(r=>r[2]=x.get(r[0])))].sort((a,b)=>a-b)" : ""}`;
  const last = `'-- '+r.length+' rows, '+(m.size<${limit}?'no more came':'there may be more')${rest ? `+[...D.querySelectorAll('button')].filter(b=>b.getClientRects()[0]&&${pattern(rest)}.test(b.innerText)).map(b=>'; '+b.innerText).join('')` : ""}`;
  return `(${far ? "window.$r=async q" : "async()"}=>{const D=document,m=${far ? "$r.m??=new Map" : "new Map"},n=Date.now${nested ? ",x=new Map" : ""}${around ? `,A=${quoted(rows)},K=a=>a.href.split('?')[0].match(${pattern(id ?? /(.+)/)})?.[1]` : ""};${FOUND}let k=n(),z,l${far ? ",o=m.size" : ""}${settle ? ",c=k,g,h" : ""};while(${far ? "!($r.x>1)&&(" : ""}${settle ? `m.size<${limit}?` : `m.size<${limit}&&`}n()-k<(z?${far ? "q?1500:" : ""}3e3:9e3)${settle ? `:${far ? "!q&&" : ""}n()-c<${settle}&&n()-k<12e3` : ""}${far ? ")" : ""}){${settle ? "g=performance.getEntriesByType('resource').length;" : ""}${nested ? "m.clear();" : ""}for(${around ? "let e of D.querySelectorAll(A)" : `const e of D.querySelectorAll(${quoted(rows)})`}){const i=${key};if(i${around ? "&&e.getClientRects()[0]" : ""}){${nested ? "x.set(i,Math.round(e.getBoundingClientRect().x));" : ""}${around ? `for(let p;(p=e.parentElement)&&p.innerText.length<2e3&&!p.querySelector(${stop})&&[...p.querySelectorAll(A)].every(a=>(K(a)??i)==i);)e=p;` : ""}${numbers}m.set(i,${line}),l=e${settle ? ",g+=e.innerHTML.length" : ""}}}${settle ? "if(g!=h)c=n();h=g;" : ""}if(m.size>z||!z&&m.size)k=n();z=m.size;l?.scrollIntoView();${more ? `[...D.querySelectorAll('button')].find(b=>${pattern(more)}.test(b.innerText))?.click();` : ""}await new Promise(r=>setTimeout(r,250))}${far ? "if(q){$r.x=m.size>o?0:-~$r.x;return m.size+' rows'}" : ""}${count};return r[0]?[...r.map(r=>${nested ? "'> '.repeat(X.indexOf(r[2]))+" : ""}${id ? "r[0]+' | '+r[1]" : "r[1]"}).flatMap(${PIECES}),${last}]:'0 rows | '+D.body.innerText.slice(0,300)})(${far ? 1 : ""})`;
}
/** The text of a page, once it stands still: a page that is still loading is nearly empty. */
const readText = (max: number, from?: string): string =>
  `(async()=>{const D=document;${FOUND}let t='',k=Date.now(),s=k;for(;(Date.now()-k<1200||t.length<99)&&Date.now()-s<12e3;await new Promise(r=>setTimeout(r,200))){const n=(${from ? `[...D.querySelectorAll(${quoted(from)})].pop()??` : ""}D.querySelector('main')??D.body).innerText;if(n!=t)t=n,k=Date.now()}return t.slice(0,${max}).split('\\n').flatMap(${PIECES})})()`;

/** What a call answers when its last step is this one. */
const answer = (act: InPage | undefined): string => (!act ? "'done'" : "link" in act ? "u?'made: '+u:'done, address not on the page yet'" : "press" in act ? (act.key ? "'ready'" : act.unless ? "'done'" : "'pressed, nothing looked at after it'") : "type" in act ? "'ready'" : "'done'");

interface Call {
  name: string;
  input: Record<string, string | number | number[]>;
}

/**
 * One list of browser calls per stretch between two uploads, in the form a `browser_batch` tool takes as `actions`.
 * `draws`: the browser draws the page at all times (Claude in Chrome), so the page can scroll by itself. The built-in browser
 * of the desktop app draws nothing while its pane is hidden, except after a real scroll; in Chrome each of those answers with a picture.
 */
export function toBatches(acts: Act[], draws = false): Array<{ calls: Call[]; upload?: string[] }> {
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
    } else if ("rows" in act) {
      const run = (text: string): void => push({ name: "javascript_tool", input: { action: "javascript_exec", text } });
      run(`await${readRows(act, draws)}`);
      // One more than the rows need: a page that is slow brings nothing for one of them, and a read that has enough ends at once.
      const scrolls = scrolled(act) && !draws ? Math.min(Math.ceil(act.limit / 10), 6) : 0;
      for (let i = 1; i <= scrolls; i++) {
        push({ name: "computer", input: { action: "scroll", coordinate: [300, 300], scroll_direction: "down", scroll_amount: 10 } });
        run(i === scrolls ? "await $r()" : "await $r(1)");
      }
    } else if ("address" in act) {
      // Looked at from inside: the browser's own wait for an address cannot see a page whose pane is not on screen.
      if (act.loads) push({ name: "computer", input: { action: "wait", duration: 4 } });
      const there = `location.href.includes(${quoted(act.address)})`;
      push({ name: "javascript_tool", input: { action: "javascript_exec", text: `await(async()=>{for(let i=0;i<99&&!${there};i++)await new Promise(r=>setTimeout(r,100));if(!${there})throw Error('still at '+location.href+' | '+document.body.innerText.slice(0,300));return 'made: '+location.href})()` } });
    } else if ("text" in act && !("fill" in act)) push({ name: "javascript_tool", input: { action: "javascript_exec", text: `await${readText(act.text, act.from)}` } });
    else {
      steps.push(act as InPage);
      if ("type" in act) push({ name: "computer", input: { action: "type", text: act.type, action_summary: "Types into the box" } });
      if ("press" in act && act.key) push({ name: "computer", input: { action: "key", text: act.key, action_summary: act.why } });
    }
  }
  close();
  return out.filter((one) => one.calls.length);
}

/** The same recipe for `chrome-devtools-axi run`, which any harness with a shell has. Uploads have no form there. */
export function toScript(acts: Act[]): string | undefined {
  if (acts.some((act) => "upload" in act)) return undefined;
  return `${toBatches(acts, true)
    .flatMap(({ calls }) => calls)
    .map(({ name, input }) => {
      if (name === "navigate") return `await page.open(${JSON.stringify(input.url)});`;
      if (input.action === "wait") return `await new Promise(r=>setTimeout(r,${Number(input.duration)}e3));`;
      if (input.action === "type") return `await page.type(${JSON.stringify(input.text)});`;
      if (name === "computer") return `await page.press(${JSON.stringify(String(input.text ?? "").replace("Return", "Enter"))});`;
      return `console.log([].concat(await page.eval(${JSON.stringify(`async()=>${String(input.text ?? "").replace(/^await/, "")}`)})).join("\\n"));`;
    })
    .filter(Boolean)
    .join("\n")}\n`;
}

/** What the last step of a recipe proves: the address of the new item, a page that shows the result, or nothing. */
export const provenBy = (acts: Act[]): "made" | "done" | "read" | undefined => {
  const last = acts.at(-1) ?? {};
  return "rows" in last || ("text" in last && !("fill" in last)) ? "read" : "link" in last || "address" in last ? "made" : "there" in last || "shows" in last || "ends" in last || "emptied" in last || "tick" in last || ("press" in last && (last as { unless?: unknown }).unless) ? "done" : undefined;
};
const PROOF = { made: " Its answer `made: <address>` is the proof that it is done: check nothing more.", done: " Its last answer `done` means that the page shows the result: check nothing more.", read: " Its last answer IS the content: there is nothing to read back." };
export const recipeHelp = (proof?: "made" | "done" | "read"): string =>
  `Send \`batch\`, word for word, as the \`actions\` of ONE browser_batch call, now: it takes the tab in front, in Claude in Chrome the first tab of the session's group (another one: its tabId in every \`input\`) and waits for every control by itself.${proof ? PROOF[proof] : ""} A step that does not fit stops the batch and says what is there: go on from it with \`steps\`, by hand`;

/** What a hand-over prints of its recipe. */
export function recipeFields(acts: Act[], draws = false): Output {
  const batches = toBatches(acts, draws);
  const out: Output = {};
  batches.forEach(({ calls, upload }, i) => {
    out[i === 0 ? "batch" : `batch_${i + 1}`] = calls;
    if (upload) out[i === 0 ? "then_upload" : `then_upload_${i + 1}`] = { with: "the browser's file_upload tool, one call per file, on the LAST ref that `find` listed as a file input (Claude in Chrome lists other controls after them)", paths: upload };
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

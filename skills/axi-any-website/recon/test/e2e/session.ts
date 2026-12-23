/**
 * One capture session against the fake site, driven the way an agent drives a
 * page: every step is a single expression evaluated in the page (the shim
 * paste, `__recon.mark`, the UI action, `__recon.drain`), and every full drain
 * is written to a file and handed to `recon ingest`, in the wrappers the
 * harnesses use.
 */
import { writeFileSync } from "node:fs";
import { join } from "node:path";
import { launchBrowser, type Browser, type Page } from "./browser.ts";
import { startFakeSite, type FakeSite } from "./fake-site.ts";
import { INSTALL_LINE } from "../../src/shim/build.ts";
import { asSavedToolResult, createWorld, SHIM, type Result, type World } from "./harness.ts";

export interface Step {
  label: string;
  feature?: string;
  write?: boolean;
  /** The UI action: an expression that settles when the page is done. */
  js: string;
  /** The API calls the action must cause, as `METHOD host/path?query-keys operation` (noise left out). */
  expect: string[];
}

const GQL_PRODUCTS = "query ProductList($first: Int) { products(first: $first) { id name } }";
const GQL_REVIEW = "mutation AddReview($item: ID!, $rating: Int!) { addReview(item: $item, rating: $rating) { id rating } }";
const GQL_VIEWER = "{ viewer { id name } }";
const A = "app.shop.test";

/** Before the first full drain. */
export const PART_ONE: Step[] = [
  { label: "open the item list", feature: "items", js: "app.listItems(1)", expect: [`GET ${A}/api/items?page,limit`] },
  { label: "go to page 2 of the item list", feature: "items", js: "app.listItems(2)", expect: [`GET ${A}/api/items?page,limit`] },
  { label: "open item 101", feature: "item-detail", js: "app.openItem(101)", expect: [`GET ${A}/api/items/101`, `GET ${A}/api/items/101/reviews?page`] },
  { label: "open item 102", feature: "item-detail", js: "app.openItem(102)", expect: [`GET ${A}/api/items/102`, `GET ${A}/api/items/102/reviews?page`] },
  { label: "open item 104", feature: "item-detail", js: "app.openItem(104)", expect: [`GET ${A}/api/items/104`, `GET ${A}/api/items/104/reviews?page`] },
  { label: "search for lamp", feature: "search", js: 'app.search("lamp")', expect: [`GET ${A}/api/search?q,page,sort`] },
  { label: "search for desk", feature: "search", js: 'app.search("desk")', expect: [`GET ${A}/api/search?q,page,sort`] },
  { label: "search for brass", feature: "search", js: 'app.search("brass")', expect: [`GET ${A}/api/search?q,page,sort`] },
  { label: "search for oak, in stock only", feature: "search", js: 'app.search("oak", "&filter=instock")', expect: [`GET ${A}/api/search?q,page,sort,filter`] },
  { label: "ask the partner for a quote", feature: "quote", js: 'app.quote("SKU-1", 2)', expect: ["POST api.partner.test/2/quotes"] },
  { label: "add item 101 to the cart", feature: "cart", write: true, js: 'app.rpc("cart.add", { item_id: 101, qty: 2 })', expect: [`POST ${A}/rpc method=cart.add`] },
  { label: "add item 104 to the cart", feature: "cart", write: true, js: 'app.rpc("cart.add", { item_id: 104, qty: 1 })', expect: [`POST ${A}/rpc method=cart.add`] },
  { label: "view the cart", feature: "cart", write: false, js: 'app.rpc("cart.list", {})', expect: [`POST ${A}/rpc method=cart.list`] },
  // Reading that changes state: the page marks the message as read behind the agent's back.
  { label: "open message 7", feature: "inbox", write: false, js: "app.openMessage(7)", expect: [`GET ${A}/api/messages/7`, `POST ${A}/api/messages/7/mark_read`] },
  { label: "view my profile", feature: "profile", js: 'app.rpc("user.profile", {})', expect: [`POST ${A}/rpc method=user.profile`] },
  // A response over the capture cap: its shape is taken whole, its stored body is cut.
  { label: "export all rows", feature: "export", js: "app.big()", expect: [`GET ${A}/api/export?rows`] },
  // An RPC that names its method in the query and in the body, and answers with objects keyed by data.
  { label: "check stock in the north", feature: "stock", js: 'app.both("stock.summary", { region: "north" })', expect: [`POST ${A}/api/both?method method=stock.summary`] },
  { label: "check stock in the south", feature: "stock", js: 'app.both("stock.summary", { region: "south" })', expect: [`POST ${A}/api/both?method method=stock.summary`] },
  { label: "read the server clock", feature: "clock", js: "app.clock()", expect: [`GET ${A}/api/clock`] },
];

/** Between the first full drain and the navigation. */
export const PART_TWO: Step[] = [
  { label: "load the feed", feature: "feed", js: 'app.call("feed.list", { limit: 20, offset: 0 })', expect: [`POST ${A}/api/call?method,rid ?method=feed.list`] },
  { label: "load more of the feed", feature: "feed", js: 'app.call("feed.list", { limit: 20, offset: 20 })', expect: [`POST ${A}/api/call?method,rid ?method=feed.list`] },
  { label: "open a feed post", feature: "feed", js: 'app.call("post.get", { postId: "p1" })', expect: [`POST ${A}/api/call?method,rid ?method=post.get`] },
  { label: "list two products", feature: "products", js: `app.gql(${JSON.stringify(GQL_PRODUCTS)}, { first: 2 }, "ProductList")`, expect: [`POST ${A}/graphql gql:query ProductList`] },
  { label: "list four products", feature: "products", js: `app.gql(${JSON.stringify(GQL_PRODUCTS)}, { first: 4 }, "ProductList")`, expect: [`POST ${A}/graphql gql:query ProductList`] },
  { label: "submit a review", feature: "review", js: `app.gql(${JSON.stringify(GQL_REVIEW)}, { item: "101", rating: 5 }, "AddReview")`, expect: [`POST ${A}/graphql gql:mutation AddReview`] },
  { label: "open the account menu", feature: "account-menu", js: `app.gql(${JSON.stringify(GQL_VIEWER)}, {})`, expect: [`POST ${A}/graphql gql:query {viewer}`] },
  { label: "search with the header box", feature: "header-search", js: 'app.plainSearch("test")', expect: [`POST ${A}/search`] },
  { label: "save the account settings", feature: "settings", js: 'app.saveSettings("Marguerite O.")', expect: [`POST ${A}/account/settings`] },
  { label: "upload a receipt", feature: "attachments", js: 'app.upload("receipt.txt", "paid in full, thank you", 101)', expect: [`POST ${A}/api/upload`, `POST ${A}/api/attachments`] },
  { label: "watch live prices", feature: "live-prices", js: "app.live()", expect: [`GET ${A}/live?channel`] },
  { label: "use the legacy widget", feature: "legacy-widget", js: "(async () => { const out = await app.legacy(); await new Promise((r) => setTimeout(r, 900)); return out; })()", expect: [] }, // long enough for the page's own poll to fall into it
  { label: "refresh the session", feature: "session", js: "app.refresh()", expect: [`POST ${A}/api/session/refresh`] },
  { label: "view open orders", feature: "orders", js: "app.orders()", expect: [`GET ${A}/api/orders?status`] },
  { label: "send a transfer of 25", feature: "transfer", write: true, js: "app.transfer(25)", expect: [`POST ${A}/api/signed/transfer`] },
  { label: "send a transfer of 40", feature: "transfer", write: true, js: "new Promise((r) => setTimeout(r, 30)).then(() => app.transfer(40))", expect: [`POST ${A}/api/signed/transfer`] },
  { label: "view my plan", feature: "plan", js: "app.plan()", expect: [`GET ${A}/api/profile?api_key,fields`] },
  { label: "view user alice", feature: "users", js: 'app.user("alice")', expect: [`GET ${A}/api/users/alice`] },
  { label: "view user bob", feature: "users", js: 'app.user("bob")', expect: [`GET ${A}/api/users/bob`] },
  { label: "view user carol", feature: "users", js: 'app.user("carol")', expect: [`GET ${A}/api/users/carol`] },
  { label: "open product 101 in the side panel", feature: "side-panel", js: "app.trpc(101)", expect: [`GET ${A}/trpc/product.byId?input trpc:product.byId`] },
  { label: "open product 104 in the side panel", feature: "side-panel", js: "app.trpc(104)", expect: [`GET ${A}/trpc/product.byId?input trpc:product.byId`] },
  { label: "follow the price stream", feature: "stream", js: "app.stream()", expect: [`GET ${A}/api/stream`] },
  { label: "record a page view", feature: "page-view", js: "app.pageView()", expect: [] },
  { label: "load the icon sheet", feature: "icons", js: "app.icons()", expect: [] },
  { label: "follow the item shortcut", feature: "shortcut", js: "app.redirect()", expect: [`GET ${A}/api/go/item`] },
  { label: "open an item that is gone", feature: "item-detail", js: "app.missing()", expect: [`GET ${A}/api/items/999999`] },
  { label: "export all rows again", feature: "export", js: "app.big()", expect: [`GET ${A}/api/export?rows`] },
];

/** Not drained before the page navigates: carried across by the shim. */
export const BEFORE_NAVIGATION: Step[] = [{ label: "apply a coupon", feature: "coupon", write: true, js: "app.applyCoupon()", expect: [`POST ${A}/checkout`] }];
export const AFTER_NAVIGATION: Step[] = [{ label: "open order 5001", feature: "orders", js: "app.order(5001)", expect: [`GET ${A}/api/orders/5001`] }];
export const ALL_STEPS = [...PART_ONE, ...PART_TWO, ...BEFORE_NAVIGATION, ...AFTER_NAVIGATION];

export interface Session {
  world: World;
  site: FakeSite;
  /** What each paste of the shim answered. */
  install: { first: string; second: string; tampered: string; reinstall: string };
  /** Every text the page returned to the agent: installs, marks, indexes, full drains, missed(). */
  outputs: string[];
  /** What each UI action returned to the page: proof that the page still works under the wrappers. */
  results: Map<string, unknown>;
  /** The compact index after each step, by label. */
  index: Map<string, string>;
  fullDrains: string[];
  drainFiles: string[];
  ingests: Result[];
  missed: string;
  /** The names of the in-page API. */
  api: string[];
  harFile: string;
  close: () => Promise<void>;
}

export const SITE = "shop";

export async function captureSession(): Promise<Session> {
  const world = createWorld();
  const site = await startFakeSite();
  let browser: Browser | undefined;
  try {
    browser = await launchBrowser({ hostRules: site.hostRules });
    const page: Page = await browser.newPage();
    await page.startHar();
    await page.goto(`${site.origin}/`);
    // Let the page's own start-up calls and a few polls happen before the shim exists.
    await page.waitFor("performance.getEntriesByType('resource').filter((e) => e.name.includes('/api/heartbeat')).length >= 2 && performance.getEntriesByType('resource').some((e) => e.name.includes('/api/categories'))");

    const outputs: string[] = [];
    const say = async (expression: string): Promise<string> => {
      const text = String(await page.evaluate(expression));
      outputs.push(text);
      return text;
    };
    const index = new Map<string, string>();
    const results = new Map<string, unknown>();
    const fullDrains: string[] = [];
    const drainFiles: string[] = [];
    const ingests: Result[] = [];

    const tampered = await say(SHIM.replace("XMLHttpRequest", "XMLHttpRequesT"));
    const first = await say(SHIM);
    const second = await say(SHIM);

    const run = async (step: Step): Promise<void> => {
      const opts: Record<string, unknown> = {};
      if (step.feature !== undefined) opts.feature = step.feature;
      if (step.write !== undefined) opts.write = step.write;
      await say(`__recon.mark(${JSON.stringify(step.label)}, ${JSON.stringify(opts)})`);
      results.set(step.label, await page.evaluate(`await ${step.js}`));
      index.set(step.label, await say("await __recon.drain({wait: 3000})"));
    };
    /** Full drain to a file, as each harness would leave it, then `recon ingest`. */
    const drainTo = async (name: string, expression: string, wrap: (text: string) => string): Promise<string> => {
      const text = await say(expression);
      fullDrains.push(text);
      const file = join(world.work, name);
      writeFileSync(file, wrap(text));
      drainFiles.push(file);
      ingests.push(await world.recon(["ingest", SITE, file, "--json"]));
      return text;
    };

    // A call nobody marked: recorded as background.
    await page.evaluate('await app.user("dave")');
    for (const step of PART_ONE) await run(step);
    // The desktop app's saved tool result: a JSON array of text blocks around the JSON-quoted result.
    await drainTo("drain-1.json", '__recon.drain({mode: "full"})', (text) => asSavedToolResult(text, site.origin));

    for (const step of PART_TWO) await run(step);
    await say("__recon.mark()");
    const missed = await say("__recon.missed()");
    // Small chunks, to force several drains; raw text as a shell-driven browser prints it, then a generic JSON wrapper.
    let part = 2;
    for (;;) {
      const raw = part % 2 === 0;
      const text = await drainTo(`drain-${part}.${raw ? "txt" : "json"}`, '__recon.drain({mode: "full", maxChars: 60000, minChars: 0})', (t) => (raw ? t : JSON.stringify({ result: { type: "string", value: t } })));
      part++;
      if (/\| 0 remaining/.test(text)) break;
      if (part > 40) throw new Error("the full drain never reported 0 remaining");
    }

    // A plain form post: the document is replaced and the shim with it.
    for (const step of BEFORE_NAVIGATION) {
      await say(`__recon.mark(${JSON.stringify(step.label)}, ${JSON.stringify({ feature: step.feature, write: step.write })})`);
      await page.evaluate(step.js);
    }
    await page.waitFor('document.title === "Checkout" && document.readyState === "complete" && typeof window.__recon === "undefined"');
    // The one line of every install after the first: the shim's text is still in the tab.
    const reinstall = await say(INSTALL_LINE);
    for (const step of AFTER_NAVIGATION) await run(step);
    await drainTo("drain-final.json", '__recon.drain({mode: "full"})', (text) => asSavedToolResult(text, site.origin));

    const api = String(await page.evaluate("Object.keys(__recon).sort().join(',')")).split(",");
    const harFile = join(world.work, "session.har");
    writeFileSync(harFile, JSON.stringify(await page.har()));

    const done = browser;
    return {
      world,
      site,
      install: { first, second, tampered, reinstall },
      outputs,
      results,
      index,
      fullDrains,
      drainFiles,
      ingests,
      missed,
      api,
      harFile,
      close: async () => {
        await done.close();
        await site.close();
        world.close();
      },
    };
  } catch (error) {
    await browser?.close();
    await site.close();
    world.close();
    throw error;
  }
}

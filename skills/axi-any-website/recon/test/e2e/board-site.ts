/**
 * A second fake site, for what the first one does not have: a page under a
 * strict Content Security Policy (a fresh nonce on every response), data inside
 * the document itself (a script variable, a `JSON.parse` of a string, a JSON
 * script tag, a JSON attribute, and a JavaScript literal that is not JSON),
 * start-up requests sent through a `fetch` reference the page saved (so a
 * recorder installed later never sees them), actions that read, write, or
 * write behind a neutral name, a feed whose items show states, and links that
 * start downloads on the same origin, through a redirect, and on another host.
 *
 * The policy of the page is chosen by `?csp=`: `strict` (the default: a nonce
 * and `strict-dynamic`, no eval, requests to the own origin only), `locked`
 * (the nonce alone: a script runs only when it carries the nonce), `closed`
 * (scripts and requests of the own origin only, no nonce, no eval: the page's
 * inline data is blocked with it), `eval` (scripts of other origins blocked,
 * fetch and eval allowed) and `none`.
 */
import { randomBytes } from "node:crypto";
import { createServer, type IncomingMessage, type ServerResponse } from "node:http";
import type { AddressInfo } from "node:net";
import type { Duplex } from "node:stream";

export const BOARD_HOSTS = { app: "board.test", files: "files.board.test" } as const;

/** Content of the site: in the ledger as it is, never in a fixture, a packet's fixture commands or a test's expectations of shape. */
export const BOARD_CONTENT = {
  userName: "Ottoline Brakspear",
  userId: "u_81k2m9x4q7",
  otherId: "u_55p0d3r8t1",
  boardTitle: "Thursday Reading Circle",
  subjects: ["Chapter nine is confusing", "Where is the reading list", "Room change next week"],
  labelKeys: ["lb_7f3a9c2e41d8", "lb_0b1d4e6f92a3"],
  fileName: "attendance-autumn.csv",
  token: "bt_4f8a1c6e9d2b7a3f5e0c",
} as const;

export interface BoardSeen {
  host: string;
  method: string;
  path: string;
  body: string;
  headers: Record<string, string>;
}

export interface BoardSite {
  port: number;
  origin: string;
  files: string;
  hostRules: string;
  seen: BoardSeen[];
  /** The documents served for `/`, as sent. */
  documents: string[];
  state: { unread: number; drafts: number; starred: string[] };
  close: () => Promise<void>;
}

const esc = (text: string): string => text.replace(/&/g, "&amp;").replace(/"/g, "&quot;").replace(/</g, "&lt;");

function boot(): Record<string, unknown> {
  const [a, b] = BOARD_CONTENT.labelKeys;
  return {
    user: { id: BOARD_CONTENT.userId, name: BOARD_CONTENT.userName, role: "member" },
    board: { id: "b-1", title: BOARD_CONTENT.boardTitle, unread: 3 },
    labels: { [a]: { name: "exam", color: "red" }, [b]: { name: "homework", color: "blue" } },
    token: BOARD_CONTENT.token,
  };
}

function boardPage(site: { port: number }, nonce: string): string {
  const [s1, s2, s3] = BOARD_CONTENT.subjects;
  const n = nonce ? ` nonce="${nonce}"` : "";
  const data = { props: { pageProps: { posts: [{ id: "p-1", subject: s1, unread: true }, { id: "p-2", subject: s2, unread: false }], cursor: null } }, buildId: "x9k2" };
  const settings = JSON.stringify({ theme: "dark", folders: ["hw1", "exam"], owner: BOARD_CONTENT.userName });
  return `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<title>Board</title>
<script${n}>window.__BOOT__ = ${JSON.stringify(boot())};
var SETTINGS = JSON.parse(${JSON.stringify(settings)});
var CONFIG = {apiBase: "/api", flags: {beta: true, owner: '${BOARD_CONTENT.userName}'}, build: 'r1024'};</script>
<script id="__DATA__" type="application/json"${n}>${JSON.stringify(data)}</script>
<script type="application/json"${n}>{"tour":{"step":2,"owner":${JSON.stringify(BOARD_CONTENT.userName)}}}</script>
<script type="application/json" data-target="app.embedded"${n}>{"payload":{"board":${JSON.stringify(BOARD_CONTENT.boardTitle)},"count":3}}</script>
<script src="/assets/app.4f2a.js"${n}></script>
</head>
<body>
<div id="app" data-page="${esc(JSON.stringify({ component: "Board", props: { count: 3, owner: BOARD_CONTENT.userName } }))}">
<h1>Board</h1>
<h2>Feed</h2>
<ul id="feed">
  <li class="post unread" data-id="p-1"><span class="subject">${s1}</span> <span class="meta">2 answers</span></li>
  <li class="post pinned" data-id="p-2"><span class="subject">${s2}</span> <span class="meta">0 answers</span></li>
  <li class="post" data-id="p-3" aria-selected="true"><span class="subject">${s3}</span> <span class="meta">5 answers</span></li>
</ul>
<h2>Members</h2>
<table id="members">
  <tr><th>Name</th><th>Role</th></tr>
  <tr><td>${BOARD_CONTENT.userName}</td><td>member</td></tr>
  <tr class="is-disabled"><td>Guest</td><td>reader</td></tr>
</table>
<div id="cards"><div class="card card--selected">Folder hw1</div><div class="card">Folder exam</div><div class="card">Folder misc</div></div>
<p id="hidden-note" style="display:none">not shown to anyone</p>
<p><a id="dl" href="/files/a1/report.csv" download>Report</a> <a id="att" href="/files/go/7">Latest export</a> <a id="ext" href="http://${BOARD_HOSTS.files}:${site.port}/f/k3/notes.pdf" download>Notes</a> <a id="thread" href="/thread/t-1">Thread</a></p>
</div>
<script${n}>
// A bundled HTTP client keeps its own reference to fetch: a recorder installed later never sees these calls.
const http = window.fetch.bind(window);
const call = (method, params) => http("/api/rpc?method=" + method, { method: "POST", headers: { "content-type": "application/json", "x-board-token": window.__BOOT__.token }, body: JSON.stringify({ method, params }) }).then((r) => r.json());
// The page's actions go through XMLHttpRequest.
const xhr = (method, url, body) => new Promise((resolve, reject) => {
  const x = new XMLHttpRequest();
  x.open(method, url);
  if (body !== undefined) x.setRequestHeader("content-type", "application/json");
  x.setRequestHeader("x-board-token", window.__BOOT__.token);
  x.onload = () => resolve(JSON.parse(x.responseText || "null"));
  x.onerror = reject;
  x.send(body === undefined ? null : JSON.stringify(body));
});
const rpc = (method, params) => xhr("POST", "/api/rpc?method=" + method, { method, params });
window.board = {
  refresh: () => rpc("feed.list", { board: "b-1", limit: 20 }),
  open: (id) => rpc("post.get", { id }),
  star: (id) => xhr("POST", "/api/posts/" + id + "/star", {}),
  saveDraft: (text) => rpc("draft.update", { text }),
  unread: () => xhr("GET", "/api/unread"),
  markAll: async () => { await rpc("feed.touch", { board: "b-1" }); return window.board.unread(); },
  noisy: () => navigator.sendBeacon("/api/telemetry", JSON.stringify({ event: "view" })),
  legacy: () => http("/api/me").then((r) => r.json()),
  nothing: () => Promise.resolve(3),
};
// Start-up: sent once per load, through the saved reference.
window.started = Promise.all([call("board.bootstrap", { board: "b-1" }), call("feed.list", { board: "b-1", limit: 20 }), http("/api/unread").then((r) => r.json())]);
</script>
</body>
</html>`;
}

const threadPage = (nonce: string): string => `<!doctype html>
<html lang="en"><head><meta charset="utf-8"><title>Thread</title></head>
<body><h1>Thread</h1><p id="body">A thread.</p>
<script nonce="${nonce}">window.thread = { load: () => fetch("/api/thread/t-1").then((r) => r.json()) };</script>
</body></html>`;

function readBody(req: IncomingMessage): Promise<string> {
  return new Promise((resolve, reject) => {
    const chunks: Buffer[] = [];
    req.on("data", (c: Buffer) => chunks.push(c));
    req.on("end", () => resolve(Buffer.concat(chunks).toString("utf8")));
    req.on("error", reject);
  });
}

export async function startBoardSite(): Promise<BoardSite> {
  const seen: BoardSeen[] = [];
  const documents: string[] = [];
  const sockets = new Set<Duplex>();
  const state = { unread: 3, drafts: 0, starred: [] as string[] };
  let port = 0;
  const base = (host: string): string => `http://${host}:${port}`;

  const handle = async (req: IncomingMessage, res: ServerResponse): Promise<void> => {
    const host = (req.headers.host ?? "").replace(/:\d+$/, "");
    const url = new URL(req.url ?? "/", `http://${req.headers.host}`);
    const path = url.pathname;
    const method = req.method ?? "GET";
    const text = method === "GET" || method === "HEAD" ? "" : await readBody(req);
    seen.push({ host, method, path: `${path}${url.search}`, body: text, headers: Object.fromEntries(Object.entries(req.headers).map(([k, v]) => [k, String(v)])) });
    const json = (status: number, body: unknown): void => {
      res.writeHead(status, { "content-type": "application/json; charset=utf-8", "cache-control": "no-store" });
      res.end(JSON.stringify(body));
    };

    if (host === BOARD_HOSTS.files) {
      // Another origin, and it does not allow the page to read it.
      res.writeHead(200, { "content-type": "application/pdf", "content-disposition": 'attachment; filename="notes.pdf"', "content-length": "9" });
      res.end(method === "HEAD" ? undefined : "%PDF-1.4\n");
      return;
    }
    if (host !== BOARD_HOSTS.app) return json(421, { error: `unknown host ${host}` });

    if (method === "GET" && (path === "/" || path === "/thread/t-1")) {
      const mode = url.searchParams.get("csp") ?? "strict";
      const nonce = mode === "strict" || mode === "locked" ? randomBytes(12).toString("base64url") : "";
      const policy = nonce ? `default-src 'self'; script-src 'nonce-${nonce}'${mode === "strict" ? " 'strict-dynamic'" : ""}; connect-src 'self'; style-src 'self' 'unsafe-inline'; frame-src 'self'` : mode === "eval" ? "script-src 'self' 'unsafe-inline' 'unsafe-eval'; connect-src *" : mode === "closed" ? "default-src 'self'; script-src 'self'; connect-src 'self'" : "";
      const page = path === "/" ? boardPage({ port }, nonce) : threadPage(nonce);
      if (path === "/") documents.push(page);
      res.writeHead(200, { "content-type": "text/html; charset=utf-8", "cache-control": "no-store", ...(policy ? { "content-security-policy": policy } : {}) });
      res.end(page);
      return;
    }
    if (path === "/assets/app.4f2a.js") {
      res.writeHead(200, { "content-type": "text/javascript" });
      res.end("window.assetLoaded = true;");
      return;
    }
    if (path === "/favicon.ico" || path === "/api/telemetry") {
      res.writeHead(204);
      res.end();
      return;
    }
    if (path === "/files/go/7") {
      res.writeHead(302, { location: "/files/a1/report.csv" });
      res.end();
      return;
    }
    if (path === "/files/a1/report.csv") {
      const csv = "name,present\nrow,1\n";
      res.writeHead(200, { "content-type": "text/csv; charset=utf-8", "content-disposition": `attachment; filename="${BOARD_CONTENT.fileName}"`, "content-length": String(csv.length) });
      res.end(method === "HEAD" ? undefined : csv);
      return;
    }
    if (method === "POST" && path === "/api/rpc") {
      let b: { method?: string; params?: Record<string, unknown> } = {};
      try {
        b = JSON.parse(text);
      } catch {
        // Answered as an unknown method.
      }
      if (b.method !== url.searchParams.get("method")) return json(400, { error: "method mismatch" });
      const [s1, s2, s3] = BOARD_CONTENT.subjects;
      if (b.method === "feed.list") {
        return json(200, { result: { feed: [{ id: "p-1", subject: s1, unread: state.unread > 0, pinned: false, tags: ["exam"] }, { id: "p-2", subject: s2, unread: false, pinned: true, tags: [] }, { id: "p-3", subject: s3, unread: false, pinned: false, tags: ["room"], answer: { by: BOARD_CONTENT.userName } }], unread: state.unread } });
      }
      if (b.method === "post.get") return json(200, { result: { id: b.params?.id, subject: s1, body: "<p>See the notes.</p>", history: [{ by: BOARD_CONTENT.userName, at: "2026-10-01T10:00:00Z" }] } });
      if (b.method === "board.bootstrap") {
        return json(200, { result: { board: { id: "b-1", title: BOARD_CONTENT.boardTitle }, members: { [BOARD_CONTENT.userId]: { name: BOARD_CONTENT.userName, role: "member" }, [BOARD_CONTENT.otherId]: { name: "Guest", role: "reader" } } } });
      }
      if (b.method === "draft.update") return json(200, { result: { saved: true, rev: ++state.drafts } });
      if (b.method === "feed.touch") {
        // A neutral name that writes: every post is marked read.
        state.unread = 0;
        return json(200, { result: { ok: true } });
      }
      return json(400, { error: "unknown method" });
    }
    if (method === "GET" && path === "/api/unread") return json(200, { unread: state.unread });
    if (method === "GET" && path === "/api/me") return json(200, { id: BOARD_CONTENT.userId, name: BOARD_CONTENT.userName });
    if (method === "GET" && path === "/api/thread/t-1") return json(200, { id: "t-1", posts: 2 });
    const star = /^\/api\/posts\/([a-z0-9-]+)\/star$/.exec(path);
    if (method === "POST" && star) {
      state.starred.push(star[1] as string);
      return json(200, { ok: true, starred: true });
    }
    return json(404, { error: "not found" });
  };

  const server = createServer((req, res) => {
    handle(req, res).catch((error) => {
      if (!res.headersSent) res.writeHead(500, { "content-type": "text/plain" });
      res.end(String(error));
    });
  });
  server.on("connection", (socket) => {
    sockets.add(socket);
    socket.on("close", () => sockets.delete(socket));
  });
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  port = (server.address() as AddressInfo).port;
  return {
    port,
    origin: base(BOARD_HOSTS.app),
    files: base(BOARD_HOSTS.files),
    hostRules: Object.values(BOARD_HOSTS)
      .map((h) => `MAP ${h} 127.0.0.1`)
      .join(", "),
    seen,
    documents,
    state,
    close: () =>
      new Promise<void>((resolve) => {
        for (const socket of sockets) socket.destroy();
        server.close(() => resolve());
      }),
  };
}

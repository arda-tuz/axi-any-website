import type { Fake } from "axi-site-kit/testing";

type Json = any;

export const PAGE = "0e0e1111-aaaa-4aaa-8aaa-000000000001";
export const TABLE = "0e0e1111-aaaa-4aaa-8aaa-000000000002";
export const SOURCE = "0e0e1111-aaaa-4aaa-8aaa-000000000003";

export interface Imports {
  /** Uploaded files by the address the site gave for them. */
  stored: Record<string, { type: string; bytes: Buffer }>;
  tasks: Record<string, { page: string; request: Json; event: string; asked: number }>;
  blocks: Record<string, Json>;
  /** Answers "in_progress" so many times before a task ends. */
  slow: number;
}

/** A workspace with one page and one database, where an import really needs its file uploaded first. */
export default function install(fake: Fake): Imports {
  let next = 0;
  const id = (): string => `0e0e2222-aaaa-4aaa-8aaa-${String(++next).padStart(12, "0")}`;
  const block = (own: string, title: string, more: Json = {}): Json => ({ id: own, type: "page", alive: true, properties: { title: [[title]] }, ...more });
  const world: Imports = {
    stored: {},
    tasks: {},
    slow: 1,
    blocks: {
      [PAGE]: block(PAGE, "Çalışma & <notlar>"),
      [TABLE]: { id: TABLE, type: "collection_view_page", collection_id: SOURCE, alive: true },
      [SOURCE]: { id: SOURCE, name: [["Meyveler"]] },
    },
  };
  fake.handle("records", ({ body }) => {
    const map: Json = { __version__: 3 };
    for (const { pointer } of (body as Json).requests) (map[pointer.table] ??= {})[pointer.id] = { spaceId: "s", value: world.blocks[pointer.id] ? { value: world.blocks[pointer.id], role: "editor" } : {} };
    return { body: { recordMap: map }, unchecked: true };
  });
  fake.handle("rest-import-page", ({ body }, fixture) => {
    const { parent, properties, markdown } = body as Json;
    const own = id();
    world.blocks[own] = block(own, properties?.title?.title[0].text.content ?? /^# (.*)$/m.exec(markdown)?.[1], { parent, markdown });
    return { body: { ...(fixture.response.body as Json), id: own } };
  });
  fake.handle("import-address", ({ body }, fixture) => {
    const { name, contentLength } = body as Json;
    const url = `https://s3.us-west-2.amazonaws.com/temporary/${++next}/${encodeURIComponent(name)}`;
    return { body: { ...(fixture.response.body as Json), url, signedPutUrl: `${url}?X-Amz-Signature=abc&x-id=PutObject`, signedToken: `token of ${url}`, putHeaders: [{ name: "Content-Length", value: String(contentLength) }, { name: "x-amz-tagging", value: "source=UserUpload" }] } };
  });
  fake.handle("import-bytes", (request) => {
    if (request.query["X-Amz-Signature"] !== "abc") return { status: 403, body: "<Error>SignatureDoesNotMatch</Error>" };
    world.stored[`https://s3.us-west-2.amazonaws.com${request.path}`] = { type: String(request.headers["content-type"]), bytes: request.raw };
    return { body: "" };
  });
  fake.handle("import-start", ({ body }) => {
    const { eventName, request } = (body as Json).task;
    const kept = Object.keys(world.stored).find((url) => decodeURIComponent(url) === decodeURIComponent(request.fileURL));
    if (!kept || request.signedToken !== `token of ${request.fileURL}`) return { status: 400, body: { errorId: "1", name: "ValidationError", message: "Invalid input." } };
    const task = `wf_${++next}`;
    const page = request.rootPageId ?? request.page?.id ?? (request.destination.type === "createPage" ? id() : (request.destination.block?.id ?? TABLE));
    if (!world.blocks[page]) world.blocks[page] = block(page, request.fileName.replace(/\.\w+$/, ""));
    world.tasks[task] = { page, request, event: eventName, asked: 0 };
    return { body: { type: "singleFile", taskId: task, singleFileImportResponse: { landingPageId: page } } };
  });
  fake.handle("import-state", ({ body }) => ({
    body: (body as Json).workflowExecutionIds.map((taskId: string) => {
      const task = world.tasks[taskId] as Imports["tasks"][string];
      const broken = /broken/.test(task.request.fileName);
      return { taskId, state: task.asked++ < world.slow ? "in_progress" : broken ? "failure" : "success", ...(broken ? { error: "The file is damaged." } : {}), source: "file", startedAt: 1, eventName: task.event, displayName: "", notionUserId: PAGE, status: { isComplete: true, status: { message: { id: "a", defaultMessage: "b", description: "c" } } } };
    }),
  }));
  fake.handle("import-clip", ({ body }, fixture) => ({ body: { ...(fixture.response.body as Json), createdBlockIds: (body as Json).items.map(() => id()) } }));
  return world;
}

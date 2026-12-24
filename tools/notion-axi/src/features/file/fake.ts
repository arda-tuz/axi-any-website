import { dict, dicts, list, str } from "axi-site-kit";
import type { Fake } from "axi-site-kit/testing";
import { args, desk, FILES, last, missing, newId, refusal, refused, STORE, type Desk } from "../block/fake.ts";

/** Files of a page, uploads on their way in, and the two stores that hand the bytes out. */
export default function install(fake: Fake): Desk {
  const world = desk(fake, "file");
  const { get, on, uploads, page, space } = world;
  // The page of the tests has a property that holds files, as a row of a database can.
  const property: string[] = ["deneme old.txt"];
  // The address itself is what opens a file here, not a session.
  if (fake.fixtures.some((one) => one.id === "file-store")) fake.allowAnonymous(["file-store"]);
  on("file-addresses", ({ body }) => ({
    body: {
      signedUrls: dicts(dict(body).urls).map((one) => {
        const [, id, ...name] = str(one.url).split(":");
        return `${fake.urls[FILES]}/f/f/${space}/${id}/${encodeURIComponent(name.join(":"))}?table=block&id=${str(dict(one.permissionRecord).id)}&spaceId=${space}&expirationTimestamp=1&signature=deneme&download=true&downloadName=${encodeURIComponent(str(one.downloadName))}`;
      }),
    },
  }));
  on("rest-uploads", ({ query }) => {
    if (!uploads.size && !query.status) return undefined;
    const rows = [...uploads.values()].reverse().filter((one) => !query.status || one.status === query.status);
    // An upload that waits has no size yet, and one in parts says how many came.
    return { body: { object: "list", results: rows, next_cursor: null, has_more: false, type: "file_upload", file_upload: {}, request_id: newId() }, unchecked: true };
  });
  on("rest-upload", (request) => {
    const one = uploads.get(last(request));
    return one ? { body: one, unchecked: true } : missing("file_upload", last(request));
  });
  on("rest-upload-complete", (request) => {
    const one = uploads.get(last(request, 2));
    if (!one) return missing("file_upload", last(request, 2));
    const parts = dict(one.number_of_parts);
    if (parts.sent !== parts.total) return refusal(400, "validation_error", `Expected ${str(parts.total)} parts, got ${str(parts.sent)}.`);
    one.status = "uploaded";
    return { body: one, unchecked: true };
  });
  const answer = (): Record<string, unknown> => ({ object: "page", id: page, properties: { "deneme files": { id: "f", type: "files", files: property.map((name) => ({ name, type: "file", file: { url: `${STORE}/${space}/x/${encodeURIComponent(name)}`, expiry_time: "2026-12-24T21:00:00.000Z" } })) } } });
  on("rest-page", (request) => (last(request) === page ? { body: { ...answer(), url: `https://app.notion.com/p/${page.replace(/-/g, "")}`, request_id: newId() }, unchecked: true } : undefined));
  for (const name of ["rest-page-update", "file-page-update"]) on(name, (request) => {
    const { cover, icon, properties } = dict(request.body);
    const format = ((get("block", page) as Record<string, unknown>).format ??= {}) as Record<string, unknown>;
    const stored = (one: unknown): string => `attachment:${newId()}:${str(uploads.get(str(dict(dict(one).file_upload).id))?.filename)}`;
    if (cover) format.page_cover = stored(cover);
    if (icon) format.page_icon = stored(icon);
    const wanted = dict(dict(properties)["deneme files"]).files;
    if (wanted) property.splice(0, property.length, ...dicts(wanted).map((one) => str(one.name)));
    return { body: { ...answer(), request_id: newId() }, unchecked: true };
  });
  on("mcp-file-content", (request) => {
    const reference = str(args(request).file);
    const block = get("block", /\/\/([0-9a-f-]+)\//.exec(reference)?.[1] ?? "");
    if (!block) return refused("Could not find the file.");
    const name = str(list(list(block.properties?.title)[0])[0]);
    const [mimeType, held] = /\.pdf$/.test(name) ? ["application/pdf", { blob: Buffer.from("%PDF-1.4").toString("base64") }] : /\.(png|jpe?g)$/.test(name) ? ["image/png", { blob: "iVBORw0KGgo=" }] : ["text/csv", { text: name.includes("long") ? "deneme line\n".repeat(900) : "a,b\n1,2\n" }];
    return { body: { result: { content: [{ type: "resource", resource: { uri: reference, mimeType, ...held } }] }, jsonrpc: "2.0", id: 1 }, unchecked: true };
  });
  on("mcp-attachment-text", (request) => (str(args(request).file_upload_id).startsWith("0e0e3621") ? undefined : refused("Could not find the file upload.")));
  return world;
}

import { randomUUID } from "node:crypto";
import { dict, list, str, type Dict } from "axi-site-kit";
import type { Fake } from "axi-site-kit/testing";
import { args, desk, FILES, last, newId, refused, said, type Desk } from "../block/fake.ts";

/** Folders of files, with the MCP server's own way of taking files in: each with a ticket. */
export default function install(fake: Fake): Desk {
  const world = desk(fake, "folder");
  const { get, make, on, space } = world;
  const tickets = new Map<string, Dict>();
  // The ticket of the file stands where every other request has the token.
  if (fake.fixtures.some((one) => one.id === "ticket-upload-send")) fake.allowAnonymous(["ticket-upload-send"]);
  on("folder-addresses", ({ body }) => ({ body: { signedUrls: (dict(body).urls as Dict[]).map((one) => `${fake.urls[FILES]}/f/f/${space}/${str(one.url).split(":")[1]}/${encodeURIComponent(str(one.downloadName))}?table=block&signature=deneme`) } }));
  on("mcp-folder-create", (request) => {
    const { title, parent } = args(request);
    const { page_id, folder_id } = dict(parent);
    const above = get("block", str(page_id ?? folder_id));
    if (!above) return refused("Could not find the parent.");
    const made = make("folder", str(above.id), { properties: { title: [[title]] } });
    // A folder of a page is not in its content, one inside a folder is.
    if (folder_id) above.content = [...list(above.content), made.id];
    return { body: { result: { content: [{ type: "text", text: "" }], structuredContent: { id: made.id, parent, url: `https://app.notion.com/p/${str(made.id).replace(/-/g, "")}` } }, jsonrpc: "2.0", id: 1 }, unchecked: true };
  });
  on("mcp-upload-create", (request) => {
    const { filename, content_type } = args(request);
    const [id, ticket] = [newId(), `Bearer deneme-${randomUUID()}`];
    tickets.set(id, { filename, ticket, status: "pending" });
    return said({ file_upload_id: id, filename, content_type: content_type ?? "application/octet-stream", upload_url: `https://api.notion.com/v1/mcp/file_uploads/${id}/send`, upload_method: "POST", upload_headers: { authorization: ticket }, upload_form_field: "file", expires_at: "2026-12-24T21:00:00.000Z" });
  });
  on("ticket-upload-send", (request) => {
    const one = tickets.get(last(request, 2));
    const form = request.raw.toString("latin1");
    if (!one || request.headers.authorization !== one.ticket || !/name="file"; filename="/.test(form)) return { status: 401, body: { error: "invalid ticket" }, unchecked: true };
    one.status = "uploaded";
    return { body: { file_upload_id: last(request, 2), filename: one.filename, content_type: "text/plain", content_length: request.raw.length, status: "uploaded", markdown_source: `file-upload://${last(request, 2)}`, suggested_markdown: "" } };
  });
  on("mcp-folder-update", (request) => {
    const { folder_id, command, file_upload_ids } = args(request);
    const folder = get("block", str(folder_id));
    if (folder?.type !== "folder") return refused("Could not find the folder.");
    const files = list(file_upload_ids).map((id) => tickets.get(str(id)));
    if (files.some((one) => one?.status !== "uploaded")) return refused("A file upload was not found or not finished.");
    folder.content = [...list(folder.content), ...files.map((one) => make("file", str(folder.id), { properties: { title: [[str(one?.filename)]], size: [["12 B"]], source: [[`attachment:${newId()}:${str(one?.filename)}`]] } }).id)];
    return said({ folder_id: folder.id, command, updated_item_count: files.length });
  });
  return world;
}

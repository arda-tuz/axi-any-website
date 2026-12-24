import { defineApi, upload } from "axi-site-kit";
import { site } from "../../site.ts";
import { internal, official } from "../../ways.ts";

export const operations = {
  "rest-import-page": official("POST", "/v1/pages", { requires: ["id:string"], summary: "a new page from markdown" }),
  "import-address": internal("getUploadSpaceFileUrl", { write: true, requires: ["url:string", "signedPutUrl:string"], summary: "an address to put a file at" }),
  "import-bytes": { ...upload("/{+path}", { method: "PUT", response: "text", summary: "the bytes of a file, to the address Notion gave for it" }), host: "storage" },
  "import-start": internal("enqueueImportTask", { write: true, requires: ["taskId:string"], summary: "have an uploaded file made into pages" }),
  "import-state": internal("getActiveImportTasks", { write: false, summary: "how far imports are" }),
  "import-done": internal("getCompletedImports", { write: false, requires: ["items[]"], summary: "the imports of the workspace that have ended" }),
  "import-clip": internal("addWebClipperURLs", { write: true, requires: ["createdBlockIds[]"], summary: "what the web clipper sends: a web page with its content as a new page" }),
};

export const api = defineApi(site, operations);

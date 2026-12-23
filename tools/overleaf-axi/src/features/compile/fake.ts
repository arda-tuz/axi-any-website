import type { Fake } from "axi-site-kit/testing";
import { deskOf, NOT_FOUND, refuse, segment, zip, type Overleaf } from "../../../test/e2e/overleaf.ts";

/** What a compile made, the ways between source and page, other formats. Compiling itself is in `overleaf.ts`. */
export default function install(fake: Fake): Overleaf {
  const { site, of } = deskOf(fake);
  fake.handle("output-text", (request) => {
    // /zone/<zone>/project/<p>/user/<u>/build/<b>/output/<file>
    const data = site.builds.get(segment(request, 8))?.files.get(segment(request, 10));
    return data ? { body: data, headers: { "content-type": request.path.endsWith(".pdf") ? "application/pdf" : "text/plain; charset=utf-8" }, unchecked: true } : NOT_FOUND;
  });
  of("output-zip", (_, request) => {
    const made = site.builds.get(segment(request, 6));
    return made ? { status: 200, body: zip([...made.files]) } : NOT_FOUND;
  });
  of("compile-stop", () => "OK");
  of("output-clear", () => "OK");
  const known = (query: Record<string, unknown>): boolean => site.builds.has(String(query.buildId)) && query.clsiserverid === "clsi-7";
  of("sync-code", (_, { query }) => (!known(query) ? refuse(400, { error: 'Validation error: Invalid buildId at "query.buildId"', statusCode: 400 }) : { pdf: Number(query.line) === 1 ? [] : [{ page: 2, h: 85.04, v: 92.96, width: 441.92, height: 36.26 }, { page: 2, h: 85.04, v: 92.96, width: 441.92, height: 36.26 }] }));
  of("sync-pdf", (_, { query }) => (!known(query) ? refuse(400, { error: 'Validation error: Invalid buildId at "query.buildId"', statusCode: 400 }) : { code: Number(query.page) > 3 ? [] : [{ file: "chapters/intro.tex", line: 2, column: -1 }] }));
  of("convert", (project, request) => ({ downloadUrl: `/project/${project.id}/download/conversion/job-1/${segment(request, 5)}/build/b-1/output/${request.path.endsWith("docx") ? "output.docx" : "output.zip"}?clsiserverid=clsi-7` }));
  fake.handle("converted-file", (request) => ({ body: `converted to ${segment(request, 6)}`, unchecked: true }));
  return site;
}

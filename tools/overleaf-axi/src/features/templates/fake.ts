import type { Fake } from "axi-site-kit/testing";
import { deskOf, NOT_FOUND, pdf, segment, type Json, type Overleaf } from "../../../test/e2e/overleaf.ts";

const card = (title: string, path: string, by: string, official: boolean): string => `<div class="gallery-thumbnail col-12"><a href="${path}"><div class="thumbnail"><img src="/x.png"></div><span class="caption-title">${title}</span>${official ? '<span class="badge"><span class="badge-content">Official</span></span>' : ""}</a><div class="caption"><p class="caption-description">For &amp; about papers</p><div class="author-name"><div>${by}</div></div></div></div>`;
const LIST = (link: string): string => `<!DOCTYPE html>${card("Conference Template", "/latex/templates/conference-template/abcdefghijkl", "The Society", true)}${card("Thesis &amp; Report", "/latex/templates/thesis/mnopqrstuvwx", "Ada Example", false)}<ul><li><a aria-label="Go to page 2" href="${link}/page/2">2</a></li><li><a href="${link}/page/7">7</a></li></ul>`;
/** One template, written as Overleaf's page writes it. */
const ITEM = `<!DOCTYPE html><div class="gallery-item-title"><h1 class="h2">Conference Template</h1><span><span class="badge" title="This template has been approved by the publisher"><span class="badge-content">Official</span></span></span></div>
<a class="btn" href="/project/new/template/12046?brandVariationId=64&amp;id=35224&amp;latexEngine=xelatex&amp;mainFile=paper.tex&amp;templateName=Conference+Template&amp;texImage=texlive-full%3A2026.1">Open as Template</a><a class="btn" href="/latex/templates/conference-template/abcdefghijkl.pdf" target="_blank" event-tracking="gallery-download-pdf">View PDF</a>
<div class="template-details-container"><div class="template-detail"><div><b>Author:</b></div><div>The Society</div></div><div class="template-detail"><div><b>Last Updated:</b></div><div><span data-timestamp-for-title="1572015083">7 years ago</span></div></div><div class="template-detail"><div><b>Abstract:</b></div><div class="gallery-abstract"><p>For papers of the conference.</p></div></div></div>
<a href="/gallery/tagged/conference-paper"><span class="badge badge-tag">Conference Paper</span></a><div id="modalViewSource"><pre><code>\\documentclass{society}\n% a &amp; b\n${"\\section{x}\n".repeat(200)}</code></pre></div>`;

export default function install(fake: Fake): Overleaf {
  const { site, on } = deskOf(fake);
  on("gallery-recent", () => LIST("/latex/templates/recent"));
  on("gallery-tag", (request) => (segment(request, 3) === "conference-paper" ? `${LIST("/gallery/tagged/conference-paper")}<h2>Related Tags</h2><a class="btn" href="/gallery/tagged/poster">Poster</a><a class="btn" href="/gallery/tagged/society">The Society</a>` : "<!DOCTYPE html><h1>Nothing</h1>"));
  on("gallery-item", (request) => (segment(request, 3) === "conference-template" ? ITEM : NOT_FOUND));
  on("template-pdf", () => ({ status: 200, body: pdf(["How it looks"]) }));
  on("template-use", (request) => {
    const { templateName, compiler, imageName } = request.body as Json;
    // A name that is taken gets a number.
    const name = [...site.projects.values()].some((one) => one.name === templateName) ? `${templateName} (1)` : templateName;
    const project = site.make(name, { "main.tex": "\\documentclass{society}\n" });
    Object.assign(project, { compiler, image: imageName });
    return { status: 302, headers: { location: `/project/${project.id}` }, body: "", unchecked: true };
  });
  return site;
}

import type { Fake } from "axi-site-kit/testing";
import { NOT_FOUND, overleafOf, segment, type Overleaf } from "../../../test/e2e/overleaf.ts";

const TABLES = `<!DOCTYPE html><html><body><nav>Menu</nav><main><div class="page-header"><h1>Tables</h1></div><div class="mw-content-ltr mw-parser-output" lang="en" dir="ltr"><p>There are <b>two</b> ways:
</p><div id="toc" class="toc"><h2 id="mw-toc-heading">Contents</h2><ul><li>1 Simple</li></ul>
</div><h2><span class="mw-headline" id="Simple">Simple tables</span><span class="mw-editsection"><span>[</span><a>edit</a><span>]</span></span></h2><p>Use <tt>tabular</tt>:</p><pre>\\begin{tabular}{c c}
 1 &amp; 2 \\\\
\\end{tabular}</pre><p><a href="https://www.overleaf.com/docs?snip=x">Open this example in Overleaf</a></p><h3>Lines</h3><p>Draw them with hline.</p><h2>Multi-page tables</h2><p>Use longtable.</p></div></main><footer>End</footer></body></html>`;
const SHARING = `> For the complete documentation index, see [llms.txt](https://docs.overleaf.com/llms.txt).\n\n# Sharing a project\n\n{% hint style="info" %}\nOnly the owner invites.\n{% endhint %}\n\n<figure><img src="x.png" alt="The Share button"></figure>\n\n## By e-mail\n\nPress **Share** &amp; type an address.\n\n## By link\n\nTurn the links on.\n\n---\n\n# Agent Instructions\n\nAsk the assistant instead.\n`;

/** The help on LaTeX (a wiki) and the help on the editor, which moved to a host of its own. */
export default function install(fake: Fake): Overleaf {
  fake.handle("learn-page", (request) => {
    const page = segment(request, 3);
    if (segment(request, 2) === "how-to" && page === "Sharing_a_project") return { status: 302, headers: { location: "https://docs.overleaf.com/collaborating/sharing" }, body: "", unchecked: true };
    return page === "Tables" ? { body: TABLES } : NOT_FOUND;
  });
  const docs = (request: { path: string }) => ({ body: request.path === "/collaborating/sharing.md" ? SHARING : /^\/(?:a\/b\/c|a\/b\/c\/d|a\/b\/c\/d\/e|a)\.md$/.test(request.path) ? `# Deep page\n\nAt ${request.path}\n` : "# Page Not Found\n\nNothing here.\n" });
  for (const id of ["docs-page", "docs-page-2", "docs-page-3", "docs-page-4", "docs-page-5"]) fake.handle(id, docs);
  return overleafOf(fake);
}

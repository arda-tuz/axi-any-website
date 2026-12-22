import { head, moves, view, type Command, type Output } from "axi-site-kit";
import { inClass } from "../../class-page.ts";
import { BIN, CLASS_FLAG, htmlText } from "../../piazza.ts";
import { api } from "./api.ts";
import { classPage, needStats } from "./classes.ts";

/**
 * instr-stats-report: "View Class Report" of the Statistics tab (Class At A Glance), the page
 * `/stats/report/<nid>`. No client code draws it, so the site serves it itself, and it sits behind the
 * same paid licence as the tab, which no class of this account has: its layout was never seen. The
 * command prints the page's text as the site sends it, line by line, and invents no structure.
 */
export const report: Command = {
  spec: {
    path: "instr-stats report",
    screen: "item",
    summary: "View Class Report (Statistics, Class At A Glance): the class report page, printed as its text (instructors; behind the paid statistics licence)",
    flags: [CLASS_FLAG],
    examples: [`${BIN} instr-stats report`, `${BIN} instr-stats report --class <id>`],
    notes: [
      "Two requests: the class page (kept 10 minutes: the licence and the role), then GET /stats/report/<id>; it changes nothing",
      "The report's layout was never seen (paid in every class this tool was built with): the text comes as the page has it",
    ],
  },
  run: async (parsed) => {
    const page = await classPage(parsed, false, "class-extra stats");
    needStats(page, parsed);
    const nid = page.nid;
    const html = String(await api.call("instr-stats-report", { path: { nid } }));
    const title = /<title[^>]*>([\s\S]*?)<\/title>/i.exec(html)?.[1]?.trim() ?? "";
    const body = /<body[^>]*>([\s\S]*)<\/body>/i.exec(html)?.[1] ?? html;
    const text = htmlText(body)
      .split("\n")
      .map((line) => line.trim())
      .filter(Boolean);
    const out: Output = head(view(`class report of class ${nid}`, "View Class Report, as the page's text"), { page: `https://piazza.com/stats/report/${nid}` });
    if (title) out.title = title;
    out.text = text.length ? text : "the page has no text";
    return { ...out, ...moves([{ action: "go back to the Statistics tab", command: `${BIN} instr-stats stats${inClass(parsed)}` }]) };
  },
};

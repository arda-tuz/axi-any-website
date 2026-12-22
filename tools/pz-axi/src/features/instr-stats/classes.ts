import { expectRequires, fail, type Parsed } from "axi-site-kit";
import { inClass, readClassPage, type ClassPage } from "../../class-page.ts";
import { BIN, classOf } from "../../piazza.ts";
import { site } from "../../site.ts";

/**
 * The class page as the commands of this group read it: `fresh` for a read whose answer must be the site's
 * now (the glance counts the unread posts of the feed the page carries), else the page the tool keeps for
 * 10 minutes (the Statistics tab reads only the licence, the role and the folders). A class where the
 * account is a student is refused with the student's command for the same page.
 */
export async function classPage(parsed: Parsed, fresh: boolean, studentCommand: string): Promise<ClassPage> {
  const page = await readClassPage(classOf(parsed).value, fresh);
  if (!page.instructor) {
    fail("FORBIDDEN", `the account is a student in class ${page.nid}: this is the instructors' view, which the page shows only to the class's instructors`, [`Run \`${BIN} ${studentCommand}${inClass(parsed)}\` for what a student sees there`]);
  }
  expectRequires(site, "class page: the class in window.USER.networks", page.network, ["course_number:string", "name:string", "status:string", "user_count:number", "licensing"]);
  if (fresh) expectRequires(site, "class page: window.USER.feed_prefetch", page.prefetch, ["feed[].is_new:boolean", "live"]);
  return page;
}

/** The page's Statistics tab without the licence: the notice it draws instead (instructors' wording). */
export const PAID_NOTICE =
  "You will need to upgrade to our paid version to access premium features, including class statistics. To learn more about upgrading click here (https://support.piazza.com/support/solutions/articles/48001161300-paid-model-for-piazza-q-a)";

/** Refuse a command of the Statistics tab in a class whose licence has no statistics, as the page refuses to draw it. */
export function needStats(page: ClassPage, parsed: Parsed): void {
  if (page.licensing.allow_stats === true) return;
  fail("FORBIDDEN", `class ${page.nid} has no statistics: they are a paid feature, and this class's licence does not include them. The page's Statistics tab shows only: "${PAID_NOTICE}"`, [
    `Run \`${BIN} instr-stats${inClass(parsed)}\` for Class at a Glance, which every class has`,
    `Run \`${BIN} instr-class settings${inClass(parsed)}\` for the class's Piazza License`,
  ]);
}

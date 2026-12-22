import { defineSkills } from "axi-site-kit";
import { api } from "./api.ts";

/**
 * What the two generated skills say about THIS site as a whole. Each feature group adds its own
 * part with a `skill.ts`; everything else in the skills (the command tables, the safety lines,
 * the rules every site CLI shares, the error table, the repair procedure) comes from the
 * commands and from the kit. After a change here or in a command: `npm run build:skills`.
 */
export default defineSkills({
  api,
  usage: {
    description:
      "Read and change what Piazza shows through the pz-axi CLI: a class's feed, posts with their answers and follow-ups, search, folders, resources, every file of a class in one list, a Markdown mirror of a class on disk, a post drawn as an HTML, PDF or PNG file, statistics, the account's classes and settings; write questions, notes, answers, follow-ups, polls and drafts. Use whenever a task involves Piazza or a course Q&A forum, even if the user only names the site.",
    rules: [
      "A class is its id, its address, its course number or its name, wherever `--class` is accepted; a number or name that two classes share lists both.",
      "Signing in: `__BIN__ auth --help` names every way. The first choice is `__BIN__ auth import --browser any`. `__BIN__ auth login` reads `PZ_AXI_EMAIL` and `PZ_AXI_PASSWORD` from the environment, or the two lines from stdin, keeps only the session and never the password: the user sets them, never ask for a password in a conversation.",
    ],
  },
  maintain: {
    files: [
      { fact: "How to add a feature, where live tests are allowed (which posts must stay unread, what is never sent), what breaks silently, and how to upgrade the kit: read it before any change that is more than a repair", file: "`docs/extending.md`" },
      { fact: "Which rows are never run live: `never live: <why>` in a row's evidence; `live-check` and `words` refuse them", file: "`src/features/<group>/parity.md`, `docs/scope.md`" },
      { fact: "Opening a post without changing its unread mark (`openPost`), the feed with its marks, the names behind ids", file: "`src/post.ts`, `src/feed.ts`, `src/names.ts`, `src/known.ts`" },
      { fact: "What a browser shows around a screen: page addresses, the tabs of the class page, the course page and Manage Class, and the place of an item in the list it was opened from", file: "`src/around.ts`" },
      { fact: "Stored text as output: `<md>` blocks, formulas, links to files; the HTML itself is the kit's `htmlText`", file: "`src/render.ts`" },
      { fact: "Text on its way to the site (what the site would drop is escaped), uploads, the three editors", file: "`src/compose.ts`, `src/text.ts`" },
      { fact: "Data inside the class page, Manage Class and the course page, and the partial save of class settings", file: "`src/class-page.ts`, `src/manage-class.ts`, `src/course-page.ts`" },
      { fact: "Signing in with the site's own form", file: "`src/sign-in.ts`" },
    ],
    facts: [
      { fact: "`content.get` marks a post read, and an updated post cannot get its mark back; an inactive class refuses `content.mark_unread`, so a command does not open such a post there", reliesOn: "`openPost` in `src/post.ts`" },
      { fact: "The site takes `<` before a letter for a tag and drops it when it does not know it (`List<String>` arrives as `List`); `&lt;` arrives whole", reliesOn: "`src/compose.ts`" },
      { fact: "Every API call is a POST to `/logic/api?method=<name>` with `{method, params}`; failures come back with HTTP 200 and a sentence in `error`", reliesOn: "`piazzaRpc` in `src/api.ts`, `errorOf` in `src/site.ts`" },
      { fact: "A call without the `piazza_session` cookie or the `csrf-token` header is answered `Request not valid`; a page without the cookie redirects to `/`", reliesOn: "`signedOut` and `tokenRejected` in `src/site.ts`" },
      { fact: "The csrf token is the `csrf_token` meta tag of any signed-in page (`/account_settings` is read)", reliesOn: "`session.tokens.csrf` in `src/site.ts`" },
      { fact: "After about 60 posts read in a short time the site answers `Sorry, too fast -- please wait a second and try again` with HTTP 200; a read waits and asks again", reliesOn: "`errorOf` in `src/site.ts`, `patiently` in `src/post.ts`" },
      { fact: "The sign-in form is `POST /class` with the fields of the page `/account/login`; a sign-in that wants anything else is told as needing a browser", reliesOn: "`src/sign-in.ts`" },
    ],
  },
});

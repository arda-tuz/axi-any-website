import { defineGroupSkill } from "axi-site-kit";

/** What the two generated skills say about the instr-qa-settings group. */
export default defineGroupSkill({
  start: ["instr-qa-settings show"],
  sections: [
    {
      heading: "Customize Q&A: the class-wide Q&A settings (instructors)",
      body: [
        "`__BIN__ instr-qa-settings` (`instr-qa-settings show`) is Customize Q&A of a class the account teaches: every setting in the page's order, Enabled, Disabled or its value, what it means in the page's words, and the command that changes it. As on the page, an option of a switch that is off is not listed (`not_shown` says which and why), nor Posting Anonymously for a class without anonymous posts, nor AI Summaries when the school turned them off. One request; it changes nothing.",
        "Each setting is saved on its own, for the whole class: `anonymity`, `private-posts`, `private-default`, `private-only`, `syntax`, `code-runner`, `student-polls`, `copy-paste`, `tagging`, `student-tagging`, `student-edit`, `duplicates`, `followup-resolve`, `reading-list`, `followup-summaries`, `folder-summaries` take `on` or `off`; `code-language <language>`, `summary-language <language>` and `timer on [--length 30m|2h|4h|8h|24h] [--default on|off]` / `timer off` take their values. Each reads the class, sends only the keys that change, reads the class again and prints before and after; the same state is a no-op; its help names the command that puts the old state back. `--dry-run` reads the class too and prints the exact save.",
        "What the page couples, the commands couple: `private-posts off` also clears Private Posts as Default and Only Allow Private Posts; `private-only` (either way) also checks Private Posts as Default. An option is refused while the page hides it (`private-default` while Private Posts is off or Only Allow Private Posts is on, `student-tagging` while tagging is off, `code-language` while Runnable Code Snippets is off).",
      ].join("\n\n"),
    },
  ],
  files: [{ fact: "Customize Q&A: the Q&A settings view and one save per setting; the page and the partial save are `src/manage-class.ts`", file: "`src/features/instr-qa-settings/`" }],
  facts: [
    { fact: "Every Q&A setting is in window.USER of Manage Class (`/configure-classes/<nid>`): `anonymity` and `private_posts` of the class entry, the rest in its `config` (some sent at the top level and read back from `config`)", reliesOn: "class-manage" },
    { fact: "network.update merges `config` key by key, so one Q&A setting is saved by sending `{id, config: {<key>: <value>}}` (or its top-level key) alone; the whole `config.timer` object is replaced, `{}` turns the timer off", reliesOn: "class-update" },
  ],
});

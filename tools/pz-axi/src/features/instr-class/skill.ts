import { defineGroupSkill } from "axi-site-kit";

/** What the two generated skills say about the instr-class group. */
export default defineGroupSkill({
  start: ["instr-class manage", "instr-class settings"],
  sections: [
    {
      heading: "A class as its instructor sees it: Manage Class, General Settings, the menus",
      body: [
        "`__BIN__ instr-class` (`instr-class manage`) is Manage Class of a class the account teaches: its sections in the page's order, each with the command that shows or changes it (Import Settings only when the account teaches an earlier class, LTI Settings only for a class linked to an LMS). `instr-class settings` is General Settings: course number and name, term, start date, the Piazza License with its notes, Signup Link, access code (and a code kept while the access code is off), Class Link, Instructor Self-Signup or Automatic Roster Sync, Class Status and the scheduled locks. `instr-class network` is Piazza Network Settings, `instr-class setup` the setup page's steps with what each shows now, `instr-class menu` the class menu (`--inactive` for Show inactive classes), `instr-class user-menu` the gear menu with the command of each item, `instr-class demo-link` the class demo link and `instr-class licence-portal` the Piazza License Portal. Each is one request and changes nothing.",
        "Settings are saved one at a time with only the keys that change (the page's own Save of General Settings is refused for a class without a start date): `instr-class info --number <n> --name <name>`, `access-code <code>` or `access-code --remove`, `self-signup on|off`, `badge on|off` (Top Student badge), `licence instructor|contribution`. Each reads the class, sends the change, reads the class again and prints before and after; the same value is a no-op; its help names the command that puts the old value back. `access-code` and `self-signup` compute auto_join as the page does, which drops `all`.",
        "Try these with `--dry-run` first: `status active|inactive [--block-access|--allow-private]`, `lock posts|block-access|allow-private|unlock` (the class page's lock menu) and `lock-schedule add|delete` shut the class for everyone; `licence-code <code>` uses a paid licence; `import-settings <class> --qa --folders --resources --info` adds to the class and cannot be undone; `lti-unlink`, `lti-sync` change the LMS link; `create-class` and `clone-class` add a class to the account. `intro-post` (the Piazza Network intro note) and `welcome-post` post a note to the whole class and mark their section done for good (deleting the note does not undo the mark); both are a no-op once the section shows Published or Welcome post added!. `demo-link` prints a link that signs out whoever opens it in the same browser: give it to colleagues, do not open it.",
      ].join("\n\n"),
    },
  ],
  files: [{ fact: "Manage Class: General Settings, Piazza Network, the setup page, the class and user menus, new and cloned classes, the demo link, the licence portal; the shared partial network.update (src/manage-class.ts)", file: "`src/features/instr-class/`" }],
  facts: [
    { fact: "Manage Class (`/configure-classes/<nid>`) carries the account's classes in window.USER: the class is the `networks[]` entry with its id, `can_admin[<nid>]` the account's role there (5 TA, above 5 professor)", reliesOn: "class-manage" },
    { fact: "network.update takes only the keys that change and merges `config` key by key; disable_top and the other Q&A switches sent at the top level are read back from `config`; its answer is the roster, so the class is read again after a save", reliesOn: "class-update" },
    { fact: "The intro note and the welcome post are content.create notes in the folder other, followed by network.mark_seen of `welcomePostNetworkSection` or `welcomePostSection` in the class's `config.seen_message`", reliesOn: "instr-class-post, instr-class-mark-seen" },
    { fact: "The licence portal (`/license_portal`) carries INFO (prices, the school's terms, the account's licences) and NET_INFO (the class it was opened from)", reliesOn: "instr-class-licence-portal" },
  ],
});

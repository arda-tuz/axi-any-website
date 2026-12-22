import { defineGroupSkill } from "axi-site-kit";

/** What the two generated skills say about the account group. */
export default defineGroupSkill({
  start: ["account settings", "account classes"],
  sections: [
    {
      heading: "The account: its settings, its class menu and its switches",
      body: [
        "`__BIN__ account` (`account settings`) is the Account Settings page in its order: Personal Settings (full name, preferred and other emails, profile picture), Class and Email Settings (each active class with its email notifications and its top bar colour; `--inactive` adds the table of inactive classes), Push Notifications, the Piazza Network section when the page shows it, and Interface Settings (dark mode, compact mode). `account classes` is the class menu in the account's saved order with each class's new posts (the top bar's badge is their total); `account messages` is the number of unread messages from employers. Each is one request and marks nothing read.",
        "Switches of the whole account: `account theme dark|light`, `account compact on|off`, `account push on|off`. Per class: `account notifications <class> --new realtime|digest|smart|none [--hours 1-6] [--posts all|instructor] [--followed realtime|none] [--auto-follow on|off]` saves the Edit Notifications form (what is not given keeps its saved value), `account color <class> <colour>` the top bar colour (the picker's names, or `custom --hue <0-360>`), `account move-class <class> --to <n>` its place in the class menu. Each prints the value after the change, read back from the site, and its help names the command that puts the old value back; `notifications`, `color` and `move-class` read the saved value first, print it as before, and send nothing when it is already so (no-op).",
        "These change the account itself, reach other people or cannot be taken back, so try each with `--dry-run` first: `account name`, `add-email`, `remove-email` and `password` (passwords come on stdin, never as flags: `account name --email <email> --password-stdin`, `account add-email <email> --password-stdin`; `account password` reads the old one and the new one, one per line), `photo` and `remove-photo`, `drop`, `join` (after `find-classes`, which searches the school's join page as the page does), `make-inactive` (an instructor's class), `network join|leave|event-digests` (the Piazza Network: joining accepts its terms and shows the profile to employers), `bug-report` (the text goes to Piazza's staff), `contribute` (starts a payment or an invoice) and `logout` (ends the session every command uses; nothing works again until a session is stored). Piazza has no request that deletes an account: `account delete` prints the way (an email to Piazza's support) and deletes nothing.",
      ].join("\n\n"),
    },
  ],
  files: [{ fact: "Account settings, the class menu, notifications, interface switches, joining and dropping classes, the Piazza Network, logout, bug report and contribution", file: "`src/features/account/`" }],
  facts: [
    { fact: "Settings and the class menu come from window.USER of the account settings page: `config.class_list` (menu places by class id), `config.email_prefs` and `config.push_prefs` (by class id), `config.topbar_colors`, `config.dark_mode`, `config.feed.compact_mode`, `config.no_qa_push`", reliesOn: "account-page" },
    { fact: "A class with no place in `config.class_list` keeps its place in the account's list of classes; moving a class saves the places of every class of the manage view, and the site replaces the whole map with them", reliesOn: "account-set" },
    { fact: "user.set, user.unset, user.set_network_topbar_color and user.update_push_settings answer the text OK; user.update answers the account with `email_change`", reliesOn: "account-set, account-unset, account-topbar-color, account-push-settings, account-update" },
    { fact: "The join page (/signup/<school>) is an older page: the school's classes are `allClassesData`, the chosen term is `selectedTerm` and the term select; its search compares letters as the browser does (İ is not I)", reliesOn: "account-signup-page" },
  ],
});

import { defineGroupSkill } from "axi-site-kit";

export default defineGroupSkill({
  sections: [{ heading: "What needs a browser", body: "The commands of `ui` do nothing by themselves: they print the page and the steps for a browser. Passwords, codes, sign-ins at other services and payments are left to the person." }],
  files: [{ fact: "Browser steps", file: "`src/features/ui/commands.ts`, addresses of the settings in `places.ts`" }],
  facts: [
    { fact: "Settings open by address: `/?target=<name>&spaceId=<workspace>`", reliesOn: "`SETTINGS` in `src/features/ui/places.ts`" },
    { fact: "The menu of a page is found by its class `notion-topbar-more-button`", reliesOn: "`MENU` in `src/features/ui/commands.ts`" },
  ],
});

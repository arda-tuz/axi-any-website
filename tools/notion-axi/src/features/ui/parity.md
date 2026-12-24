# ui: what only a browser can do, and what no other group has

The steps were written from the labels in the page's code; none was followed on the live site.

| ID | Feature | Where on the page | Command | Status | Evidence |
|---|---|---|---|---|---|
| ui-open | Show a page, a view, a block or a settings page | any address; page: `/?target=<settings>` | `notion-axi ui open <page>` | needs-browser | test: "open a page, a view or a settings page"; steps followed: 2026-12-24 (Claude in Chrome) |
| ui-present | Show a page as slides | a page, `...`, Present | `notion-axi ui present <page>` | needs-browser | test: "present a page"; steps followed: 2026-12-24 (Claude in Chrome) |
| ui-record | Record a meeting with the microphone | a meeting note, Start transcribing; `/ai meeting notes` | `notion-axi ui record <note>` | needs-browser | test: "record a meeting" |
| ui-draw | Draw by hand in a page | `/drawing` (some accounts), `/excalidraw` | `notion-axi ui draw <page>` | needs-browser | test: "draw in a page" |
| ui-connect | Connect an outside account: calendar, mail, Slack, GitHub, Google Drive, Jira, Linear, Figma, SharePoint, Teams, Discord | Settings, Connections, Browse Connections; Settings, Mail & Calendar | `notion-axi ui connect <service>` | needs-browser | test: "connect an outside account"; the controls were read in the live page on 2026-12-24; the rest is for the person |
| ui-import | Import from another app by signing in to it | Settings, Import, Third-party imports | `notion-axi ui import <app>` | needs-browser | test: "import through a sign-in"; the controls were read in the live page on 2026-12-24; the rest is for the person |
| ui-email | Change the email address of the account | Settings, Profile, Email | `notion-axi ui email` | needs-browser | test: "email, password, passkey and two-factor window"; the controls were read in the live page on 2026-12-24; the rest is for the person |
| ui-password | Set, change or remove the password | Settings, Profile, Password | `notion-axi ui password` | needs-browser | test: "email, password, passkey and two-factor window" |
| ui-passkey | Add or delete a passkey | Settings, Profile, Passkeys | `notion-axi ui passkey` | needs-browser | test: "email, password, passkey and two-factor window"; the controls were read in the live page on 2026-12-24; the rest is for the person |
| ui-two-step | Turn two-factor authentication on or off | Settings, Profile | `notion-axi ui two-step` | needs-browser | test: "email, password, passkey and two-factor window"; the controls were read in the live page on 2026-12-24; the rest is for the person |
| ui-plan | Change the plan, add AI credits | Settings, Upgrade plan; Settings, Notion AI, usage | `notion-axi ui plan` | needs-browser | test: "plans and credits" |
| ui-app | Install the desktop app, Notion Calendar or the web clipper | notion.com/desktop | `notion-axi ui app` | needs-browser | test: "install an app" |

## Features of the page that no builder's list names

Found in the settings pages, the block menu (`newBlock.*`), the page menu and the routes of the client's code.

| Feature | Over HTTP? | Where it is now |
|---|---|---|
| Embeds by address: Figma, Miro, Loom, CodePen, Gist, Google Maps, Google Drive, Excalidraw, Typeform, Framer and the others of `/embed` | yes: a block with an address | the block group and markdown (`<embed src>`), one way for all |
| Mermaid diagram, equation, columns, toggle headings, breadcrumb, table of contents, synced block | yes | markdown of `page create` and `page edit` |
| Button and template button | yes: a block with an automation | the automations of builder B |
| Preview of an outside link with live data (`unfurlUrl`) | only with an account connected to that service: Notion answers "Must provide bots." without one | `raw page unfurlUrl` after `ui connect <service>` |
| Notion AI block (`/ai`) | yes, with credits | `agent ask "<question>" --about <page>` |
| Dashboard, map and feed views, charts | yes | the views of builder B |
| Marketplace templates | yes: a public page that is copied | `page duplicate <link>`; `ui open templates` shows them |
| Start page, theme, open links in the app, keyboard shortcuts, pages kept offline | no: kept in the browser or the app, not in the account | none; a person sets them on the device |
| Slack, Teams and Discord notifications | the sign-in needs a browser, the switches do not | `ui connect <service>`, then the notification settings of builder E |
| Meeting note defaults (language, summary, who may see) | yes: settings of person and workspace | the settings of builder E |
| Workers and developer connections | yes, with Notion's own program | `raw ntn workers ...` |
| Custom blocks, custom pages, whiteboard, factory pages, mail blocks | behind switches this account does not have | none; look again when Notion opens them |
| Report a page, ask support, gifts, referrals | reaches other people | none: a person does it on the page |

# ui: what only a browser can do

## ui-open: Show a page, a view, a block or a settings page

where: any address; page: `/?target=<settings>`
why: Nothing is shown to a person without a browser
steps:
1. Open the address the command prints
inputs: the page, and a view or block of it
verify: the page is on the screen
axi_help: `ui open` works out the address from id, link, title or the name of a settings page

## ui-present: Show a page as slides

where: a page, `...`, Present
why: A presentation runs full screen in the browser
steps:
1. Open the page
2. Open the menu `...` at the top right
3. Type Present into the search box of the menu and press 'Present'
4. Go through the slides with the arrow keys, leave with Escape
inputs: the page
verify: the first slide fills the window
axi_help: `ui present` prints the steps; `page edit` adds the dividers that separate slides

## ui-record: Record a meeting with the microphone

where: a meeting note, Start transcribing; `/ai meeting notes`
why: Only the page or the desktop app can hear the microphone
steps:
1. Open the meeting note
2. Press 'Start transcribing'
3. The person allows the microphone
4. Press 'Stop' at the end
inputs: the meeting note, and everybody's consent to be recorded
verify: `meeting show <note> --transcript` prints what was said
axi_help: `meeting create` makes the note before, `meeting transcribe` takes a recording that exists

## ui-draw: Draw by hand in a page

where: `/drawing` (some accounts), `/excalidraw`
why: The strokes are made on the page's own canvas
steps:
1. Open the page
2. Click below the last line, type /drawing (or /excalidraw) and press Enter
3. Draw, then click outside the canvas
inputs: the page
verify: the drawing stands in the page
axi_help: `page edit` adds diagrams made of text (mermaid) and pictures without a browser

## ui-connect: Connect an outside account: calendar, mail, Slack, GitHub, Google Drive, Jira, Linear, Figma, SharePoint, Teams, Discord

where: Settings, Connections, Browse Connections; Settings, Mail & Calendar
why: The service asks the person to sign in and to agree in its own window (OAuth)
steps:
1. Open the settings page the command prints
2. Type its name into 'Search connections' and press 'Connect' beside it
3. The person signs in and agrees
inputs: the service, and the person at the screen
verify: `workspace connections` lists it; for a calendar `calendar calendars`
axi_help: `ui connect` opens the right settings page

## ui-import: Import from another app by signing in to it

where: Settings, Import, Third-party imports
why: The app asks the person to sign in and to agree in its own window (OAuth)
steps:
1. Open the import settings
2. Press the app under 'Third-party imports'
3. The person connects the account
4. Choose what to import and where to, and start it
inputs: the app, and the person at the screen
verify: `import list` shows the import and its pages
axi_help: `import <file>` takes the same data as an exported file without a browser

## ui-email: Change the email address of the account

where: Settings, Profile, Email
why: Notion sends codes to both addresses, which the person reads
steps:
1. Open the profile settings
2. Press 'Change email' or 'Manage emails'
3. The person types the codes and the new address
inputs: the new address and the codes, typed by the person
verify: `account show` prints the new address
axi_help: `ui email` opens the window

## ui-password: Set, change or remove the password

where: Settings, Profile, Password
why: A password is typed by the person alone
steps:
1. Open the profile settings
2. Press 'Change password' or 'Add password'
3. The person types the passwords
inputs: the passwords, typed by the person
verify: the page says 'Your password has been saved'
axi_help: `ui password` opens the window

## ui-passkey: Add or delete a passkey

where: Settings, Profile, Passkeys
why: The key is made by the person's own device (WebAuthn)
steps:
1. Open the profile settings
2. Press 'Add passkey' or 'Manage passkeys'
3. The person confirms on the device
inputs: the person at the device
verify: the passkey stands in the list
axi_help: `ui passkey` opens the window

## ui-two-step: Turn two-factor authentication on or off

where: Settings, Profile
why: The code comes from the person's phone
steps:
1. Open the profile settings
2. Press 'Add verification method' beside Two-factor authentication
3. The person types password and code and keeps the backup codes
inputs: password and code, typed by the person
verify: the method stands in the profile settings
axi_help: `ui two-step` opens the page

## ui-plan: Change the plan, add AI credits

where: Settings, Upgrade plan; Settings, Notion AI, usage
why: The person chooses and pays; a checkout page of the payment service takes the card
steps:
1. Open the page of plans
2. The person chooses the plan and pays
inputs: the choice and the payment, made by the person
verify: `workspace plan` prints the plan, `agent credits` the credits
axi_help: `ui plan` and `ui plan --credits` open the right page

## ui-app: Install the desktop app, Notion Calendar or the web clipper

where: notion.com/desktop
why: A program is installed by the person on their own computer
steps:
1. Open the download page
2. The person downloads and installs it
inputs: the person at the computer
verify: the app starts
axi_help: `ui app` opens the right page

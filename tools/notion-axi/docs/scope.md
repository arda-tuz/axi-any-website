# Notion: scope

## Purpose

One tool and one skill for all of Notion, so that an agent does not have to choose between Notion's own command line tool (`ntn`), its MCP
server and a browser. It has what the official API and the MCP server can do, what only the page offers beyond them, and browser steps for the
rest.

## Terms

| Term on the page | What it is |
|---|---|
| workspace | what the API calls a space; an account can have several |
| teamspace | a part of a workspace with members of its own (`team`) |
| page | a block of the type `page`; holds blocks |
| database | a block of the type `collection_view_page` or `collection_view`; shows one or more data sources |
| data source | the table behind a database (`collection`): its properties and rows |
| view | one way to show a data source (`collection_view`) |
| row, item | a page whose parent is a data source |
| library, private, shared, favorites, recents | the lists of the sidebar |

## Test area

A private page made for the test, with everything below it, deleted afterwards. Workspace settings, groups and addresses are tried in a new
workspace of one's own. What reaches other people is not tried live.

## Left to the person or the browser

| What | Why |
|---|---|
| Password, passkeys, two-factor authentication, another email address | They belong to the person; the tool opens the right window |
| Connecting an outside account (Google, Slack, GitHub) and importing through a sign-in | The other service asks the person |
| Deleting a workspace or the account | Notion first asks the person to prove who they are; after that the command works |
| Recording a meeting, drawing by hand, presenting | They need a microphone, a hand or a screen |
| The look of Notion (theme, contrast) | Each browser keeps it for itself |

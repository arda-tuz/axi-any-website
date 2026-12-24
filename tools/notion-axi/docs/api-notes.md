# Notion: how its API works

## Three ways into one account

| Way | Origin | Signs in with | Operation ids | Declared with |
|---|---|---|---|---|
| the page's API | `https://app.notion.com/api/v3/<name>`, always `POST` with JSON | cookie `token_v2` (nothing else is needed: no client version, no csrf) | no prefix | `internal(name, ...)` |
| the official API | `https://api.notion.com/v1/...`, version `2026-12-01` | bearer token of `ntn` | `rest-...` | `official(method, path, ...)` |
| the MCP server | `https://mcp.notion.com/mcp`, JSON-RPC `tools/call`, answers as `text/event-stream`; no `initialize` needed | OAuth grant (8 h, renewed with a refresh token that changes) | `mcp-...` | `tool(name, ...)` |

All three are in `src/ways.ts`; tokens in `src/connections.ts`. The token of one way is refused by the others.

Which one: the way with the fewest requests for the command; when equal, the official ones. Measured (three runs each): official page or
markdown 320 to 505 ms, MCP `fetch` 440 to 900 ms, MCP `search` 630 to 1100 ms, page API reads 350 to 500 ms. So prefer official REST,
then the page's API for what the others lack or for one request instead of several, MCP for what only it has or where it does several
steps at once. Requests that do not depend on each other go out together (`Promise.all`).

## Records and transactions of the page's API

- Answers carry a `recordMap`: `{ <table>: { <id>: { spaceId, value: { value: <record>, role } } } }`. Read it with `record`, `recordsOf`,
  `inOrder` of `src/records.ts`. A record this account may not see has `role: "none"` and no value.
- Tables: block, collection (data source), collection_view, space, space_view (this account's part of a workspace: sidebar, favorites,
  notifications), team, notion_user, user_root, user_settings, discussion, comment, activity, notification, automation, site, ...
- `records` (`syncRecordValues`) reads records by id as they are now. `loadCachedPageChunkV2` (a page with its blocks) can be
  some versions behind: never read a change back with it.
- Every change is one `transact` (`saveTransactionsFanout`): build the body with `transaction([...changes], { touch: [pageId] })`. It answers `{}`.
  Changes seen from the page:
  - look: `path: ["format"]`, `update`, `{ page_small_text }`, `{ page_full_width }`, `{ page_font }`, `{ block_locked, block_locked_by }`
  - link sharing: `path: ["permissions"]`, `setPermissionItem`, `{ type: "public_permission", role: "reader", is_public_share_link: true, added_timestamp }`;
    taken back with `role: "none"`, and, in a transaction before it, `listRemove { id }` at `["pages"]` of the space
  - publish as a site: `set` a record of table `site` (`{ id, type: "site", space_id, version: 1, last_version: 1, parent_id, parent_table: "block", created_*, last_edited_*, header: {}, settings: { hideUpsellBanner: true } }`),
    `update { site_id }` at `["format"]` of the page, then `setPermissionItem { type: "public_permission", role: "reader", is_site: true, added_timestamp }`;
    `allow_duplicate: false` in it turns "Duplicate as template" off; `role: "none"` unpublishes
- Times in records are milliseconds. Titles are rich text `[["text", [["b"]]]]`: `plain()`.
- Trash: `search` with `isDeletedOnly: true`, `source: "trash"`. For good: `deleteContentRecords { records: [{ table, id, spaceId }], permanentlyDelete: true }` (`purgeRecordTree` is refused on this plan). Back: `restoreRecord { pointer }`.
- Export: `enqueueExportBlock { block: { id, spaceId }, recursive, exportOptions: { exportType: "markdown"|"html"|"pdf", timeZone, locale, collectionViewExportType: "currentView"|"all", includeContents, preferredViewMap }, shouldExportComments }` answers `{ outputKey, spaceId }`; the page waits for the task's output.
- `search`: body from `searchBody()`; `navigableBlockContentOnly: true` looks at titles only. `total` is capped at 100. No filter depends on the plan here,
  while MCP `search` says several need a Business plan.

## Errors

- Page API: `{ isNotionError, errorId, name, debugMessage, message, clientData }`; `ValidationError` "Invalid input." when a body is wrong (it does not say what).
- Official API: `{ object: "error", status, code, message }`.
- MCP: HTTP 200 with `result.isError` and the reason in `content[0].text`, as JSON or a sentence. Handled in `errorOf` of `src/site.ts`.
- Signed out: 401 `UnauthorizedError` from the page's API.

## Limits

Official API: 180 requests a minute on this plan, 1000 blocks or 500 KB a request, 100 children a request, 2000 characters in one piece of rich text, files over
20 MB in parts. A personal token cannot list users (`restricted_resource`); MCP `get-users` can.

## Reads that change something

None of the reads used marks notifications as read or adds a visit, except where a command says so.

## Version 2026-12-01 of the official API

Search and the query of a data source return only the title unless `filter_properties` is passed; `equals` of a status filter matches the name of an
option (`group_equals` for a group); Notion-flavored markdown v2 is the default; page markdown is changed without `replace_content_range`.
The docs of one endpoint: `ntn api /v1/<path> --docs` (its schema: `--spec`; `-X PATCH` for another method); the list: `../research/rest-endpoints.txt`.

## Workspaces live in cells

Notion keeps each workspace in one of several cells. A request to the page's API has to name the workspace in the header `x-notion-space-id` (the token `space`
in `src/site.ts`): without it about half of the reads came back without the record they asked for, whichever endpoint was used.

## Writing properties through the page's API

A transaction may `set` the title of a page. Any other property wants the command `updateBlockPropertyValue`; an `update` at `properties` is refused.

## Refusals worth knowing

- `deleteSpace` answers 400 `no_temporary_verification` until the person has proved again who they are (a code or password on the page). The tool says where; it does not go around it.
- `addSpaceTrustedDomain` is refused on a free plan ("This feature is not enabled for the workspace"). A free workspace has one address for sites; it can be renamed, a second one is refused (`maximum_public_domains_reached`).
- The last owner of a teamspace or a workspace cannot leave it.
- A group's `id` in `getAllSpacePermissionGroupsWithMemberCount` is `<group>|<workspace>`; every other method wants `group_id` alone. Making a person owner of a group shows only as `managedBy: "user_managed"`.

## Markdown that Notion reads differently

`$$x$$` alone on a line becomes a stray `\$` and an inline formula. The marks have to stand on lines of their own; the tool writes them so (`displayMath` in `src/target.ts`).
Comments keep `$$` as plain text; `` $`x`$ `` is a formula there.

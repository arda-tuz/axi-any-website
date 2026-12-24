# Coverage map

Every tool of the MCP server (66), every endpoint of the official API (67) and every command of `ntn` (42, version 0.23.38), with the command of this tool that does the same. `raw` stands where a command of its own makes no sense; the last column says why.

| Way | Its name | Command | Note |
|---|---|---|---|
| MCP | search | `notion-axi search "<words>" --semantic` | plain `search` asks the page |
| MCP | memory-search | `notion-axi memory search` |  |
| MCP | get-tool-access | `notion-axi context --self` |  |
| MCP | fetch | `notion-axi page get`, `notion-axi db get`, `notion-axi view get`, `notion-axi meeting show` | `raw guide` for its documents |
| MCP | create-attachment | `notion-axi file upload <file> --to <page>` |  |
| MCP | create-file-upload | `notion-axi file upload <file>` |  |
| MCP | download-attachment | `notion-axi file get <page>` |  |
| MCP | get-file-download-urls | `notion-axi file get <page>` |  |
| MCP | create-pages | `notion-axi page create`, `notion-axi db add` |  |
| MCP | update-page | `notion-axi page edit`, `notion-axi page set`, `notion-axi page template`, `notion-axi page verify`, `notion-axi page look` |  |
| MCP | delete-pages | `notion-axi page delete` |  |
| MCP | delete-databases | `notion-axi db delete` |  |
| MCP | restore-pages | `notion-axi page restore`, `notion-axi db restore` |  |
| MCP | convert-page-to-skill | `notion-axi skill convert` |  |
| MCP | upload-skill | `notion-axi skill upload` |  |
| MCP | download-skill | `notion-axi skill download` |  |
| MCP | get-enabled-skills | `notion-axi skill list` |  |
| MCP | update-skill-settings | `notion-axi skill set`, `notion-axi skill enable`, `notion-axi skill disable` |  |
| MCP | complete-mcp-setup | `notion-axi raw mcp complete-mcp-setup` | it only tells Notion that a connector was set up; this tool needs no setup there |
| MCP | move-pages | `notion-axi page move` |  |
| MCP | duplicate-page | `notion-axi page duplicate`, `notion-axi db duplicate` |  |
| MCP | create-database | `notion-axi db create` |  |
| MCP | create-folder | `notion-axi folder create` |  |
| MCP | update-folder | `notion-axi folder add`, `notion-axi folder remove`, `notion-axi folder rename`, `notion-axi folder delete` |  |
| MCP | update-data-source | `notion-axi db property`, `notion-axi db source`, `notion-axi db edit` |  |
| MCP | create-comment | `notion-axi comment add` |  |
| MCP | get-comments | `notion-axi comment list` |  |
| MCP | update-comment | `notion-axi comment edit` |  |
| MCP | delete-comment | `notion-axi comment delete` |  |
| MCP | set-discussion-resolved | `notion-axi comment resolve`, `notion-axi comment reopen` |  |
| MCP | set-comment-reaction | `notion-axi comment react` |  |
| MCP | create-suggested-edit | `notion-axi suggest add` |  |
| MCP | get-suggested-edit | `notion-axi suggest show`, `notion-axi suggest list` |  |
| MCP | resolve-suggested-edit | `notion-axi suggest accept`, `notion-axi suggest reject` |  |
| MCP | get-async-task | `notion-axi page task`, `notion-axi context --task <id>` |  |
| MCP | get-teams | `notion-axi people teams` |  |
| MCP | get-groups | `notion-axi people groups` |  |
| MCP | get-users | `notion-axi people list`, `notion-axi search <name> --people` |  |
| MCP | query-data-sources | `notion-axi db query`, `notion-axi view query` |  |
| MCP | query-meeting-notes | `notion-axi meeting list` |  |
| MCP | list-pages | `notion-axi list recent`, `notion-axi list library`, `notion-axi list tree`, `notion-axi list teamspace` |  |
| MCP | create-view | `notion-axi view create` |  |
| MCP | update-view | `notion-axi view set` |  |
| MCP | get-version-changes | `notion-axi history changes`, `notion-axi activity <page>` |  |
| MCP | view-version | `notion-axi history show` |  |
| MCP | restore-version | `notion-axi history restore` |  |
| MCP | list-page-backlinks | `notion-axi page links` |  |
| MCP | get-sidebar-tabs | `notion-axi sidebar show`, `notion-axi sidebar catalog` |  |
| MCP | update-sidebar-tabs | `notion-axi sidebar tab`, `notion-axi sidebar section`, `notion-axi sidebar shortcut`, `notion-axi sidebar set` |  |
| MCP | update-page-favorites | `notion-axi favorite add`, `notion-axi favorite remove`, `notion-axi favorite move` |  |
| MCP | calendar-list-calendars | `notion-axi calendar calendars` |  |
| MCP | calendar-list-events | `notion-axi calendar`, `notion-axi calendar show` |  |
| MCP | calendar-list-coworkers-events | `notion-axi calendar --with <people>`, `notion-axi calendar free --with <people>` |  |
| MCP | calendar-list-calendar-resources | `notion-axi calendar rooms` |  |
| MCP | calendar-list-contacts | `notion-axi calendar contacts` |  |
| MCP | calendar-create-events | `notion-axi calendar add` |  |
| MCP | calendar-update-events | `notion-axi calendar set`, `notion-axi calendar answer` |  |
| MCP | calendar-cancel-events | `notion-axi calendar cancel` |  |
| MCP | get-self | `notion-axi context --self`, `notion-axi account show` |  |
| MCP | link-meeting-note-to-calendar-event | `notion-axi meeting link` |  |
| MCP | convert-to-meetings-database | `notion-axi meeting convert` |  |
| MCP | create-meeting-note | `notion-axi meeting create` |  |
| MCP | get-context | `notion-axi context "<intent>"` |  |
| MCP | get-data-source-property | `notion-axi db get <database> --property <name>` |  |
| MCP | get-file-content | `notion-axi file text` |  |
| MCP | get-setup-guide | `notion-axi raw mcp get-setup-guide` | a text about setting up the connector, of no use to this tool |
| REST | POST /v1/agents/batch | `notion-axi agent set <agent> <agent>`, `notion-axi agent delete <agent> <agent>` |  |
| REST | POST /v1/agents/query | `notion-axi agent list` |  |
| REST | DELETE /v1/agents/{agent_id} | `notion-axi agent delete` |  |
| REST | GET /v1/agents/{agent_id} | `notion-axi agent show` |  |
| REST | PATCH /v1/agents/{agent_id} | `notion-axi agent set` |  |
| REST | PATCH /v1/agents/{agent_id}/credit_limit | `notion-axi agent set <agent> --limit <n>` |  |
| REST | GET /v1/agents/{agent_id}/insights | `notion-axi agent show <agent> --since <day>` |  |
| REST | PATCH /v1/agents/{agent_id}/status | `notion-axi agent set <agent> --on` | the endpoint is deprecated; the command uses PATCH /v1/agents/{agent_id} |
| REST | GET /v1/ai/plugins | `notion-axi skill plugins` |  |
| REST | GET /v1/ai/plugins/{id} | `notion-axi skill plugins <id> --out <folder>` |  |
| REST | GET /v1/ai/skills/{id} | `notion-axi skill download`, `notion-axi skill show` |  |
| REST | POST /v1/ai/skills/{id}/upload | `notion-axi skill upload` |  |
| REST | GET /v1/async_tasks/{task_id} | `notion-axi agent task`, `notion-axi page task` |  |
| REST | POST /v1/blocks/meeting_notes | `notion-axi meeting transcribe` |  |
| REST | POST /v1/blocks/meeting_notes/query | `notion-axi meeting list` | through MCP: the endpoint needs a plan with the notetaker |
| REST | DELETE /v1/blocks/{block_id} | `notion-axi block delete` |  |
| REST | GET /v1/blocks/{block_id} | `notion-axi block get`, `notion-axi meeting status` |  |
| REST | PATCH /v1/blocks/{block_id} | `notion-axi block set` |  |
| REST | GET /v1/blocks/{block_id}/children | `notion-axi block list` |  |
| REST | PATCH /v1/blocks/{block_id}/children | `notion-axi block add` |  |
| REST | GET /v1/comments | `notion-axi comment list` |  |
| REST | POST /v1/comments | `notion-axi comment add` |  |
| REST | DELETE /v1/comments/{comment_id} | `notion-axi comment delete` |  |
| REST | GET /v1/comments/{comment_id} | `notion-axi comment list` |  |
| REST | PATCH /v1/comments/{comment_id} | `notion-axi comment edit` |  |
| REST | GET /v1/custom_block_definitions/{id} | `notion-axi raw rest GET /v1/custom_block_definitions/<id>` | custom blocks are programs made with workers, and are behind a switch |
| REST | PATCH /v1/custom_block_definitions/{id} | `notion-axi raw rest PATCH /v1/custom_block_definitions/<id>` | as above |
| REST | GET /v1/custom_emojis | `notion-axi workspace emoji` |  |
| REST | POST /v1/data_sources | `notion-axi db source` |  |
| REST | GET /v1/data_sources/{data_source_id} | `notion-axi db get` |  |
| REST | PATCH /v1/data_sources/{data_source_id} | `notion-axi db property`, `notion-axi db edit` |  |
| REST | POST /v1/data_sources/{data_source_id}/query | `notion-axi db query` |  |
| REST | GET /v1/data_sources/{data_source_id}/templates | `notion-axi db templates` |  |
| REST | POST /v1/databases | `notion-axi db create` |  |
| REST | GET /v1/databases/{database_id} | `notion-axi db get` |  |
| REST | PATCH /v1/databases/{database_id} | `notion-axi db edit` |  |
| REST | GET /v1/file_uploads | `notion-axi file list` |  |
| REST | POST /v1/file_uploads | `notion-axi file upload` |  |
| REST | GET /v1/file_uploads/{file_upload_id} | `notion-axi file show` |  |
| REST | POST /v1/file_uploads/{file_upload_id}/complete | `notion-axi file upload` |  |
| REST | POST /v1/file_uploads/{file_upload_id}/send | `notion-axi file upload` |  |
| REST | POST /v1/meeting_notes | `notion-axi meeting create` |  |
| REST | PATCH /v1/meeting_notes/{meeting_note_id} | `notion-axi meeting link` |  |
| REST | POST /v1/pages | `notion-axi page create`, `notion-axi db add`, `notion-axi import <file.md>` |  |
| REST | GET /v1/pages/{page_id} | `notion-axi page get` |  |
| REST | PATCH /v1/pages/{page_id} | `notion-axi page set`, `notion-axi page delete`, `notion-axi page restore`, `notion-axi db set` |  |
| REST | GET /v1/pages/{page_id}/markdown | `notion-axi page get` |  |
| REST | PATCH /v1/pages/{page_id}/markdown | `notion-axi page edit` |  |
| REST | POST /v1/pages/{page_id}/move | `notion-axi page move` |  |
| REST | GET /v1/pages/{page_id}/properties/{property_id} | `notion-axi page get <page> --props` |  |
| REST | POST /v1/search | `notion-axi search` |  |
| REST | POST /v1/sessions | `notion-axi agent run`, `notion-axi agent reply` |  |
| REST | POST /v1/sessions/query | `notion-axi agent sessions` |  |
| REST | GET /v1/sessions/{session_id} | `notion-axi agent session` |  |
| REST | POST /v1/sessions/{session_id}/cancel | `notion-axi agent stop` |  |
| REST | POST /v1/sessions/{session_id}/events/query | `notion-axi agent session` |  |
| REST | GET /v1/users | `notion-axi people list` |  |
| REST | GET /v1/users/me | `notion-axi context --self`, `notion-axi account show` |  |
| REST | GET /v1/users/{user_id} | `notion-axi people get` |  |
| REST | GET /v1/views | `notion-axi view list` |  |
| REST | POST /v1/views | `notion-axi view create` |  |
| REST | DELETE /v1/views/{view_id} | `notion-axi view delete` |  |
| REST | GET /v1/views/{view_id} | `notion-axi view get` |  |
| REST | PATCH /v1/views/{view_id} | `notion-axi view set` |  |
| REST | POST /v1/views/{view_id}/queries | `notion-axi view query`, `notion-axi db query --view <view>` |  |
| REST | DELETE /v1/views/{view_id}/queries/{query_id} | `notion-axi raw rest DELETE /v1/views/<id>/queries/<query>` | a stored result ends by itself; `view query` leaves none to tidy |
| REST | GET /v1/views/{view_id}/queries/{query_id} | `notion-axi view query` |  |
| ntn | api | `notion-axi raw rest` |  |
| ntn | auth token | `notion-axi raw ntn auth token` | it changes or prints the sign-in of `ntn` itself |
| ntn | datasources query | `notion-axi db query` |  |
| ntn | datasources resolve | `notion-axi db get` |  |
| ntn | files create | `notion-axi file upload` |  |
| ntn | files get | `notion-axi file show` |  |
| ntn | files list | `notion-axi file list` |  |
| ntn | pages trash | `notion-axi page delete` |  |
| ntn | pages get | `notion-axi page get` |  |
| ntn | pages create | `notion-axi page create` |  |
| ntn | pages edit | `notion-axi page edit` |  |
| ntn | login | `notion-axi raw ntn login` | it changes or prints the sign-in of `ntn` itself; it opens a browser |
| ntn | logout | `notion-axi raw ntn logout` | it changes or prints the sign-in of `ntn` itself |
| ntn | whoami | `notion-axi context --self`, `notion-axi account show` |  |
| ntn | doctor | `notion-axi raw ntn doctor` | it checks `ntn` itself; this tool has its own `doctor` |
| ntn | update | `notion-axi raw ntn update` | it updates `ntn` itself |
| ntn | tokens rotate | `notion-axi raw ntn tokens rotate` | a token of an internal connection, which this tool does not use |
| ntn | help | `notion-axi raw ntn help` |  |
| ntn | notion-as-code new | `notion-axi raw ntn notion-as-code new` | a project folder on this computer that Notion's own program builds |
| ntn | notion-as-code apply | `notion-axi raw ntn notion-as-code apply` | a project folder on this computer that Notion's own program builds |
| ntn | notion-as-code list | `notion-axi raw ntn notion-as-code list` | a project folder on this computer that Notion's own program builds |
| ntn | notion-as-code state | `notion-axi raw ntn notion-as-code state` | a project folder on this computer that Notion's own program builds |
| ntn | workers availability | `notion-axi raw ntn workers availability` | workers run code of the person on Notion's servers; Notion's own program builds and sends them |
| ntn | workers customblocks | `notion-axi raw ntn workers customblocks` | workers run code of the person on Notion's servers; Notion's own program builds and sends them |
| ntn | workers capabilities | `notion-axi raw ntn workers capabilities` | workers run code of the person on Notion's servers; Notion's own program builds and sends them |
| ntn | workers create | `notion-axi raw ntn workers create` | workers run code of the person on Notion's servers; Notion's own program builds and sends them |
| ntn | workers databases | `notion-axi raw ntn workers databases` | workers run code of the person on Notion's servers; Notion's own program builds and sends them |
| ntn | workers delete | `notion-axi raw ntn workers delete` | workers run code of the person on Notion's servers; Notion's own program builds and sends them |
| ntn | workers deploy | `notion-axi raw ntn workers deploy` | workers run code of the person on Notion's servers; Notion's own program builds and sends them |
| ntn | workers download | `notion-axi raw ntn workers download` | workers run code of the person on Notion's servers; Notion's own program builds and sends them |
| ntn | workers new | `notion-axi raw ntn workers new` | workers run code of the person on Notion's servers; Notion's own program builds and sends them |
| ntn | workers env | `notion-axi raw ntn workers env` | workers run code of the person on Notion's servers; Notion's own program builds and sends them |
| ntn | workers exec | `notion-axi raw ntn workers exec` | workers run code of the person on Notion's servers; Notion's own program builds and sends them |
| ntn | workers get | `notion-axi raw ntn workers get` | workers run code of the person on Notion's servers; Notion's own program builds and sends them |
| ntn | workers oauth | `notion-axi raw ntn workers oauth` | workers run code of the person on Notion's servers; Notion's own program builds and sends them |
| ntn | workers rename | `notion-axi raw ntn workers rename` | workers run code of the person on Notion's servers; Notion's own program builds and sends them |
| ntn | workers list | `notion-axi raw ntn workers list` | workers run code of the person on Notion's servers; Notion's own program builds and sends them |
| ntn | workers runs | `notion-axi raw ntn workers runs` | workers run code of the person on Notion's servers; Notion's own program builds and sends them |
| ntn | workers sync | `notion-axi raw ntn workers sync` | workers run code of the person on Notion's servers; Notion's own program builds and sends them |
| ntn | workers usage | `notion-axi raw ntn workers usage` | workers run code of the person on Notion's servers; Notion's own program builds and sends them |
| ntn | workers webhooks | `notion-axi raw ntn workers webhooks` | workers run code of the person on Notion's servers; Notion's own program builds and sends them |
| ntn | workers tui | `notion-axi raw ntn workers tui` | workers run code of the person on Notion's servers; Notion's own program builds and sends them |

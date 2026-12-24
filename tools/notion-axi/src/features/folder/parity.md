# folder: Folders of files

| ID | Feature | Where on the page | Command | Status | Evidence |
|---|---|---|---|---|---|
| folder-show | See what is in a folder | a folder on a page; MCP fetch | `notion-axi folder <folder>` | covered | fixtures: folder-subtree; test: "what is in a folder, and in the folders inside it"; live: 2026-12-24 |
| folder-create | Make a folder on a page or in a folder | `/folder`; MCP create-folder | `notion-axi folder create <title> --in <page>` | covered | fixtures: mcp-folder-create, folder-records; test: "make a folder on a page and one inside it, put files in and download it all"; live: 2026-12-24 |
| folder-add | Put files into a folder | dropping files on a folder; MCP update-folder, create-file-upload | `notion-axi folder add <folder> <file>` | covered | fixtures: mcp-upload-create, ticket-upload-send, mcp-folder-update; test: "make a folder on a page and one inside it, put files in and download it all"; live: 2026-12-24 |
| folder-get | Download a folder whole | the menu of a folder, Download | `notion-axi folder get <folder> --out <folder>` | covered | fixtures: folder-subtree, folder-addresses, folder-bytes; test: "make a folder on a page and one inside it, put files in and download it all"; live: 2026-12-24 |
| folder-change | Take items out, rename, delete | the menus of a folder and of a file; MCP update-folder | `notion-axi folder remove <folder> <item>`, `notion-axi folder rename <folder> <title>`, `notion-axi folder delete <folder>` | covered | fixtures: folder-subtree, folder-records, transact; test: "take items out, rename and delete"; live: 2026-12-24 |

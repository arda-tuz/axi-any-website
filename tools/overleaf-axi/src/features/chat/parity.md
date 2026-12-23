# chat: Chat

| ID | Feature | Where on the page | Command | Status | Evidence |
|---|---|---|---|---|---|
| chat-read | Read the chat of a project | The editor, Chat | `overleaf-axi chat list <project>` | covered | fixtures: chat; test: "the chat is read newest first, exactly as many as asked for, and to its end"; live: 2026-12-23 |
| chat-write | Write, change and delete a message | The editor, Chat, the box; a message, More | `overleaf-axi chat send <project> <text>`, `overleaf-axi chat edit <project> <message> <text>`, `overleaf-axi chat delete <project> <message>` | covered | fixtures: chat-send, chat-edit, chat-delete; test: "a message is written, changed and deleted, also one far down"; live: 2026-12-23 |

# inbox: Notifications

| ID | Feature | Where on the page | Command | Status | Evidence |
|---|---|---|---|---|---|
| inbox-list | Read the notifications, all, unread, archived, mentions, comments | sidebar, Inbox, and its filter | `notion-axi inbox`, `notion-axi inbox --unread`, `notion-axi inbox --archived` | covered | fixtures: notifications; test: "the inbox: unread ones on top, who and where in words, the text, and one the page has no words for"; live: 2026-12-24 |
| inbox-view | Read one notification whole | Inbox, a notification | `notion-axi inbox view <id>` | covered | fixtures: notifications; test: "the inbox: unread ones on top, who and where in words, the text, and one the page has no words for"; live: 2026-12-24 |
| inbox-mark | Mark as read or unread, archive and put back | Inbox, the menu of a notification | `notion-axi inbox read <id>`, `notion-axi inbox unread <id>`, `notion-axi inbox archive <id>`, `notion-axi inbox unarchive <id>` | covered | fixtures: notifications; test: "read, unread, archive and back, with what a group holds"; live: 2026-12-24 |
| inbox-all | Mark or archive all at once | Inbox, Mark all as read, Archive all | `notion-axi inbox read --all`, `notion-axi inbox archive --all` | built: account-change | fixtures: notification-ids; test: "all at once: the unread ones of the inbox, those of followed pages apart" |

`--all` was tried live as a dry run only: it would change the owner's real notifications. The home view of the tool shows the number of unread ones and the newest three (`unread-count`).

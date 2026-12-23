# Substack: scope

## Purpose

An agent reads and acts on Substack for the owner, on the owner's own signed-in account, instead of driving a browser:
what is new in the feed and the inbox, posts with their comments, notes, people, publications, chats, messages, search.
The scope is the whole site as this account sees it.

## Terms

| Term on the page | What it is |
|---|---|
| Publication | A newsletter with a host of its own (`<name>.substack.com`, or its own domain) |
| Post | An article of a publication, `p-<id>` here |
| Note | A short text in the feed, `c-<id>` here. A comment under a post is the same thing with a post above it |
| Restack | Show a post or note to the own followers, with or without words |
| Chat, thread, reply | A publication's chat (`ch-`), an opening message in it (`cp-`), an answer (`cr-`) |
| Subscribe, follow | Subscribing is to a publication (free or paid), following is to a person |

## Test area

There is no test space on Substack. Live tests run on the account of whoever develops, with content that says it is a test and is
deleted at once, and with pairs that leave nothing behind (like and unlike, follow and unfollow). The state before a write is read
first, and every write is undone in the same minute.

## Left out

| What | Why |
|---|---|
| Closing or pausing the account, signing in and out, password, two-step code, e-mail address, profile picture | Account upkeep, not a task for an agent |
| Paying: paid subscriptions, gifts, founding plans | The owner pays, in the browser |
| Reporting somebody to Substack's moderation | A report accuses a real person and cannot be tried without doing so |
| Live video as a speaker | Needs a camera and a microphone |
| Scan for AI text (the menu of a post or note) | A guess about somebody's writing; an agent reads the text itself |
| Save as image, Save link (the menu of a note) | A picture of a note, and its address on the clipboard; the address is `page` in every answer |
| Hide chat (a chat in the feed) | Changes only what the feed of the page shows; `chat mute` stops the notifications |
| Theme: light, dark, automatic | Changes only how the page looks |
| Disable emails, Delete notes (Settings) | Both act on everything at once: `pub emails-off` and `note delete` do it for one, so that nothing goes that was not named |

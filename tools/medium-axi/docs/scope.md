# Medium: scope

## Purpose

An agent reads and acts on Medium for the owner, on the owner's own signed-in account: stories, writers, publications,
topics, search, the library, the notifications, and the owner's own drafts and stories.

## Terms

| Term on the page | What it is |
|---|---|
| Story | An article. Its id is the end of its link |
| Member story | For paying readers; everybody else sees its start |
| Response | A comment under a story; it is a story with an id of its own |
| Clap | Applause, 1 to 50 of one reader for a story |
| Repost | Show a story to the own followers, with or without a note |
| Publication | A magazine of several writers, `/<name>` or a domain of its own |
| Topic | A tag of stories, `/tag/<topic>` |
| List | Saved stories under a name; "Reading list" always exists |

## Test area

There is no test space on Medium. Live tests run on the account of whoever develops, with content that says it is a test, published
without the mail to subscribers and deleted at once, and with pairs that leave nothing behind (follow and unfollow).

## Left out

| What | Why |
|---|---|
| Deleting or deactivating the account, signing in and out, password, e-mail address, profile picture | Account upkeep, not a task for an agent |
| Paying: membership, gifts, tips | The owner pays, in the browser |
| Reporting a story or a person | It accuses a real person and cannot be tried without doing so |
| Listen to a story | An agent reads the text |
| Copy link, share to other sites | The link is `page` in every answer |
| Play Games, the app, the help pages | Not Medium's stories |
| Changing a setting | A click on the page that `settings view` opens; none was tried live |

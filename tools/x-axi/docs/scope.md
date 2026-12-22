# X: scope

## Purpose

An agent reads X and acts on it for the owner of the account, on the owner's own signed-in account. Built first is what an agent
does often: the home feed, bookmarks and folders, posts with everything in them, comments, people, likes and follows, posting,
messages, notifications, articles, search, lists, communities, trends, drafts.

## Left out

| Feature | Why |
|---|---|
| Sign in, sign out | The session is taken from the browser |
| Delete, deactivate or suspend the account; profile, photo, password and account settings | Account upkeep, not a task for an agent |
| Clear all bookmarks, clear the history | One click removes everything and nothing brings it back |
| Analytics, Creator Studio, Grok, calls | Not built. Somebody who needs them can add them |
| Report a post or a person, embed a post, "not helpful", reply limits by region | Rare, and quicker in the page |

## Terms

| Term on the page | What it is |
|---|---|
| Post | one entry; the code still says `tweet` |
| Repost, quote | a repost shares a post unchanged; a quote is a new post with the other one inside |
| Reply, comment | a post that answers another one |
| For you, Following | the two fixed tabs of Home; the others are pinned topic or list tabs |
| Bookmarks, folder | saved posts; a folder is a named subset, a post can be in several |
| Chat | direct messages; new conversations are end-to-end encrypted, old ones are not |
| Article | long text with headings and pictures that hangs on a post |

## Test area

Live tests run on the account of whoever develops, and only on what the test itself makes: a post whose text says it is a test, one
bookmark folder, a private list, a message to the own account; for a follow, one large official account, unfollowed at once. Each
write is undone and read back. Other people's posts and existing bookmarks, follows and posts are never written to. A write that
reaches other people is tested against the fake only.

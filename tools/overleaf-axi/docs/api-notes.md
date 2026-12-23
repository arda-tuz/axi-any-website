# Overleaf: how its API works

What was learned about the site's own HTTP API while building this tool. Never write a cookie, a token, a name or any other
captured value here.

## Origins

| Origin | What it serves | Gets the session cookie |
|---|---|---|
| `https://www.overleaf.com` | the pages, the API, the live channel, the gallery, the help on LaTeX | yes |
| `https://compiles.overleafusercontent.com` | what a compile made, under an address nobody can guess | no |
| `https://sk53gl4jly-dsn.algolia.net` | the search of help and gallery | no |
| `https://docs.overleaf.com` | the help on the editor, as Markdown under the address with `.md` | no |
| `https://cdn.overleaf.com` | program files | no |

## Session

- The cookie `overleaf_session2` makes a session. Every write carries `x-csrf-token` from `ol-csrfToken` of `/project`; it
  lasts as long as the session. A wrong token: 403, text `Forbidden`.
- Signed out: 401 with JSON for a data request, 302 to `/login` for a page.
- `GET /user/personal_info` says who is signed in.
- The page sends `x-csrf-token` alone; nothing on the site tells a program from the page.

## Request styles

REST with JSON. Writes answer 204, or 200 with the text `OK`, or the object. Two things are different:

**The live channel.** Ids of files and folders, a document with the places of its comments, and any change inside a text exist
only in socket.io 0.9 at `/socket.io/1/`. Its plain-request form is used: `GET /socket.io/1/?projectId=` gives a number, then one
waiting `GET /socket.io/1/xhr-polling/<number>` brings the next messages and a `POST` there sends one. The first message is
`joinProjectResponse` with the whole tree. `joinDoc` gives the lines, the version and the ranges; `applyOtUpdate` takes
`{doc, op, v}`. Success is `6:::<n>` and then `otUpdateApplied`; a wrong op gets no answer or `7:::1+0`. Texts come as the
bytes of their UTF-8, one character per byte; places count UTF-16 units.

**Pages.** Settings of the editor, own words, TeX Live versions and languages stand in `<meta name="ol-...">` of a project's page.

## The error envelope

Plain text (`file already exists`, `invalid element name`), `{message}` (a text or `{text, type}`), `{error}` or `{errorReason}`.

| Case | Answer |
|---|---|
| A project or file that does not exist | 404 with a page |
| An id that is no id | 404 `{"error":"Validation error..."}` |
| A setting with an unknown value | 500 without a word |
| A version that does not exist | 500 |
| A mistake in LaTeX, on export | 422 with a text |
| Something the plan does not allow | 403 |
| An invitation that is not sent | 200 `{invite: null, error: "cannot_invite_self"}`; a bad address 400 `{errorReason: "invalid_email"}` |

## Lists

`POST /api/project` gives all projects at once with `totalSize`. The history pages by `before` and `nextBeforeTimestamp`, the chat
by `before` (50 messages, newest first), bibliography and library by `cursor` and `nextCursor`, the gallery by numbered pages of
nine, Algolia by `offset` and `length` up to 1000.

## Rate limits

429 after many writes in a short time; reads were not limited at the pace of this tool. A request takes about 0.2 s, the first
one about 1 s.

## What marks something as read

Nothing. A project opened over the live channel shows the account among those who are there for up to a minute.

## Surprises

- A text uploaded over an existing one is compared by Overleaf itself: comments on words that stay keep them. But it undoes what
  somebody typed since that text was read, and the page then says "Document Updated Externally". So `sync push` changes texts over
  the live channel; `files write`, which means the whole text, uploads.
- On the live channel a comment loses the words that a change deletes, also when the same change puts them back.
- One change with 35,000 places was accepted and broke the history, zip and compile of the project for good; a message of 2 MB
  closes the channel. Large changes go in parts.
- `add-bibtex-entry` answers a key that the .bib file has already as if it had added the entry, and adds nothing.
- An uploaded text that holds an emoji becomes a file that cannot be edited.
- The index behind `GET /project/<id>/references` follows a change some seconds later, and a value that is a word of BibTeX
  (`month = oct`) is empty there. `edit-reference` writes the entry anew from that index and would lose it: the tool changes the text.
- The history joins some minutes of work into one entry; the versions inside it exist.
- The first message of a comment creates the thread under an id that the client makes (24 hexadecimal digits); then the mark goes
  into the text with an op `{p, c, t}`. A deleted mark leaves the thread.
- `output.zip` is answered on the main host only; the other output files need `clsiserverid` and `compileGroup`.
- `POST /project/new/template` answers with a redirect to the new project.
- Pages of `docs.overleaf.com` end with a part that tells programs to send questions to GitBook's assistant. It is page text for
  other tools; it is cut off and not followed.

## Seen and not used

`track-changes/on_for` for single guests, `/project/<id>/edit-reference` (see above), `/project/<id>/doc/<doc>/metadata` (labels
and packages for suggestions while typing), `/user/projects` (names only), `/spelling/check` (the page checks by itself), the
position of other people's cursors.

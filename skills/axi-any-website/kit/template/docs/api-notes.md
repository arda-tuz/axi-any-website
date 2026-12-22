# __SITE_NAME__: how its API works

What was learned about the site's own HTTP API while building this tool. Write a fact here the
moment it is confirmed, with the fixture that shows it; the maintain skill sends the next
maintainer to this file first. Never write a cookie, a token, a name or any other captured value.

## Origins

| Origin | What it serves | Gets the session cookies |
|---|---|---|
| `__ORIGIN__` | (the page and its API) | yes |

## Session

- Cookies that make a session: (which ones; `session.requiredCookies` in `src/site.ts`)
- Tokens the page sends besides cookies: (name, where it is sent, where a fresh one comes from)
- How the site says "signed out": (status, redirect, envelope; `signedOut` in `src/site.ts`)
- How long a session lives, as observed:

## Request styles

Which of REST, RPC over one URL, GraphQL, form posts and multipart uploads the page uses, and for what.

## The error envelope

What a refused request looks like (`errorOf` in `src/site.ts`).

## Lists

How paging works (offset, cursor, page number), whether the site gives a total, the largest page it accepts.

## Rate limits

What was observed (status, `retry-after`), and what a polite pace is.

## Surprises

Anything that cost time: a field that means something else than its name, an endpoint that answers 200 with an error inside, a write that takes effect late.

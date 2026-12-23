# Fixture format, version 1

A fixture is one request the page was seen sending, as names and shapes, plus a synthesized answer: the real
structure with invented values. The capture instrument writes fixtures (`recon fixture`); the kit reads them in three places:

- the fake server of a generated project serves them (`axi-site-kit/testing`),
- `site-kit verify-params` compares the requests the CLI sends with them,
- `site-kit baseline` builds the response contracts of `contract/baseline.json` from them.

One fixture is one JSON file, `<id>.json`, UTF-8, in a fixtures folder of the project: `fixtures/` for the site's
foundation, `src/features/<group>/fixtures/` for a feature group. Ids are unique across all folders. A reader MUST ignore members it
does not know, at every level, so a writer may add members without a new version. A change in the meaning of a
member listed here needs `fixture_version: 2`.

## The file

```json
{
  "fixture_version": 1,
  "id": "books-list",
  "feature": "Catalogue: the list of books",
  "captured_at": "2026-12-15T09:12:44Z",
  "request": {
    "method": "GET",
    "origin": "https://bookshop.example",
    "path": "/api/books/{id}/reviews",
    "query": { "limit": "string", "offset": "string" },
    "discriminator": null,
    "headers": ["accept", "x-csrf-token"],
    "body": { "kind": "none", "shape": null }
  },
  "response": {
    "status": 200,
    "headers": { "content-type": "application/json" },
    "body_kind": "json",
    "body": { "total": 2, "items": [{ "id": "r1", "stars": 5 }, { "id": "r2", "stars": 4 }] },
    "shape": { "total": "number", "items": [{ "id": "string", "stars": "number" }] }
  }
}
```

| Member | Required | Meaning |
|---|---|---|
| `fixture_version` | yes | The integer `1`. |
| `id` | yes | Unique in the folder; `[a-z0-9][a-z0-9._-]*`; equal to the file name without `.json`. Parity rows and the allowlist name fixtures by it. |
| `feature` | no | Free text: the feature of the page this request belongs to. |
| `captured_at` | no | ISO 8601 time of the capture. |
| `request.method` | yes | Upper-case HTTP method. |
| `request.origin` | yes | `scheme://host[:port]` the page sent the request to. A site may use several origins; each one a CLI talks to is declared in its `defineSite` (`origin` or `hosts`). |
| `request.path` | yes | The URL path as a template: a segment that varies is written `{name}`. The name is free; only the position counts. No query string. |
| `request.query` | no (default `{}`) | Query parameter name to shape. A parameter is `"string"`, a repeated parameter `["string"]`. When several captures of one request were merged, a parameter that was not in all of them is written with a trailing `?` (`"q?"`), like an optional key of a shape. |
| `request.discriminator` | no (default `null`) | What tells requests of one URL apart, when the URL alone does not: `{ "in": "query" \| "body" \| "header", "key": "...", "value": "..." }`. For `body`, `key` is a dot path into a JSON or form body (`method`, `operationName`, `data.type`). For `header`, `key` is lower case. Typical: the RPC method name, the GraphQL operation name. The value is a name the site defined, never user data. |
| `request.headers` | no (default `[]`) | Lower-case header NAMES the page sent. Never values. |
| `request.effect` | no (no default) | `"read"`, `"write"` or `"unknown"`: what the capture says this request does to the site. `"read"`: it only fetched data. `"write"`: it changed something on the site (the person capturing marked it so, or the method says so). `"unknown"`: the capture cannot tell (typically a POST to a single RPC or GraphQL URL that nobody marked). When the member is absent the fixture gives no verdict. `site-kit verify-params` prints every disagreement between this member and the operation's own declaration, and fails for one case only: the capture says `"write"` and the operation is declared as a read (a read is retried automatically; a write must never be). Any other value is a format error. |
| `request.body.kind` | no (default `none`) | `none`, `json`, `form` (URL-encoded), `multipart`, `text`, `binary`. |
| `request.body.shape` | no (default `null`) | The shape of the body (below). For `form`: an object of field name to `"string"`. For `multipart`: field name to `"string"` or `"file"`. `null` for `none`, `text`, `binary`. |
| `response.status` | yes | The HTTP status the page received. |
| `response.headers` | no (default `{}`) | Lower-case name to value, only headers that carry no session and no user data: `content-type`, `etag`, `accept-ranges`, `content-disposition`, `location`, `retry-after`, `cache-control`. Never `set-cookie`. |
| `response.body_kind` | yes | `json`, `text`, `base64` (binary, encoded) or `none`. |
| `response.body` | yes unless `none` | A SYNTHESIZED body: same structure as the real one, invented values. A JSON value for `json`; a string for `text` and `base64`. |
| `response.refused` | no | `true`: the status is 2xx, but the body is the site's refusal (`{"error": "..."}`). Like an error status, it is served only when a test selects it, and it is in no contract. |
| `response.shape` | yes for `json`, else `null` | The contract shape of the REAL response body. |

A fixture is test data, kept shareable: it holds no cookie or token value, no header value of the request and
no real record (names, addresses, ids, text a user wrote). Names, shapes and a synthesized answer are enough for
all three readers. The capture ledger it was made from is raw and stays local.

## Shapes (normative)

A shape describes the types of a JSON value and nothing of its content: no lengths, no counts, no values.

| JSON value | Shape |
|---|---|
| `null` | `"null"` |
| `true`, `false` | `"boolean"` |
| any number | `"number"` |
| any string | `"string"` |
| an object | an object with the same keys, each value replaced by its shape |
| an empty array | `[]` |
| a non-empty array | `[S]`, where `S` is the merge of the shapes of all its elements |

Merging two shapes `A` and `B`:

1. Equal shapes merge to themselves.
2. Two objects merge key by key. A key that only one of them has becomes optional and is written with a
   trailing `?` (`"note?"`); a key both have is merged recursively. An optional key stays optional.
3. Two arrays merge to `[merge of their element shapes]`; `[]` merges to the other one.
4. `"null"` merged with an object or an array gives that object or array (null says nothing about structure).
5. Anything else merges to a union of kind names, sorted and joined with `|`: `"null|string"`,
   `"number|string"`, `"array|object"`. The kinds are `array`, `boolean`, `null`, `number`, `object`, `string`.
   A union names kinds only; the structure of an object or array in it is dropped.

A key that itself ends in `?` cannot be expressed; such a member is left out of the shape.

Examples (value on the left, its shape on the right):

| Value | Shape |
|---|---|
| `{"id": 7, "title": "Dune", "tags": []}` | `{"id": "number", "title": "string", "tags": []}` |
| `[1, 2, 3]` | `["number"]` |
| `[1, "a", null]` | `["null\|number\|string"]` |
| `[{"id": 1, "note": "x"}, {"id": 2}]` | `[{"id": "number", "note?": "string"}]` |
| `[{"author": null}, {"author": {"name": "A"}}]` | `[{"author": {"name": "string"}}]` |
| `{"a": [[1], []]}` | `{"a": [["number"]]}` |
| `[{"v": 1}, {"v": [1]}]` | `[{"v": "array\|number"}]` |

When recon saw the same request several times it may merge the shapes of all the answers into `response.shape`
(rule 2 then marks the members that were not always there as optional). That makes the contract less brittle
and is recommended.

### When a value conforms to a shape

The kit uses one rule everywhere (fixture loading, the fake server's own answers, `doctor`):

- `"null"` or `[]` on either side: conforms (nothing is known).
- A union: the value's kind must be one of the named kinds.
- Object against object: every key of the shape that is not optional must be in the value; keys both have
  are checked recursively; keys only the value has are ignored (a site that adds a member has not broken anything).
- Array against array: the merged element shape of the value is checked against the element shape. An element
  that lacks a non-optional key is a violation.
- Any other difference in kind is a violation.

A loader rejects a fixture whose `response.body` does not conform to its own `response.shape`: the fake server
would otherwise serve answers the real site never gives.

## Matching a request to a fixture

The fake server and `verify-params` share one definition of request identity:

1. same `method`;
2. same `origin`;
3. the request's path fits `request.path` (each `{name}` matches one non-empty segment, or the part of one it stands for, as in `c-{id}`; everything else literally);
4. if the fixture has a `discriminator`, the request carries that value in that place.

When several fixtures fit, the more specific one wins: more literal path segments first, then a discriminator,
then the one whose `request.query` key set is closest to the request's. So two fixtures of `GET /api/books`, one
captured with `q` and one without, are both usable and each answers the request that looks like it.

Two feature groups may each hold a fixture of the same request. In the run of the whole project, where the
fixtures of all groups are loaded, a group's test file gets the answers of its own check: its own group's
fixtures and the site's (`fixtures/`) come before every other group's, and its own wins a tie with the site's.
A request several groups need is better captured once, in `fixtures/`, with the behaviour each group needs in
that group's `fake.ts`: handlers of one fixture chain, and one that returns `undefined` passes the request on.

A fixture whose `response.status` is outside 200 to 299 is a case, not the endpoint: the fake server lets it
answer only while a test has selected it (`fake.select("<id>")`, for the next request or the next N), and a
selected fixture that fits wins over every other. So the captured 404 of an endpoint can live next to its
captured 200, whatever the file names are. Give the two different ids (`book-get`, `book-get-404`).

## What `verify-params` compares

For every request the fake server received in the end-to-end run and matched to a fixture:

- the query keys must be the fixture's (a key written `name?` may be present or absent);
- the body kind must be the same, and the body keys must be the fixture's, at every depth, with the same kinds
  (`"*"` in the fixture is a map: any key, each value of that shape; an optional key `name?` may be absent; `"null"` says nothing about a kind; a file part of a multipart body is `"file"`);
- for the upload of a file's bytes (`binary`) no header may be sent that the fixture does not name, with the same exceptions as below;
- every header the fixture names must have been sent, whatever its name, except the ones the HTTP runtime
  sets by itself or that carry the session: `accept`, `accept-encoding`, `accept-language`, `cache-control`,
  `connection`, `content-length`, `content-type`, `cookie`, `dnt`, `host`, `if-modified-since`,
  `if-none-match`, `if-range`, `origin`, `pragma`, `priority`, `range`, `referer`, `te`,
  `upgrade-insecure-requests`, `user-agent`, every `sec-...` and every `:pseudo` header. (The kit sends no `sec-...` header at all.) So list in
  `request.headers` what the page's own code set (`x-csrf-token`, `csrf-token`, `client-version`,
  `authorization`); a full browser export does no harm.

Apart from the recorded run, `verify-params` compares each operation with `request.effect` of the fixtures
that back it: it prints every disagreement, and fails when a fixture says `"write"` and the operation is
declared as a read.

A request no fixture matches, a fixture no request matched, and an operation no fixture backs are failures.
So the more exactly a fixture describes what the page sends (one fixture per form of a request, or one merged
fixture with its optional keys marked), the more exactly the generated CLI is held to it.

## The other kinds, by example

RPC over one URL, the method in the body:

```json
"request": {
  "method": "POST", "origin": "https://bookshop.example", "path": "/rpc",
  "discriminator": { "in": "body", "key": "method", "value": "session.whoami" },
  "headers": ["content-type"],
  "body": { "kind": "json", "shape": { "method": "string", "params": {} } }
}
```

GraphQL:

```json
"request": {
  "method": "POST", "origin": "https://bookshop.example", "path": "/graphql",
  "discriminator": { "in": "body", "key": "operationName", "value": "BookReviews" },
  "body": { "kind": "json", "shape": { "operationName": "string", "query": "string", "variables": { "bookId": "string" } } }
}
```

A file download (`etag` and `accept-ranges` let the fake server answer range requests, so resume can be tested):

```json
"response": {
  "status": 200,
  "headers": { "content-type": "application/pdf", "etag": "\"s-1\"", "accept-ranges": "bytes" },
  "body_kind": "base64", "body": "JVBERi0xLjQK...", "shape": null
}
```

A page or a script bundle (`doctor` and `discover` read them): `"body_kind": "text"`, the body a string, `shape` `null`.

## Page fixtures: data inside the document

Many sites ship data in the HTML itself: a script variable (`const USER = {...}`), a JSON script tag
(`<script id="__NEXT_DATA__" type="application/json">`), an attribute (`<div id="app" data-page="{...}">`).
No request carries that data, so the capture of the DOCUMENT is its fixture. A page fixture is an ordinary
fixture of the navigation request (`GET`, `body.kind` `none`, `response.body_kind` `text`, `response.shape`
`null`) with one more member, `response.page`:

```json
{
  "fixture_version": 1,
  "id": "page-shelf",
  "feature": "Shelf page: the shelf and its books are inline data of the document",
  "request": {
    "method": "GET", "origin": "https://bookshop.example", "path": "/shelves/{id}",
    "query": {}, "discriminator": null, "headers": ["accept", "cookie"], "effect": "read",
    "body": { "kind": "none", "shape": null }
  },
  "response": {
    "status": 200,
    "headers": { "content-type": "text/html; charset=utf-8" },
    "body_kind": "text",
    "body": "<!doctype html><html><head><script>var SHELF = {\"id\":\"s-1\",\"name\":\"Fiction\"};</script></head><body><script id=\"__DATA__\" type=\"application/json\">{\"props\":{\"books\":[{\"id\":\"b-1\",\"title\":\"A\"}]}}</script></body></html>",
    "shape": null,
    "page": {
      "data": [
        { "from": { "variable": "SHELF" }, "shape": { "id": "string", "name": "string" } },
        { "from": { "script": "__DATA__" }, "at": "props", "shape": { "books": [{ "id": "string", "title": "string" }] } }
      ]
    }
  }
}
```

| Member | Required | Meaning |
|---|---|---|
| `response.page.data` | yes, non-empty, in a page fixture | The data spots of the document, one entry each. |
| `data[].from` | yes | Where the spot is: exactly one of the three locators below. |
| `data[].at` | no | Dot path inside the parsed value (`props.pageProps`); `shape` then describes the value at that path. Absent: the whole value. |
| `data[].shape` | yes | The contract shape of the REAL value of the spot (after `at`), by the shape rules above. |

The three locators (a closed list; a reader rejects any other):

| `from` | The spot | How the value is read |
|---|---|---|
| `{ "variable": "NAME" }` | An inline script assigns a JSON value to `NAME`: `const NAME = ...`, `let`, `var`, `NAME = ...`, `window.NAME = ...`, `window["NAME"] = ...`, `self.NAME = ...`, `globalThis.NAME = ...` | The first such assignment in the document, scripts in document order. The value is the balanced JSON object or array that follows the `=`, or `JSON.parse("...")` / `JSON.parse('...')` of one string literal. It must be valid JSON: a JavaScript literal with unquoted keys is not a spot (fetch the page with a `page` operation and extract in the command). |
| `{ "script": "ID" }` | `<script id="ID" ...>` whose text is JSON (`__NEXT_DATA__`, hydration blobs, `application/json`, `application/ld+json`) | The text of the first script element with that id, parsed as JSON. |
| `{ "attribute": "NAME" }`, optionally with `"element": "ID"` | An HTML attribute whose value is JSON (`data-page`, `data-props`) | The first element that carries the attribute (the element with that id when `element` is given); the value is HTML-entity-decoded, then parsed as JSON. |

Rules for the writer (`recon fixture --page`):

- `response.body` is the document with its REAL structure around the spots and INVENTED values inside them:
  the same script tags, ids, variable names and assignment forms, each spot holding a synthesized value
  that conforms to its `shape`. Everything that is not needed to find a spot (markup, text, other scripts)
  may be dropped; a script `src` the surface reader needs may stay.
- A reader loads the fixture only when every spot can be read from `response.body` by the rule of its
  locator and the value conforms to the spot's `shape`. So a page fixture proves that its locators work.
- Keys that vary or look like ids are written as a map (see "Maps" below), never as required keys.
- One fixture per document form. Two spots of one document belong to one fixture, not to two.

How the kit uses it: a page-data operation (`pageData(path, { data: { shelf: { variable: "SHELF" },
books: { script: "__DATA__", at: "props.books" } }, requires })`) is backed by a page fixture of the same
method, origin and path. Each spot the operation reads must be recorded in the fixture: same locator, and
the fixture's `at` equal to the operation's or a prefix of it. The operation's answer is one object keyed
by the operation's own spot names; its contract in `contract/baseline.json` is built from the spots'
shapes, `requires` is checked on it, and a spot that is gone from the live document is the site's CHANGED
error, exactly as for a JSON operation. The fake serves `response.body`; a handler that builds the
document itself is checked against the spots' shapes.

## A discriminator the request carries in two places

Some RPC styles send the method name in the query AND in the body. A fixture names one place. A reader
treats a fixture discriminator and an operation discriminator as the same identity when key and value are
equal and the operation also carries that key with that value in the place the fixture names (its fixed
query, body or header). Writers should name the body when the body carries the value (`"in": "body"`),
else the query, else the header.

## Maps

An object whose keys are data, not field names (keyed by ids, by names a user chose, by dates), is a map.
Its shape is written with the single key `"*"`: `{ "*": S }`, where `S` is the merge of the shapes of all
its values (`{ "*": "null" }` for an empty map when nothing is known). A value conforms to a map shape when
it is an object and every one of its values conforms to `S`; no key is required. A writer must use the map
form when the key sets of two captures of the same object differ, or when every key looks like an id (only
digits, a UUID, a long hex or base-36 string) and there are at least two of them; a synthesized body then
carries invented keys. `shapeOf` of the kit applies the second rule by itself; `mergeShapes` of a map with
an object merges the object's values into `S`.

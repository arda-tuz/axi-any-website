# Overleaf: what needs a browser

What the page offers and `overleaf-axi` cannot do over plain HTTP, written so that a person or a
browser-driving agent can do it instead. One section per feature row with the status
`needs-browser`. A feature group keeps its sections next to its code, in
`src/features/<group>/needs-browser.md`; a row that belongs to no group has its section here.
`npm run build:skills` assembles all of them into `skills/overleaf-axi/needs-browser.md`, which is
installed with the usage skill, and `overleaf-axi coverage --json` returns them as data.

## The format (fixed, and checked by `site-kit verify-parity`)

```
## <row id>: <feature>

where: <the page and the control>
why: <why plain HTTP cannot do it>
steps:
1. <the first step in the browser>
2. <the next step>
inputs: <what the caller has to supply>
verify: <how to see that it worked>
axi_help: <which commands of the tool help before or after>
```

Every field is required and non-empty, and `steps` is a numbered list. A `needs-browser` row
without a complete section fails the check, and so does a section without its row.

A command can do the part before the browser: `defineHandOver` checks the input and prints the page, the
steps and the command that reads the result back. Name it in the row. When the steps were followed on the
live site, write `steps followed: YYYY-MM-DD` into the row's evidence; without it they are written only.

Sections of rows that belong to no group follow below this line.

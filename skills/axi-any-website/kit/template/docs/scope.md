# __SITE_NAME__: scope

Written in phase 0, with the user, before anything is built. The scope of the tool is the whole
site: every feature the page offers becomes a row of the inventory, and each row is built unless
this account lacks the permission (`needs-role`) or plain HTTP cannot do it (`needs-browser`).
This file holds what the inventory cannot: why the user wants the tool, the site's own words,
and where a live write harms nobody.

## Purpose

What the user wants to do with __SITE_NAME__ from an agent session, in their own words.

## Terms

The site's own words for its things (what the page calls a list, an item, a section), so that
commands and output use them.

| Term on the page | What it is |
|---|---|

## Test area

The place on the site where a write of the tool harms nobody (a test space, a private item, a
draft), or "none". A write command is compared live there. A write that would reach real people
outside it is `built: reaches-people`, one that would change the account itself is
`built: account-change`: both are built and tested against the fake only.

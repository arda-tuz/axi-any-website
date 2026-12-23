# search: what needs a browser

## search-all: Search stories, people, publications, topics, lists

where: `/search`
why: Medium answers a program with 403 (a check for browsers stands before its pages); only its feeds are open. The tool does not imitate a browser.
steps:
1. Run `medium-axi search "herb garden" --in people` with your own values. It sends nothing to Medium and exits with 1 and `code: NEEDS_BROWSER`. It prints `batch`: the steps below as ONE browser_batch call. Send that first, word for word; the steps are for where it stops.
2. Open `page` in the browser that is signed in to Medium
3. Read the rows, scroll down until 20 stand there or none come any more
inputs: The words, and where to look.
verify: The answer of the last call of `batch` is the content.
axi_help: `story view`, `people posts`, `pub posts`, `topic posts` and `library list` open what was found.

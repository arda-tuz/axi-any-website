# library: what needs a browser

## library-lists: The own lists, and the stories of a list

where: `/me/lists`; the page of a list
why: Medium answers a program with 403 (a check for browsers stands before its pages); only its feeds are open. The tool does not imitate a browser.
steps:
1. Run `medium-axi library lists` with your own values. It sends nothing to Medium and exits with 1 and `code: NEEDS_BROWSER`. It prints `batch`: the steps below as ONE browser_batch call. Send that first, word for word; the steps are for where it stops.
2. Open `page` in the browser that is signed in to Medium
3. Read the rows, scroll down until 50 stand there or none come any more
inputs: For `list` the link of the list, or `reading-list`.
verify: The answer of the last call of `batch` is the content.
axi_help: `medium-axi story save <story> --list <name>` puts a story into a list.

## library-tabs: Saved lists, highlights, reading history, own responses

where: `/me/lists`, the tabs
why: Medium answers a program with 403 (a check for browsers stands before its pages); only its feeds are open. The tool does not imitate a browser.
steps:
1. Run `medium-axi library history` with your own values. It sends nothing to Medium and exits with 1 and `code: NEEDS_BROWSER`. It prints `batch`: the steps below as ONE browser_batch call. Send that first, word for word; the steps are for where it stops.
2. Open `page` in the browser that is signed in to Medium
3. Read the rows, scroll down until 20 stand there or none come any more
inputs: Nothing.
verify: The answer of the last call of `batch` is the content.
axi_help: `medium-axi library forget <story>` takes one story out of the history.

## library-edit: Make, change and delete a list

where: `/me/lists`, New list; a list, the three dots
why: Medium answers a program with 403 (a check for browsers stands before its pages); only its feeds are open. The tool does not imitate a browser.
steps:
1. Run `medium-axi library new-list --name Agents --private` with your own values. It sends nothing to Medium and exits with 1 and `code: NEEDS_BROWSER`. It prints `batch`: the steps below as ONE browser_batch call. Send that first, word for word; the steps are for where it stops.
2. Open `page` in the browser that is signed in to Medium
3. Press 'New list'
4. Write 'Agents' into 'Give it a name'
5. Tick 'Make it private'
6. Press 'Create'
inputs: The name, the description, who sees it; the link of an existing list.
verify: `batch` of `new-list` ends with `made: <address>`.
axi_help: `medium-axi library lists` shows the lists.

## library-keep: Save a list of somebody else, and let it go

where: the page of a list, the bookmark
why: Medium answers a program with 403 (a check for browsers stands before its pages); only its feeds are open. The tool does not imitate a browser.
steps:
1. Run `medium-axi library save-list https://medium.com/@me/list/agents-0a1b2c3d4e5f` with your own values. It sends nothing to Medium and exits with 1 and `code: NEEDS_BROWSER`. It prints `batch`: the steps below as ONE browser_batch call. Send that first, word for word; the steps are for where it stops.
2. Open `page` in the browser that is signed in to Medium
3. Press 'Save list' once. The button is then called 'Remove from Your library'; when it is called that already, it is done and nothing is pressed
inputs: The link of the list.
verify: `batch` ends with `done`, or with `already so`.
axi_help: `medium-axi library saved` lists them.

## library-forget: Take one story out of the reading history

where: `/me/lists/reading-history`
why: Medium answers a program with 403 (a check for browsers stands before its pages); only its feeds are open. The tool does not imitate a browser.
steps:
1. Run `medium-axi library forget @ann_reed/0a1b2c3d4e5f` with your own values. It sends nothing to Medium and exits with 1 and `code: NEEDS_BROWSER`. It prints `batch`: the steps below as ONE browser_batch call. Send that first, word for word; the steps are for where it stops.
2. Open `page` in the browser that is signed in to Medium
3. Find the story whose link ends with 0a1b2c3d4e5f
4. Press 'Remove from reading history' beside it
inputs: The story.
verify: `medium-axi library history` lacks it. The page itself keeps the row until it is loaded again.
axi_help: `medium-axi library history` lists them.

## library-clear: Empty the reading history

where: `/me/lists/reading-history`, Clear history
why: Medium answers a program with 403 (a check for browsers stands before its pages); only its feeds are open. The tool does not imitate a browser.
steps:
1. Run `medium-axi library clear-history` with your own values. It sends nothing to Medium and exits with 1 and `code: NEEDS_BROWSER`. It prints `batch`: the steps below as ONE browser_batch call. Send that first, word for word; the steps are for where it stops.
2. Open `page` in the browser that is signed in to Medium
3. Press 'Clear history'
4. Confirm
inputs: Nothing.
verify: `medium-axi library history` answers `0 rows`.
axi_help: There is no way back.

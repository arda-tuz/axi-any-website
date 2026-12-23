# topic: what needs a browser

## topic-stories: The recommended stories of a topic, and its archive

where: `/tag/<topic>/recommended`, `/archive`
why: Medium answers a program with 403 (a check for browsers stands before its pages); only its feeds are open. The tool does not imitate a browser.
steps:
1. Run `medium-axi topic stories herbs --year 2025` with your own values. It sends nothing to Medium and exits with 1 and `code: NEEDS_BROWSER`. It prints `batch`: the steps below as ONE browser_batch call. Send that first, word for word; the steps are for where it stops.
2. Open `page` in the browser that is signed in to Medium
3. Read the rows, scroll down until 20 stand there or none come any more
inputs: The topic, and the year or month.
verify: The answer of the last call of `batch` is the content.
axi_help: `medium-axi topic posts <topic>` has the newest at once, without a browser.

## topic-view: A topic: its numbers and neighbours

where: `/tag/<topic>`
why: Medium answers a program with 403 (a check for browsers stands before its pages); only its feeds are open. The tool does not imitate a browser.
steps:
1. Run `medium-axi topic view herbs` with your own values. It sends nothing to Medium and exits with 1 and `code: NEEDS_BROWSER`. It prints `batch`: the steps below as ONE browser_batch call. Send that first, word for word; the steps are for where it stops.
2. Open `page` in the browser that is signed in to Medium
3. Read the text of the page
inputs: The topic.
verify: The answer of the last call of `batch` is the content.
axi_help: `medium-axi topic follow <topic>` follows it.

## topic-explore: All topics

where: `/explore-topics`
why: Medium answers a program with 403 (a check for browsers stands before its pages); only its feeds are open. The tool does not imitate a browser.
steps:
1. Run `medium-axi topic explore` with your own values. It sends nothing to Medium and exits with 1 and `code: NEEDS_BROWSER`. It prints `batch`: the steps below as ONE browser_batch call. Send that first, word for word; the steps are for where it stops.
2. Open `page` in the browser that is signed in to Medium
3. Read the rows, scroll down until 200 stand there or none come any more
inputs: Nothing.
verify: The answer of the last call of `batch` is the content.
axi_help: `medium-axi topic posts <topic>` opens one.

## topic-follow: Follow and mute a topic, and take both back

where: `/tag/<topic>`, Follow, Mute
why: Medium answers a program with 403 (a check for browsers stands before its pages); only its feeds are open. The tool does not imitate a browser.
steps:
1. Run `medium-axi topic follow herbs` with your own values. It sends nothing to Medium and exits with 1 and `code: NEEDS_BROWSER`. It prints `batch`: the steps below as ONE browser_batch call. Send that first, word for word; the steps are for where it stops.
2. Open `page` in the browser that is signed in to Medium
3. Press 'Follow' once. The button is then called 'Following'; when it is called that already, it is done and nothing is pressed
inputs: The topic.
verify: `batch` ends with `done`, or with `already so`.
axi_help: `medium-axi feed tuning` lists both.

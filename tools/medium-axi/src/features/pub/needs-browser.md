# pub: what needs a browser

## pub-stories: All stories of a publication, older ones too

where: `/<publication>/all`
why: Medium answers a program with 403 (a check for browsers stands before its pages); only its feeds are open. The tool does not imitate a browser.
steps:
1. Run `medium-axi pub stories kitchen-notes --tag soup` with your own values. It sends nothing to Medium and exits with 1 and `code: NEEDS_BROWSER`. It prints `batch`: the steps below as ONE browser_batch call. Send that first, word for word; the steps are for where it stops.
2. Open `page` in the browser that is signed in to Medium
3. Read the rows, scroll down until 20 stand there or none come any more
inputs: The publication, and a topic of it if wanted.
verify: The answer of the last call of `batch` is the content.
axi_help: `medium-axi pub posts <publication>` has the ten newest at once, without a browser.

## pub-view: What a publication is: editors, topics, followers

where: `/<publication>/about`
why: Medium answers a program with 403 (a check for browsers stands before its pages); only its feeds are open. The tool does not imitate a browser.
steps:
1. Run `medium-axi pub view kitchen-notes` with your own values. It sends nothing to Medium and exits with 1 and `code: NEEDS_BROWSER`. It prints `batch`: the steps below as ONE browser_batch call. Send that first, word for word; the steps are for where it stops.
2. Open `page` in the browser that is signed in to Medium
3. Read the text of the page
inputs: The publication.
verify: The answer of the last call of `batch` is the content.
axi_help: `medium-axi pub follow <publication>` follows.

## pub-follow: Follow and stop following

where: the page About, Follow
why: Medium answers a program with 403 (a check for browsers stands before its pages); only its feeds are open. The tool does not imitate a browser.
steps:
1. Run `medium-axi pub follow kitchen-notes` with your own values. It sends nothing to Medium and exits with 1 and `code: NEEDS_BROWSER`. It prints `batch`: the steps below as ONE browser_batch call. Send that first, word for word; the steps are for where it stops.
2. Open `page` in the browser that is signed in to Medium
3. Press 'Follow' once. The button is then called 'Following'; when it is called that already, it is done and nothing is pressed
inputs: The publication.
verify: `batch` ends with `done`, or with `already so`.
axi_help: `medium-axi feed tuning` lists what the owner follows.

## pub-submit: Submit a story to a publication

where: the editor, the three dots, Add to publication
why: Medium answers a program with 403 (a check for browsers stands before its pages); only its feeds are open. The tool does not imitate a browser.
steps:
1. Open the draft at `https://medium.com/p/<id>/submission?submitType=publishing-post&postPublishedType=initial`
2. Choose the publication below Publication
3. Press Submit
inputs: The draft and the publication.
verify: `medium-axi write list --tab submissions` lists it.
axi_help: `medium-axi write new` makes the draft.

# feed: what needs a browser

## feed-home: The home page: For you, Activity

where: `/`
why: Medium answers a program with 403 (a check for browsers stands before its pages); only its feeds are open. The tool does not imitate a browser.
steps:
1. Run `medium-axi feed home` with your own values. It sends nothing to Medium and exits with 1 and `code: NEEDS_BROWSER`. It prints `batch`: the steps below as ONE browser_batch call. Send that first, word for word; the steps are for where it stops.
2. Open `page` in the browser that is signed in to Medium
3. Read the rows, scroll down until 15 stand there or none come any more
inputs: Nothing.
verify: The answer of the last call of `batch` is the content.
axi_help: `medium-axi story view <id>` opens a story.

## feed-following: What the followed writers, publications and topics published

where: `/me/following-feed/all`
why: Medium answers a program with 403 (a check for browsers stands before its pages); only its feeds are open. The tool does not imitate a browser.
steps:
1. Run `medium-axi feed following --topic herbs` with your own values. It sends nothing to Medium and exits with 1 and `code: NEEDS_BROWSER`. It prints `batch`: the steps below as ONE browser_batch call. Send that first, word for word; the steps are for where it stops.
2. Open `page` in the browser that is signed in to Medium
3. Read the rows, scroll down until 15 stand there or none come any more
inputs: A followed topic, if only that is wanted.
verify: The answer of the last call of `batch` is the content.
axi_help: `medium-axi feed tuning` lists whom the owner follows.

## feed-tuning: Whom the owner follows, who is muted, whom Medium suggests

where: `/me/following`, `/me/settings/mute`
why: Medium answers a program with 403 (a check for browsers stands before its pages); only its feeds are open. The tool does not imitate a browser.
steps:
1. Run `medium-axi feed tuning --show muted` with your own values. It sends nothing to Medium and exits with 1 and `code: NEEDS_BROWSER`. It prints `batch`: the steps below as ONE browser_batch call. Send that first, word for word; the steps are for where it stops.
2. Open `page` in the browser that is signed in to Medium
3. Read the rows, scroll down until 80 stand there or none come any more
inputs: Which list.
verify: The answer of the last call of `batch` is the content.
axi_help: `people`, `pub` and `topic` have `follow`, `unfollow`, `mute`, `unmute`.

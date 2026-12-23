# people: what needs a browser

## people-stories: All stories of a writer, older ones too

where: `/@<name>`
why: Medium answers a program with 403 (a check for browsers stands before its pages); only its feeds are open. The tool does not imitate a browser.
steps:
1. Run `medium-axi people stories @ann_reed` with your own values. It sends nothing to Medium and exits with 1 and `code: NEEDS_BROWSER`. It prints `batch`: the steps below as ONE browser_batch call. Send that first, word for word; the steps are for where it stops.
2. Open `page` in the browser that is signed in to Medium
3. Read the rows, scroll down until 20 stand there or none come any more
inputs: The writer.
verify: The answer of the last call of `batch` is the content.
axi_help: `medium-axi people posts <@name>` has the ten newest at once, without a browser.

## people-view: A profile: about, followers, the own relation

where: `/@<name>/about`
why: Medium answers a program with 403 (a check for browsers stands before its pages); only its feeds are open. The tool does not imitate a browser.
steps:
1. Run `medium-axi people view @ann_reed` with your own values. It sends nothing to Medium and exits with 1 and `code: NEEDS_BROWSER`. It prints `batch`: the steps below as ONE browser_batch call. Send that first, word for word; the steps are for where it stops.
2. Open `page` in the browser that is signed in to Medium
3. Read the text of the page
inputs: The writer.
verify: The answer of the last call of `batch` is the content.
axi_help: `medium-axi people follow <@name>` follows.

## people-tabs: Reposts, activity and lists of a writer

where: `/@<name>/reposts`, `/activity`, `/lists`
why: Medium answers a program with 403 (a check for browsers stands before its pages); only its feeds are open. The tool does not imitate a browser.
steps:
1. Run `medium-axi people reposts @ann_reed` with your own values. It sends nothing to Medium and exits with 1 and `code: NEEDS_BROWSER`. It prints `batch`: the steps below as ONE browser_batch call. Send that first, word for word; the steps are for where it stops.
2. Open `page` in the browser that is signed in to Medium
3. Read the rows, scroll down until 20 stand there or none come any more
inputs: The writer.
verify: The answer of the last call of `batch` is the content.
axi_help: `medium-axi library list <link>` opens a list.

## people-network: Followers and whom a writer follows

where: `/@<name>/followers`, `/following`
why: Medium answers a program with 403 (a check for browsers stands before its pages); only its feeds are open. The tool does not imitate a browser.
steps:
1. Run `medium-axi people followers @ann_reed` with your own values. It sends nothing to Medium and exits with 1 and `code: NEEDS_BROWSER`. It prints `batch`: the steps below as ONE browser_batch call. Send that first, word for word; the steps are for where it stops.
2. Open `page` in the browser that is signed in to Medium
3. Read the rows, scroll down until 30 stand there or none come any more
inputs: The writer.
verify: The answer of the last call of `batch` is the content.
axi_help: `medium-axi people view <@name>` opens one of them.

## people-follow: Follow and stop following

where: a profile, Follow
why: Medium answers a program with 403 (a check for browsers stands before its pages); only its feeds are open. The tool does not imitate a browser.
steps:
1. Run `medium-axi people follow @ann_reed` with your own values. It sends nothing to Medium and exits with 1 and `code: NEEDS_BROWSER`. It prints `batch`: the steps below as ONE browser_batch call. Send that first, word for word; the steps are for where it stops.
2. Open `page` in the browser that is signed in to Medium
3. Press 'Follow' beside the name. When it says 'Following', it is done
inputs: The writer.
verify: `batch` ends with `done`, or with `already so` when nothing had to be pressed.
axi_help: `medium-axi feed tuning` lists whom the owner follows.

## people-mute: Mute and block, and take both back

where: a profile, the three dots
why: Medium answers a program with 403 (a check for browsers stands before its pages); only its feeds are open. The tool does not imitate a browser.
steps:
1. Run `medium-axi people mute @ann_reed` with your own values. It sends nothing to Medium and exits with 1 and `code: NEEDS_BROWSER`. It prints `batch`: the steps below as ONE browser_batch call. Send that first, word for word; the steps are for where it stops.
2. Open `page` in the browser that is signed in to Medium
3. Press the three dots beside the name ('Publisher Menu')
4. Press 'Mute author'
inputs: The writer.
verify: `medium-axi feed tuning --show muted` lists who is muted.
axi_help: Every one names its way back.

## people-mails: Get the stories of a writer by e-mail

where: a profile, the envelope
why: Medium answers a program with 403 (a check for browsers stands before its pages); only its feeds are open. The tool does not imitate a browser.
steps:
1. Open the profile in the browser that is signed in to Medium
2. Press the envelope beside Follow; press it again to stop the mails
inputs: The writer.
verify: The envelope has a tick.
axi_help: `medium-axi people view <@name>` shows the profile.

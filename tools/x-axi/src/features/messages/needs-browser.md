# messages: what needs a browser

## messages-read-encrypted: Read an encrypted conversation

where: Chat, a conversation
why: The messages are end-to-end encrypted. Their key is kept behind the Chat passcode and is unlocked only inside the page; this tool never asks for the passcode and takes no key out of the browser.
steps:
1. Run `x-axi messages`. It says for every conversation with whom it is, whether it is encrypted and whether it is unread. Nothing is marked as read by this.
2. An unread conversation is marked as read as soon as the page opens it, and the other side can see that.
3. Run `x-axi messages read <id>`: it prints who wrote when, and the address of the conversation, `https://x.com/i/chat/<id>`. Open that address in a browser that is signed in to X as the owner.
4. If the page asks for the Chat passcode, stop and hand over to the owner. Never type, guess, reset or store it.
5. Wait until the conversation is drawn (up to ten seconds) and check the name in its header, then read. If the page shows fewer messages than the command listed, this browser has no key for them: tell the owner, only they can unlock Chat. Scroll up for older messages; the page loads them step by step.
6. Chat is drawn in shadow roots: a search for text in the plain page finds nothing. Use a screenshot or the accessibility tree.
inputs: The conversation (an id of `x-axi messages`, or the person's @name); the owner, when the passcode is asked.
verify: The times and senders on the page are those that `x-axi messages read <id>` prints.
axi_help: `x-axi messages read <id>` prints the unencrypted messages with their text, and of the encrypted ones who wrote when.

## messages-reply: Reply in a conversation

where: Chat, a conversation, the message box
why: New messages are end-to-end encrypted with a key that is unlocked only inside the page; the web client has no unencrypted way to send any more.
steps:
1. Take the text exactly as the owner gave it. A message cannot be taken back for certain.
2. Run `x-axi messages reply <id> --text '<text>'` (or `--text-file <path>`). It checks the length and the conversation and prints the text, the person and the address. It sends nothing. It prints `batch` too: these steps as ONE browser_batch call. Send that first; the steps below are for where it stops.
3. If it says that the conversation has unread messages: opening it marks them as read.
4. Open the printed address, `https://x.com/i/chat/<id>`, in a browser that is signed in to X as the owner. If the page asks for the Chat passcode, stop and hand over to the owner.
5. Wait until the conversation is drawn: grey bars stand there for up to ten seconds. Check that the name in the header is the one the command printed (for `yourself`: the owner's own name). If it is not, stop.
6. Click the message box at the bottom and paste the text whole. Do not type line breaks: a typed Enter sends at once.
7. Compare the box with the text, then press 'Send' (the arrow in the box) once.
inputs: The conversation, and the text.
verify: The message is the last one, on the own side; "Sending" below it goes away and no error mark comes. `x-axi messages read <id>` then shows a newer message by `you`; its text stays "(encrypted)" there.
axi_help: `x-axi messages reply <id> --text '<text>'` checks the text and prints person, address and steps; no command of the tool sends messages. To take an own message out of the own view: the three dots beside it, "Delete for me", "Just me".

## messages-organise: Mute, archive and pin a conversation

where: Chat, a conversation, More
why: Every one of these requests carries a signature made with the account's Chat key, which is unlocked only inside the page. This tool has no key and never asks for the passcode.
steps:
1. Run `x-axi messages organise <conversation> <what>`; `<what>` is mute, unmute, archive, unarchive, pin or unpin. It prints whom the conversation is with and the steps, and says `no-op` when it is muted or archived already. The steps below are read from the client code of Chat of 2026-12-22 and were not followed in a page yet: correct them here when something has another name.
2. Open `https://x.com/i/chat` in a browser that is signed in to X as the owner. If it asks for the Chat passcode, stop and hand over to the owner.
3. Find the row of that person or group in the list. Do not click it: that opens the conversation and marks it as read. For `unarchive` the row is under "Archived chats", in Chat's settings.
4. Click the row with the right mouse button. A menu opens: "Open in a new tab", "Mark as read" or "Mark as unread", "Pin conversation", "Mute conversation", "Archive conversation", "Delete conversation".
5. Choose the entry the command names. Never "Delete conversation": it is another matter and cannot be undone.
inputs: The conversation (an id of `x-axi messages`, or the person's @name) and what to do.
verify: Open the menu of the row again: it offers the opposite ("Unmute conversation"). After muting, `x-axi messages` says `muted: yes`; an archived row is gone from the list; for a pinned one only the page tells.
axi_help: `x-axi messages organise <conversation> <what>` finds the conversation and prints the steps.

## messages-accept: Accept or delete a message request

where: Chat, Message requests
why: Accepting sends the other person an encrypted key made with the account's Chat key, which is unlocked only inside the page. It also reaches a real person.
steps:
1. Run `x-axi messages requests`, then `x-axi messages accept <conversation>` or `x-axi messages refuse <conversation>`. It prints who asks and what they wrote. The steps below are read from the client code of Chat of 2026-12-22 and were not followed in a page yet: the account has no request.
2. After "Accept" the person can write freely and see when their messages are read.
3. Open `https://x.com/i/chat/requests` in a browser that is signed in to X as the owner. If it asks for the Chat passcode, stop and hand over to the owner.
4. Click the request. X sends no read receipt for a request. Below its messages stand "Delete" and "Accept". Compare the name, then press the one the owner chose.
inputs: The conversation, and the owner's decision.
verify: `x-axi messages requests` does not list the person any more; after "Accept" they stand in `x-axi messages`.
axi_help: `x-axi messages accept <conversation>` and `x-axi messages refuse <conversation>` find the request and print the steps.

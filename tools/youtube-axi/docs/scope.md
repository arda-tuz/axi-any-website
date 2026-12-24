# YouTube: scope

## Purpose

An agent reads, understands and uses YouTube on your own signed-in account, instead of driving a browser,
as fast as the site allows. Understanding a video comes first: its words, its pictures, its comments.

## Terms

| Term on the page | What it is |
|---|---|
| Short | A video in portrait, up to three minutes, with a player of its own |
| Post | Words, pictures or a poll on the page of a channel |
| Handle | The `@name` of a channel |
| Bell | How often YouTube tells the owner about a followed channel: all, personalized, none |
| Watch later, Liked videos | Two playlists of every account (`WL`, `LL`) |
| Mix | An endless playlist that YouTube makes |

## Test area

There is no test space on YouTube. Live tests use playlists made for the test, comments below a very old video, and pairs that leave nothing behind
(like and unlike, subscribe and unsubscribe). Everything is undone at once. Clearing the history is never tried live.

## Left out

| What | Why |
|---|---|
| Closing or changing the account or the channel, signing in and out, profile picture | Account upkeep, not a task for an agent |
| YouTube Studio: uploading, editing, statistics of own videos | A site of its own (`studio.youtube.com`) with requests of its own |
| Live chat, Super Thanks, memberships, buying and renting | Money, or a stream of messages that a command cannot follow |
| Voting in a poll, clips, remixes, reporting | Seldom needed; a report accuses a real person |
| "Ask about this video" | A model of Google's answers there. The agent that uses this tool reads the words and the frames itself |
| YouTube Music, Kids, TV | Sites of their own |
| Films for members or private films as a file | yt-dlp gets no cookie of the account |

## What it does not do about detection

The tool sends the page's own requests, one by one, with the owner's own session. It does not pretend to be another program, makes no
proof that YouTube asks of a browser, and changes no sign of automation in a browser.

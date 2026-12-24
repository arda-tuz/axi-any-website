# video: One video

| ID | Feature | Where on the page | Command | Status | Evidence |
|---|---|---|---|---|---|
| video-view | See all that the page says about a video | `/watch?v=` | `youtube-axi video view <videos>` | covered | fixtures: player, next; test: "a video: every fact of the page, with the own like and subscription"; live: 2026-12-24 |
| video-transcript | Read what is said | `/watch?v=`, Show transcript | `youtube-axi video transcript <video>`, `youtube-axi video transcript <video> --search <words>` | covered | fixtures: player, panel; test: "the words of a video below its chapters, by language, by time, by search, into a file"; live: 2026-12-24 |
| video-listen | Write down what is said in a video without subtitles | no page of its own | `youtube-axi video transcript <video> --listen` | covered | fixtures: player; test: "the film goes through yt-dlp without the account, whole, as a piece, or as sound to write down"; live: 2026-12-23 |
| video-look | See a video without playing it | `/watch?v=`, the small pictures above the time bar | `youtube-axi video look <video>` | covered | fixtures: player, frames; test: "a video as frames on a sheet, from YouTube's own small pictures"; live: 2026-12-23 |
| video-related | See what stands beside a video | `/watch?v=`, the column beside it | `youtube-axi video related <video>` | covered | fixtures: next; test: "what stands beside a video, with its next part"; live: 2026-12-24 |
| video-download | Save a video, a piece of it or its sound | no page of its own (Premium has a button Download) | `youtube-axi video download <videos>` | covered | fixtures: none; test: "the film goes through yt-dlp without the account, whole, as a piece, or as sound to write down"; live: 2026-12-23 |
| video-like | Like, dislike, take back | `/watch?v=`, the thumbs | `youtube-axi video like <video>`, `youtube-axi video dislike <video>`, `youtube-axi video unlike <video>` | covered | fixtures: like, dislike, unlike; test: "like, dislike and take back"; live: 2026-12-24 |

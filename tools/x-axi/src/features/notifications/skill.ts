import { defineGroupSkill } from "axi-site-kit";

/** What the two generated skills say about this group. */
export default defineGroupSkill({
  sections: [
    {
      heading: "Notifications",
      body: "`x-axi notifications` and `notifications mentions` say which rows are new and how many are unread on the bell, and mark nothing as seen. A row \"New post notifications for ...\" names accounts, not posts: `notifications posts` reads the posts of the accounts whose bell is on. `notifications seen` clears the bell for the user as well and has no undo.",
    },
  ],
  files: [{ fact: "Notifications, mentions, the unread numbers", file: "`src/features/notifications/`" }],
  facts: [
    { fact: "Reading NotificationsTimeline leaves the unread number as it is; the page clears it with a separate write", reliesOn: "`notifications list` and `mentions`" },
    { fact: "The posts behind \"New post notifications\" are a list of their own (tweetNotificationsQuery, the page `/notifications/device_follow`); NotificationsTimeline has no type for them", reliesOn: "`notifications posts`" },
    { fact: "`xchat_unread_count` is X's own number for the Chat button and can be lower than the conversations with a message below the read mark", reliesOn: "`about_chats` in `notifications count`" },
    { fact: "The unread number comes from fetchNotificationBadgeCountsQuery; `/2/badge_count/badge_count.json` said 0 while that said 21", reliesOn: "`notifications count`" },
  ],
});

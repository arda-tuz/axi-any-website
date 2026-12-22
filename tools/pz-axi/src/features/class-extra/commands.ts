import type { Group } from "axi-site-kit";
import { groupJoin, groupLeave, groups } from "./groups.ts";
import { live, liveUpvote } from "./live.ts";
import { poll, pollVote } from "./polls.ts";
import { readingConfirm, readingListCmd, readingUnconfirm } from "./reading.ts";
import { stats } from "./stats.ts";
import { teammateAdd, teammateEdit, teammateRespond, teammates, teammateStatus, teammateUnrespond } from "./teammates.ts";

/**
 * The class-extra group: what a class has besides its feed and posts. Class statistics, class
 * groups, polls, the reading list, Live Q&A and the teammate search. Reads and writes together:
 * each write is marked as one in the help.
 */
const group: Group = {
  name: "class-extra",
  summary: "Class statistics, class groups (join, drop), polls (vote), the reading list (confirm), Live Q&A (upvote) and the teammate search (requests and responses)",
  subcommands: {
    stats,
    groups,
    "group-join": groupJoin,
    "group-leave": groupLeave,
    poll,
    "poll-vote": pollVote,
    "reading-list": readingListCmd,
    "reading-confirm": readingConfirm,
    "reading-unconfirm": readingUnconfirm,
    live,
    "live-upvote": liveUpvote,
    teammates,
    "teammate-add": teammateAdd,
    "teammate-edit": teammateEdit,
    "teammate-status": teammateStatus,
    "teammate-respond": teammateRespond,
    "teammate-unrespond": teammateUnrespond,
  },
};

export default group;

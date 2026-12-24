import { defineGroupSkill } from "axi-site-kit";

export default defineGroupSkill({
  sections: [{ heading: "Calendar", body: "Times are those of this computer, unless a command gets another zone. An event is named by its id, link or exact title. Adding, changing and cancelling an event with other people in it sends them mail. When no calendar is connected, `ui connect calendar` leads to the place where the person connects one." }],
  files: [{ fact: "Calendar", file: "`src/features/calendar/commands.ts`, times in `times.ts`, events in `events.ts`" }],
  facts: [
    { fact: "The calendar tools take at most one month at a time and also give events that ended before it", reliesOn: "`ownEvents` in `src/features/calendar/events.ts`" },
    { fact: "An event is addressed by account, calendar and event id together", reliesOn: "`findEvent` in `src/features/calendar/events.ts`" },
  ],
});

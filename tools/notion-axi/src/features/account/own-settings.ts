import type { Setting } from "../workspace/settings.ts";

const make = (table: "user_settings" | "space_view") => (group: string, name: string, at: string, takes: Setting["takes"], says: string, more: Partial<Setting> = {}): Setting => ({ name, says, group, table, at, takes, ...more });
const me = make("user_settings");
/** What the page keeps for each workspace apart. */
const here = make("space_view");

const LOCALES = ["en-US", "en-GB", "ko-KR", "ja-JP", "fr-FR", "de-DE", "es-ES", "es-LA", "pt-BR", "nb-NO", "fi-FI", "sv-SE", "da-DK", "nl-NL", "zh-CN", "zh-TW", "id-ID", "th-TH", "vi-VN", "ar-SA", "he-IL", "it-IT", "pl-PL"];
const zone = (text: string): string | undefined => {
  try {
    new Intl.DateTimeFormat("en", { timeZone: text });
    return undefined;
  } catch {
    return `'${text}' is no time zone: give one such as Europe/Istanbul`;
  }
};

export const SETTINGS: Setting[] = [
  me("language", "language", "settings.preferred_locale", LOCALES, "Language of the page"),
  me("language", "time-zone", "settings.time_zone", "text", "Time zone of reminders and times", { check: zone }),
  me("language", "auto-time-zone", "settings.disable_auto_set_timezone", "off", "The time zone follows the place"),
  me("language", "week-start", "settings.start_day_of_week", { sunday: 0, monday: 1 }, "First day of the week in calendars"),
  me("language", "numbers", "settings.number_separator_preference", { period: "period_decimal", comma: "comma_decimal" }, "The sign before decimals"),
  me("privacy", "show-views", "settings.disable_page_analytics", "off", "Others see that you viewed a page"),
  me("privacy", "discoverable", "settings.profile_discoverable", "on", "Whoever knows your address finds your name and picture", { unset: "on" }),
  here("start", "start-page", "settings.on_app_start", { home: "personal_home", last: "last_visited_page", top: "first_page", library: "library", ai: "notion_ai" }, "What Notion opens with in this workspace"),
  here("notifications", "notify-mobile", "notify_mobile", "on", "Notifications on the phone"),
  here("notifications", "notify-desktop", "notify_desktop", "on", "Notifications on the desktop"),
  here("notifications", "notify-email", "notify_email", "on", "Email about comments, mentions, invitations, reminders"),
  here("notifications", "notify-email-always", "notify_email_always", "on", "Such emails even while you are in Notion"),
  here("notifications", "email-digest", "settings.notify_email_digest", "on", "Email that sums up what changed"),
  here("notifications", "email-home-digest", "settings.notify_home_digest_email", "on", "Email with the digest of Home"),
  here("notifications", "email-meeting-digest", "settings.notify_meeting_notes_digest_email", "on", "Email with the digest of meeting notes"),
  here("notifications", "email-membership-requests", "settings.notify_membership_request_digest", "on", "Email about people who ask to join"),
  here("notifications", "notify-slack", "settings.notify_slack", { off: null }, "Notifications in Slack; `ui connect slack` connects it", { unset: "off" }),
  here("notifications", "notify-discord", "settings.notify_discord", { off: null }, "Notifications in Discord", { unset: "off" }),
];

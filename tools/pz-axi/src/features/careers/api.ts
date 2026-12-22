import { defineApi, multipart, pageData } from "axi-site-kit";
import { piazzaRpc } from "../../api.ts";
import { site } from "../../site.ts";

/**
 * The requests of the careers group: the Employers menu of the class pages' top bar, and the Piazza
 * Employer Network's own app (/careers/dashboard, an AngularJS page): companies, events, messages and the
 * student's profile. What each request sends and what the page does with the answer: this group's
 * docs/api-notes.md (from the qa bundle and the dashboard's own scripts; the account has not joined the
 * network, so the profile, events and messages were seen live only empty).
 *
 * Never sent by this group, though the dashboard sends them when it opens: `user_profile.set_last_saw_events`
 * (Upcoming Events clears its "new" marks), `memo.student_mark_conversation_read` (Messages opens the
 * newest conversation), and the counters `company.student_view_company`, `company.student_inc_company_stats`,
 * `generic.page_event`, `generic.event_to_requests`.
 */

export const operations = {
  // The badge of the Employers menu; the class page asks it when the menu is shown, then every hour.
  "careers-unread": piazzaRpc("memo.get_unread_message_count", {
    write: false,
    summary: "how many conversations from employers are unread (the Employers menu's badge)",
  }),
  // The network's app: its scripts carry the companies (ALL_COMPANIES, ACTIVE_COMPANIES), the account's
  // network profile (MY_PROFILE), the events it RSVP'd (FOLLOWING) and the visa choices of the profile.
  "careers-dashboard": pageData("/careers/dashboard", {
    data: {
      companies: { variable: "ALL_COMPANIES" },
      active: { variable: "ACTIVE_COMPANIES" },
      profile: { variable: "MY_PROFILE" },
      following: { variable: "FOLLOWING" },
      visas: { variable: "STUDENT_VISA_STATUSES" },
      roles: { variable: "STUDENT_ROLES" },
    },
    requires: ["companies", "profile.user_id:string"],
    summary: "the Piazza Employer Network's page (its scripts: the companies, the account's network profile, the events it RSVP'd)",
  }),
  // Upcoming Events: every event of the network for this account; the page draws the future ones.
  "careers-events": piazzaRpc("company_event.get_my_events_student", {
    write: false,
    summary: "the employer events of the network for this account (Upcoming Events)",
  }),
  // Messages: one mailbox (inbox or outbox), 20 conversations at a time, each with its messages.
  "careers-conversations": piazzaRpc("memo.get_my_conversations_student", {
    write: false,
    requires: ["total:number", "conversations"],
    summary: "the conversations of one mailbox from and to employers, 20 at a time, newest first",
  }),
  // The profile's sections are saved with `{set: {<field>: <value>}}` (a whole object for academics and
  // links); Settings' Blocked companies with `{unset: {"company.<id>.blocked": true}}`.
  "careers-update-profile": piazzaRpc("user_profile.update_profile", {
    write: true,
    summary: "save one section of the network profile (or unblock a company)",
  }),
  // The privacy box of the profile: who can view it, students and companies, both sent whole.
  "careers-update-settings": piazzaRpc("student_careers.update_profile_settings", {
    write: true,
    summary: "save who can view the network profile (students, companies), or whether students can view the resume",
  }),
  // The badges and attributes are tags of the profile; so are "has a resume" and "students can view it".
  "careers-update-tags": piazzaRpc("user_profile.update_profile_tags", { write: true, summary: "add and remove tags of the network profile (badges, attributes)" }),
  "careers-upload-resume": multipart("/careers/upload_resume", { write: true, response: "text", summary: "upload the network profile's resume (the answer is its address, or {error, message})" }),
  // The upload the profile screen makes (`user[photo]`, ret_all); Account Settings sends the same address other fields.
  "careers-upload-picture": multipart("/upload/upload_photo", { write: true, response: "json", summary: "upload the profile picture from the network profile" }),
  "careers-crop-picture": piazzaRpc("generic.crop_profile_image", { write: true, summary: "crop the profile picture to a square" }),
  // The Network tab: 30 students at a time, the ids of the others in `uids`.
  "careers-network": piazzaRpc("student_careers.get_my_network", { write: false, summary: "the students of the account's network, by tab" }),
  "careers-search-network": piazzaRpc("student_careers.search_my_network", { write: false, summary: "search the account's network" }),
  "careers-search-all": piazzaRpc("student_careers.search_all_piazza", { write: false, summary: "search the students of all of Piazza" }),
  "careers-profiles": piazzaRpc("student_careers.get_profiles_for_referrals", { write: false, summary: "the cards of students by their ids (the Network tab's next ones)" }),
  "careers-student": piazzaRpc("user_profile.get_public_profile_student", { write: false, summary: "a student's network profile as a student or a company sees it" }),
  "careers-connect": piazzaRpc("user_profile.connect_with_student", { write: true, summary: "ask a student to connect, or accept their request" }),
  // The actions of the screens (actions.ts): never sent on the site, from the page's code.
  "careers-company": piazzaRpc("company.get_profile_for_student", { write: false, summary: "a company's own page" }),
  "careers-follow": piazzaRpc("company.follow_unfollow", { write: true, summary: "follow a company, or stop" }),
  "careers-hide": piazzaRpc("company.hide", { write: true, summary: "hide a company from the account's list, or show it again" }),
  "careers-upvote": piazzaRpc("company.upvote_experience_handler", { write: true, summary: "upvote an employee's story on a company's page, or take it back" }),
  "careers-rsvp": piazzaRpc("company_event.follow_unfollow_event", { write: true, summary: "RSVP to an employer event, or take it back" }),
  "careers-rsvp-v2": piazzaRpc("company_event_v2.rsvp", { write: true, summary: "RSVP to an event of the second version, or take it back" }),
  "careers-reply-employer": piazzaRpc("memo.send_message_student_cu", { write: true, summary: "reply to an employer" }),
  "careers-reply-campaign": piazzaRpc("memo.send_message_student_campaign", { write: true, summary: "reply to an employer's campaign message" }),
  "careers-message-student": piazzaRpc("memo.send_message_student_student", { write: true, summary: "send a message to a student" }),
  "careers-message-read": piazzaRpc("memo.student_mark_conversation_read", { write: true, summary: "mark a conversation read" }),
  "careers-message-spam": piazzaRpc("memo.mark_unmark_spam", { write: true, summary: "mark a conversation as spam, or unmark it" }),
  "careers-message-block": piazzaRpc("company.block_unblock", { write: true, summary: "block a company from contacting the account, or unblock it" }),
  "careers-open-roles": piazzaRpc("company_open_roles.get_open_role_posts", { write: false, summary: "the open roles of Job Postings" }),
  "careers-job-posts": piazzaRpc("company_job_posting.get_open_job_posts", { write: false, summary: "the older postings of Job Postings" }),
  "careers-message-attachment": multipart("/careers/upload_messaging_attachment", { write: true, response: "json", summary: "upload a file to send with a message ({attachment_url, attachment_name})" }),
  "careers-job-resume": multipart("/careers/upload_resume_open_role", { write: true, response: "text", summary: "submit a resume for a job posting" }),
};

export const api = defineApi(site, operations);

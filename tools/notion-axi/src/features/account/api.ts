import { defineApi } from "axi-site-kit";
import { site } from "../../site.ts";
import { internal } from "../../ways.ts";

export const operations = {
  "account-record": internal("syncRecordValuesMain", { write: false, requires: ["recordMap"], summary: "the person and their own settings" }),
  "account-profile": internal("updateCurrentUserProfile", { write: true, summary: "change name or picture" }),
  "account-emails": internal("getUserEmailAliases", { write: false, requires: ["aliases[].email:string"], summary: "the addresses of the account" }),
  "account-email-remove": internal("removeEmailAlias", { write: true, summary: "remove an address" }),
  "account-email-main": internal("makeEmailAliasPrimary", { write: true, summary: "make an address the main one" }),
  "account-login": internal("authGetLoginConfiguration", { write: false, summary: "password, passkeys and second step" }),
  "account-devices": internal("getUserDevices", { write: false, requires: ["devices[].id:string"], summary: "where the account is signed in" }),
  "account-device-out": internal("logoutSingleDeviceSession", { write: true, summary: "sign one device out" }),
  "account-devices-out": internal("logoutActiveSessions", { write: true, summary: "sign every other device out" }),
  "account-support": internal("getDataAccessConsent", { write: false, summary: "whether Notion's support may look into the account" }),
  "account-support-set": internal("setDataAccessConsent", { write: true, summary: "allow Notion's support to look, until a time" }),
  "account-cookies": internal("recordCookieConsent", { write: true, summary: "which cookies are accepted" }),
  "account-delete": internal("deleteUser", { write: true, summary: "delete the account" }),
};

export const api = defineApi(site, operations);

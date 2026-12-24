import { defineApi, multipart, type Operation } from "axi-site-kit";
import { operations as shared } from "../../api.ts";
import { site } from "../../site.ts";
import { internal, official, tool } from "../../ways.ts";

const { surfaceKey: _, ...upload }: Operation = multipart("/v1/ai/skills/{id}/upload", { host: "api", fixed: { headers: { "notion-version": "2026-12-01" } }, summary: "put a folder with a SKILL.md into a skill" });

export const operations = {
  "skill-usage": internal("getSkillUsage", { write: false, summary: "how often skills were used" }),
  "mcp-skills-enabled": tool("get-enabled-skills", { write: false, summary: "the skills that agents connected over MCP may use" }),
  "mcp-skill-download": tool("download-skill", { write: false, summary: "a skill as SKILL.md" }),
  "mcp-skill-settings": tool("update-skill-settings", { write: true, summary: "turn a skill on or off, and say where it shows" }),
  "mcp-skill-convert": tool("convert-page-to-skill", { write: true, summary: "make a page a skill" }),
  "mcp-skill-create": tool("create-pages", { write: true, summary: "make a skill" }),
  "mcp-skill-describe": tool("update-page", { write: true, summary: "say what a skill is for" }),
  "rest-skill": official("GET", "/v1/ai/skills/{id}", { requires: ["url:string"], summary: "a skill as an archive of its folder" }),
  "rest-skill-upload": upload as Operation,
  "rest-plugins": official("GET", "/v1/ai/plugins", { requires: ["results[].id:string"], summary: "the plugins of skills" }),
  "rest-plugin": official("GET", "/v1/ai/plugins/{id}", { requires: ["url:string"], summary: "a plugin as an archive of its folder" }),
  "rest-page-update": shared["rest-page-update"],
};

export const api = defineApi(site, operations);

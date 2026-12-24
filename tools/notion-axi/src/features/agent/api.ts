import { defineApi, multipart, rest } from "axi-site-kit";
import { site } from "../../site.ts";
import { internal, official } from "../../ways.ts";

const { surfaceKey: _, ...ask } = rest("POST", "/api/v3/runInferenceTranscript", { write: true, response: "text", summary: "a question to Notion AI; the answer comes line by line" });

export const operations = {
  "ai-ask": ask,
  "ai-chats": internal("getInferenceTranscriptsForUser", { write: false, requires: ["transcripts[].id:string"], summary: "the chats of the person with Notion AI" }),
  "ai-search": internal("searchThreads", { write: false, requires: ["results[].threadId:string"], summary: "chats by the words in them" }),
  "ai-chat": internal("getThreadTranscript", { write: false, requires: ["patches"], summary: "what was said in a chat" }),
  "ai-shared": internal("listUserSharedChats", { write: false, requires: ["sharedChats"], summary: "the copies of chats that were shared by link" }),
  "ai-unshare": internal("deleteSharedChat", { write: true, summary: "end the link of a shared chat" }),
  "ai-seen": internal("markInferenceTranscriptSeen", { write: true, summary: "a chat was read" }),
  "ai-unseen": internal("markInferenceTranscriptUnseen", { write: true, summary: "a chat was not read" }),
  "ai-all-seen": internal("markAllInferenceTranscriptsAsSeen", { write: true, summary: "every chat was read" }),
  "ai-usage": internal("getAIUsageEligibilityV2", { write: false, summary: "AI credits used and left" }),
  "ai-models": internal("getAvailableModels", { write: false, requires: ["models[].model:string"], summary: "the models a chat can use" }),
  "ai-templates": internal("getAgentTemplates", { write: false, requires: ["templates[].id:string"], summary: "templates for custom agents" }),
  "ai-from-template": internal("createAgentFromTemplate", { write: true, summary: "a custom agent from a template" }),
  "ai-duplicate": internal("duplicateAgent", { write: true, summary: "a copy of a custom agent" }),
  "ai-custom": internal("getCustomAgents", { write: false, requires: ["agentIds"], summary: "the custom agents of the workspace, on any plan" }),
  "rest-agents": official("POST", "/v1/agents/query", { write: false, requires: ["results[].id:string"], summary: "agents, searched and filtered" }),
  "rest-agent": official("GET", "/v1/agents/{id}", { requires: ["id:string"], summary: "one agent" }),
  "rest-agent-insights": official("GET", "/v1/agents/{id}/insights", { summary: "what an agent did and what it cost" }),
  "rest-agent-update": official("PATCH", "/v1/agents/{id}", { summary: "change an agent" }),
  "rest-agent-limit": official("PATCH", "/v1/agents/{id}/credit_limit", { summary: "the credit limit of an agent" }),
  "rest-agent-delete": official("DELETE", "/v1/agents/{id}", { summary: "delete an agent" }),
  "rest-agent-batch": official("POST", "/v1/agents/batch", { summary: "the same change to many agents" }),
  "rest-agent-task": official("GET", "/v1/async_tasks/{id}", { requires: ["status:string"], summary: "how far a change to many agents is" }),
  "rest-agent-upload": official("POST", "/v1/file_uploads", { requires: ["id:string"], summary: "a place for a file an agent gets" }),
  "rest-agent-upload-send": { ...multipart("/v1/file_uploads/{id}/send", { summary: "the file" }), host: "api", fixed: { headers: { "notion-version": "2026-12-01" } } },
  "rest-session-send": official("POST", "/v1/sessions", { requires: ["id:string"], summary: "a message to an agent, or an answer to what it asks" }),
  "rest-sessions": official("POST", "/v1/sessions/query", { write: false, requires: ["results[].id:string"], summary: "sessions with agents" }),
  "rest-session": official("GET", "/v1/sessions/{id}", { requires: ["id:string", "status:string"], summary: "one session" }),
  "rest-session-events": official("POST", "/v1/sessions/{id}/events/query", { write: false, requires: ["results"], summary: "what happened in a session" }),
  "rest-session-cancel": official("POST", "/v1/sessions/{id}/cancel", { summary: "stop a session" }),
};

export const api = defineApi(site, operations);

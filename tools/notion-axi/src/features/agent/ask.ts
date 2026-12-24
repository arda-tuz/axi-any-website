import { randomUUID } from "node:crypto";
import { at, dict, dicts, fail, list, oneLine, str, type Dict } from "axi-site-kit";
import { users } from "../../props.ts";
import { plain, time } from "../../records.ts";
import { currentUser, currentWorkspace } from "../../workspace.ts";
import { api } from "./api.ts";

export interface Question {
  text: string;
  /** The chat it goes on with; absent: a new one with the id `fresh`. */
  chat?: string;
  fresh: string;
  page?: string;
  model?: string;
  effort?: string;
  web: boolean;
  readOnly: boolean;
}

/** The body the page sends for a question, without what only its own window needs. */
export async function questionBody(question: Question): Promise<Dict> {
  const [{ id: spaceId, name: spaceName }, user, people] = await Promise.all([currentWorkspace(), currentUser(), users()]);
  const userEmail = people.find((one) => one.id === user.id)?.email;
  const step = randomUUID();
  const parent = { table: "space", id: spaceId, spaceId };
  return {
    traceId: randomUUID(),
    spaceId,
    submittedUserStepId: step,
    transcript: [
      { id: randomUUID(), type: "config", value: { type: "workflow", searchScopes: [{ type: "everything" }], useWebSearch: question.web, useReadOnlyMode: question.readOnly, enableMarkdownVNext: true, isCustomAgent: false, ...(question.model ? { model: question.model, modelFromUser: true } : { modelFromUser: false }), ...(question.effort ? { reasoningEffort: question.effort } : {}) } },
      { id: randomUUID(), type: "context", value: { timezone: Intl.DateTimeFormat().resolvedOptions().timeZone, userName: user.name, userId: user.id, ...(userEmail ? { userEmail } : {}), spaceName, spaceId, currentDatetime: new Date().toISOString(), surface: "ai_module", ...(question.page ? { blockId: question.page } : {}) } },
      { id: step, type: "user", value: [[question.text]], userId: user.id, createdAt: new Date().toISOString() },
    ],
    threadId: question.chat ?? question.fresh,
    threadParentPointer: parent,
    createThread: !question.chat,
    debugOverrides: { cachedInferences: {}, annotationInferences: {}, emitInferences: false },
    generateTitle: !question.chat,
    saveAllThreadOperations: true,
    setUnreadState: false,
    createdSource: "ai_module",
    threadType: "workflow",
    isPartialTranscript: Boolean(question.chat),
    asPatchResponse: false,
    isUserInAnySalesAssistedSpace: false,
    isSpaceSalesAssisted: false,
    supportsCustomAgentNudgeTranscriptStep: true,
    supportsOracleReadOnlyErrorStep: true,
  };
}

const CREDIT: Record<string, string> = {
  premium_credit_usage: "the workspace has no Notion credits left",
  ai_usage: "the free AI allowance of the workspace is used up",
  "member-credit-limit": "you have reached the AI credit limit set for you in this workspace",
};

/** Notion answers a question it will not work on with status 200 and a step that says why. */
export const noCredit = (why: string): never => fail("FORBIDDEN", `Notion AI did not answer: ${CREDIT[why] ?? CREDIT.ai_usage}`, ["`notion-axi agent credits` shows what is used and when it starts anew", "`notion-axi ui plan` leads to the page that adds credits"]);

/** The answer in the lines the site sends. A step comes again and again while it grows: the last one of each id counts. */
export function answerIn(text: string): { answer: string; did: string[] } {
  const steps = new Map<string, Dict>();
  for (const line of text.split("\n")) {
    if (!line.trim()) continue;
    let step: Dict;
    try {
      step = dict(JSON.parse(line.replace(/^data:\s*/, "")));
    } catch {
      continue;
    }
    if (step.type === "premium-feature-unavailable") noCredit(str(step.feature, "ai_usage"));
    if (step.type === "error") {
      if (step.subType === "member-credit-limit") noCredit("member-credit-limit");
      fail("NOTION_ERROR", `Notion AI did not answer: ${str(step.message, str(step.subType, "no reason given"))}`);
    }
    steps.set(str(step.id, String(steps.size)), step);
  }
  const all = [...steps.values()];
  const said = all.filter((step) => step.type === "agent-inference").flatMap((step) => dicts(step.value));
  return {
    answer: said.filter((piece) => piece.type === "text").map((piece) => str(piece.content)).join("").trim(),
    did: all.filter((step) => step.type === "agent-tool-result").map((step) => str(step.toolName, str(step.toolType))).filter(Boolean),
  };
}

export interface Said {
  who: "you" | "ai" | "tool";
  text: string;
  at: string;
}

/** A chat from its start, page after page. */
export async function chatOf(id: string): Promise<{ title: string; state: string; said: Said[] }> {
  const { id: spaceId } = await currentWorkspace();
  const entities = new Map<string, Dict>();
  let cursor: unknown;
  let answer: Dict = {};
  do {
    answer = dict(await api.call("ai-chat", { body: { spaceId, threadId: id, direction: "forward", limit: 100, ...(cursor ? { cursor } : {}) } }));
    for (const patch of dicts(answer.patches)) if (patch.op === "put") entities.set(str(at(patch, "entity.id")), dict(patch.entity));
    const next = answer.forward_cursor;
    // The site gives the same cursor again when there is nothing behind it.
    cursor = answer.has_more_forward && JSON.stringify(next) !== JSON.stringify(cursor) ? next : undefined;
  } while (cursor);
  const held = dict(dict(at(answer, "recordMap.thread"))[id]);
  const thread = dict(dict(held.value).value ?? held.value);
  const said = [...entities.values()].sort((a, b) => Number(a.sequence) - Number(b.sequence)).flatMap((one): Said[] => {
    const when = time(Date.parse(str(one.created_at)));
    if (one.kind === "user_message") return [{ who: "you", text: plain(one.text), at: when }];
    if (one.kind === "tool") return [{ who: "tool", text: oneLine(plain(at(one, "text.finished")) || str(one.name)), at: when }];
    if (one.kind !== "assistant_message") return [];
    const text = list(one.content).map((piece) => str(dict(piece).text)).join("").trim();
    return text ? [{ who: "ai", text, at: when }] : [];
  });
  return { title: str(at(thread, "data.title"), "(no title)"), state: str(at(answer, "session.status")), said };
}

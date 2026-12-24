import type { Fake } from "axi-site-kit/testing";
import { asked, bare, idOf, ME, says, saysText, SPACE } from "../search/fake.ts";

export interface ContextWorld {
  /** How often the brief is asked for before it is ready. */
  waits: number;
}

/** A workspace with everything `get-context` can give; an intent about nothing finds nothing. */
export default function install(fake: Fake): ContextWorld {
  const state: ContextWorld = { waits: 2 };
  const url = (n: number): string => `https://app.notion.com/p/${bare(idOf(n))}`;
  fake.handle("mcp-context", ({ body }) => {
    if (String(asked(body).intent).includes("nothing")) return says({ instructions: [], skills: [], related_pages: [] });
    return says({
      instructions: [{ source: "user", content: "Write short sentences.", url: url(1) }],
      skills: [{ name: "Garden plan", description: "How a plan is made", url: url(2) }],
      memory: { about: { title: "About", url: url(3) }, memories: [] },
      related_pages: [{ title: "Mint", url: url(4), snippet: `**Mint** ${"needs water ".repeat(40)}` }],
      skills_next_cursor: "next-1",
      context_task: { id: "task-7", status: "running" },
    });
  });
  fake.handle("mcp-task", () => says(state.waits-- > 0 ? { id: "task-7", status: "running" } : { id: "task-7", status: "completed", result: { context: "The mint is Ann's; the river plan is open." } }));
  fake.handle("mcp-self", () => says({ workspace: { id: SPACE, name: "Herb Garden" }, user: { type: "person", id: ME, name: "Sample Reader", email: "reader@example.com" } }));
  fake.handle("mcp-fetch-self", () => saysText("Workspace: Herb Garden\n\nTool access:\n- notion-create-comment: plan_required (learn more https://www.notion.com/pricing)\n- query_data_sources: available_with_limit (https://www.notion.com/pricing)\n- Sample Reader: User"));
  return state;
}

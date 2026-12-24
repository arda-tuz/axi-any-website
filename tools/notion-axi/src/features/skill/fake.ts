import { execFileSync } from "node:child_process";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { dict, dicts, list, str, type Dict } from "axi-site-kit";
import type { Fake } from "axi-site-kit/testing";
import { args, desk, last, missing, newId, refusal, refused, said, type Desk } from "../block/fake.ts";
import { toRich } from "../block/inline.ts";

const PACKS = "https://s3.us-west-2.amazonaws.com";

/** Pages that are skills, and the settings of skills, which the account keeps in its own part of the workspace. */
export default function install(fake: Fake): Desk {
  const world = desk(fake, "skill");
  const { all, get, put, make, on } = world;
  if (fake.fixtures.some((one) => one.id === "skill-pack")) fake.allowAnonymous(["skill-pack"]);
  const kept = (): Dict => dict(dict(all("space_view")[0]?.settings).ai_prompts);
  const listed = (key: string): string[] => (kept()[key] ??= []) as string[];
  const text = new Map<string, string>();
  const skillPage = (title: string, description: string, body: string, id = newId()): Dict => {
    text.set(id, body);
    return put("block", { ...make("page", "", { properties: { title: [[title]], ...(description ? { skill_description: [[description]] } : {}) } }), id });
  };
  listed("installed_skill_page_ids").forEach((id, i) => skillPage(["deneme import", "deneme made", "deneme quiet", "deneme report"][i] ?? `deneme ${i}`, `Use for deneme ${i + 1}.`, `deneme body ${i + 1}\n`, id));
  skillPage("deneme plain page", "", "deneme steps\n", "0e0eda7a-7375-496a-82ce-cf0e8df201b7");
  const titleOf = (page: Dict): string => str(list(list(dict(page.properties).title)[0])[0]);
  const descriptionOf = (page: Dict): string => str(list(list(dict(page.properties).skill_description)[0])[0]);
  const pageIn = (value: unknown): Dict | undefined => get("block", /([0-9a-f]{32})/.exec(str(value).replace(/-/g, ""))?.[1] ?? "");

  /** A list of the settings that holds a skill, or no longer does. */
  const mark = (key: string, id: string, on: boolean): void => {
    const held = listed(key);
    if (on === held.includes(id)) return;
    if (on) held.push(id);
    else held.splice(held.indexOf(id), 1);
  };
  const settings = (id: string): Dict => {
    const enabled = listed("installed_skill_page_ids").includes(id);
    return {
      enabled,
      use_automatically: enabled && dict(kept().automatic_use_disabled_by_skill)[id] !== true,
      use_in_connected_agents: enabled && !list(dict(kept().disabled_agents_by_skill)[id]).includes("all_connected_agents"),
      show_in_chat: enabled && !listed("hidden_from_chat_skill_page_ids").includes(id),
      show_in_editor: listed("rich_text_skills").includes(id),
      show_during_meetings: listed("during_meeting_notes_skill_page_ids").includes(id),
      show_after_meetings: listed("after_meeting_notes_skill_page_ids").includes(id),
    };
  };

  on("mcp-skills-enabled", () => said({ skills: listed("installed_skill_page_ids").map((id) => get("block", id)).filter((page): page is Dict => page !== undefined && page.alive !== false && settings(str(page.id)).use_in_connected_agents === true).map((page) => ({ id: page.id, name: titleOf(page), description: descriptionOf(page) })) }));
  on("mcp-skill-download", (request) => {
    const page = pageIn(args(request).id);
    if (!page || !text.has(str(page.id))) return refused(`Could not find a skill with ID: ${str(args(request).id)}`);
    return said({ id: page.id, version_id: "deneme-version-1", markdown: `---\nname: |-\n  ${titleOf(page)}\ndescription: |-\n  ${descriptionOf(page)}\nnotion_page_id: ${str(page.id)}\n---\n\n${text.get(str(page.id))}`, files: [], directories: [] });
  });
  on("skill-usage", ({ body }) => ({ body: { results: list(dict(body).skillPageIds).map((id) => ({ skillPageId: id, status: "ok", usageCount: 0, lastUsedTime: 0 })) } }));
  on("mcp-skill-create", (request) => {
    const { pages, parent } = args(request);
    const [given = {}] = dicts(pages);
    if (given.is_skill !== true) return refused("Not a skill.");
    // As on the site: the description that comes with it is dropped without a word, and a new skill is turned on.
    const page = skillPage(str(dict(given.properties).title), "", str(given.content));
    page.parent_id = str(dict(parent).page_id);
    mark("installed_skill_page_ids", str(page.id), true);
    return said({ pages: [{ id: page.id, url: `https://app.notion.com/p/${str(page.id).replace(/-/g, "")}`, properties: { title: titleOf(page) } }] });
  });
  on("mcp-skill-describe", (request) => {
    const { page_id, properties } = args(request);
    const page = pageIn(page_id);
    if (!page) return refused("Could not find the page.");
    page.properties = { ...dict(page.properties), skill_description: toRich(str(dict(properties).skill_description)) };
    return said({ page_id: page.id });
  });
  on("mcp-skill-convert", (request) => {
    const page = pageIn(args(request).page_url);
    if (!page) return refused("Could not find the page.");
    mark("installed_skill_page_ids", str(page.id), true);
    return said({ page_id: page.id });
  });
  on("mcp-skill-settings", (request) => {
    const { skill_url, settings: wanted } = args(request);
    const page = pageIn(skill_url);
    if (!page) return refused("Could not find the skill.");
    const id = str(page.id);
    for (const [key, value] of Object.entries(dict(wanted))) {
      const yes = value === true;
      if (key === "enabled") mark("installed_skill_page_ids", id, yes);
      if (key === "use_automatically") kept().automatic_use_disabled_by_skill = { ...dict(kept().automatic_use_disabled_by_skill), [id]: !yes };
      if (key === "use_in_connected_agents") kept().disabled_agents_by_skill = { ...dict(kept().disabled_agents_by_skill), [id]: yes ? [] : ["all_connected_agents"] };
      if (key === "show_in_chat") mark("hidden_from_chat_skill_page_ids", id, !yes);
      if (key === "show_in_editor") mark("rich_text_skills", id, yes);
      if (key === "show_during_meetings") mark("during_meeting_notes_skill_page_ids", id, yes);
      if (key === "show_after_meetings") mark("after_meeting_notes_skill_page_ids", id, yes);
    }
    return said({ skill_url, settings: settings(id) });
  });
  const address = (kind: string, id: string): string => `${fake.urls[PACKS]}/temporary.notion-static.com/public-api/${kind}/${id}/v1/${newId()}/deneme.tar.gz`;
  on("rest-skill", (request) => {
    const page = pageIn(last(request));
    return page && text.has(str(page.id)) ? { body: { id: page.id, version_id: "deneme-version-1", url: address("skill-directories", str(page.id)) } } : missing("skill", last(request));
  });
  on("rest-plugin", (request) => ({ body: { id: last(request), version_id: "deneme-version-1", url: address("plugin-directories", last(request)) } }));
  on("rest-skill-upload", (request) => {
    const page = pageIn(last(request, 2));
    if (!page) return missing("skill", last(request, 2));
    // The archive stands whole inside the form: read the SKILL.md out of it, as Notion does.
    const start = request.raw.indexOf(Buffer.from([0x1f, 0x8b, 0x08]));
    const temp = mkdtempSync(join(tmpdir(), "deneme-"));
    try {
      writeFileSync(join(temp, "a.tar.gz"), request.raw.subarray(start, request.raw.lastIndexOf("\r\n--")));
      execFileSync("tar", ["-xzf", join(temp, "a.tar.gz"), "-C", temp]);
      const main = readFileSync(join(temp, "SKILL.md"), "utf8");
      const name = /^name: *(.+)$/m.exec(main)?.[1];
      if (!name) return refusal(400, "validation_error", "SKILL.md needs a name.");
      page.properties = { title: [[name]], skill_description: [[/^description: *(.+)$/m.exec(main)?.[1] ?? ""]] };
      text.set(str(page.id), main.split("---").slice(2).join("---").trimStart());
    } finally {
      rmSync(temp, { recursive: true, force: true });
    }
    return { body: { status: "completed", page_id: page.id, version_id: "deneme-version-2" } };
  });
  for (const name of ["rest-page-update", "skill-page-update"]) on(name, (request) => {
    const page = pageIn(last(request));
    if (!page) return missing("page", last(request));
    page.alive = dict(request.body).in_trash !== true;
    return { body: { object: "page", id: page.id, in_trash: page.alive === false, request_id: newId() }, unchecked: true };
  });
  return world;
}

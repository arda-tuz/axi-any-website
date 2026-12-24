import assert from "node:assert/strict";
import { test } from "node:test";
import { bare, bench, idOf } from "../search/fake.ts";
import type { SidebarWorld } from "./fake.ts";

const it = bench<SidebarWorld>("sidebar");
const names = (): string[] => it.state.tabs.map((tab) => tab.name);

test("the tabs with their shortcuts and sections, and what can be added", async () => {
  const tabs = (await it.ok()).tabs_of_sidebar;
  assert.deepEqual(tabs[0], { n: 1, name: "Home", icon: "home", shortcuts: "new_page, library, chat_dashboard", sections: "recents, favorites, private" });
  assert.equal(tabs[1].sections, "chats (50 rows)");
  const catalog = await it.ok("catalog");
  assert.deepEqual(catalog.shortcuts, [{ id: "library", what: "Open the Library" }]);
  assert.ok(catalog.sections.length > 5);
});

test("a tab is made, renamed, moved, changed and removed", async () => {
  const made = await it.ok("tab", "add", "Work", "--icon", "briefcase", "--sections", "favorites,private", "--shortcuts", "new_page,library", "--to", "1");
  assert.equal(made.outcome, "applied");
  assert.deepEqual(names(), ["Work", "Home", "Chat"]);
  assert.deepEqual([it.state.tabs[0]?.icon, it.state.tabs[0]?.shortcuts, it.state.tabs[0]?.sections], ["briefcase", ["new_page", "library"], ["favorites", "private"]]);
  await it.ok("tab", "rename", "work", "Job");
  await it.ok("tab", "move", "Job", "--to", "3");
  assert.deepEqual(names(), ["Home", "Chat", "Job"]);
  await it.ok("tab", "edit", "3", "--solid", "--icon", "rocket");
  assert.deepEqual([it.state.tabs[2]?.icon, it.state.tabs[2]?.isIconOutlined], ["rocket", false]);
  await it.ok("tab", "remove", "Job");
  assert.deepEqual(names(), ["Home", "Chat"]);
  assert.match(await it.no("VALIDATION_ERROR", "tab", "remove", "Job"), /1 {2}Home/);
});

test("sections and shortcuts are added once, moved, changed and removed", async () => {
  await it.ok("section", "add", "shared", "--to", "1");
  assert.deepEqual(it.state.tabs[0]?.sections, ["shared", "recents", "favorites", "private"]);
  assert.equal((await it.ok("section", "add", "shared")).outcome, "no-op");
  await it.ok("section", "move", "private", "--to", "1");
  await it.ok("section", "remove", "shared", "--tab", "Home");
  assert.deepEqual(it.state.tabs[0]?.sections, ["private", "recents", "favorites"]);
  await it.ok("section", "edit", "chats", "--tab", "Chat", "--rows", "5");
  assert.deepEqual(it.state.tabs[1]?.sections, [{ type: "chats", itemLimit: 5 }]);
  await it.ok("section", "add", `view://${idOf(9)}`, "--rows", "10", "--name", "Open tasks");
  assert.deepEqual(it.state.tabs[0]?.sections.at(-1), { type: "database_view", viewUrl: `view://${idOf(9)}`, itemLimit: 10, customName: "Open tasks" });
  await it.ok("shortcut", "add", idOf(4), "--to", "1");
  assert.deepEqual(it.state.tabs[0]?.shortcuts[0], { type: "page_link", pageUrl: `https://app.notion.com/p/${bare(idOf(4))}` });
  await it.ok("shortcut", "remove", idOf(4));
  await it.ok("shortcut", "remove", "chat_dashboard");
  assert.deepEqual(it.state.tabs[0]?.shortcuts, ["new_page", "library"]);
  await it.no("VALIDATION_ERROR", "section", "remove", "shared");
});

test("the whole sidebar as JSON, there and back, and what the site refuses", async () => {
  const { tabs } = await it.ok("show", "--raw");
  await it.ok("set", "--config", JSON.stringify(tabs.slice(0, 1)));
  assert.deepEqual(names(), ["Home"]);
  await it.ok("set", "--config", JSON.stringify({ tabs }));
  assert.deepEqual(names(), ["Home", "Chat"]);
  assert.match(await it.no("NOTION_ERROR", "section", "add", "walrus"), /unknown section walrus/);
  await it.no("VALIDATION_ERROR", "set", "--config", "{");
  assert.match(await it.text("tab", "remove", "Chat", "--dry-run"), /nothing was sent/);
  assert.deepEqual(names(), ["Home", "Chat"]);
});

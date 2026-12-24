import { randomUUID } from "node:crypto";
import { at, cursorView, defineWrite, dict, dicts, fail, flagBool, flagInt, flagList, flagString, list, pageFlags, pagePaging, plural, str, usage, view, walkPages, type Command, type Dict, type Group, type Parsed, type State, type WritePlan, type WriteStep } from "axi-site-kit";
import { link, parseRef, short } from "../../ids.ts";
import { readRecord, readRecords, time, titleOf } from "../../records.ts";
import { site } from "../../site.ts";
import { named, resolve } from "../../target.ts";
import { currentWorkspace } from "../../workspace.ts";
import { api } from "./api.ts";
import { givenFile, isMarkdown, type Given } from "./files.ts";

const BIN = "notion-axi";
/** Above this the official API refuses a text in one request; the importer takes files of any size. */
const REST_LIMIT = 400_000;

interface Place {
  what: "page" | "database" | "private" | "teamspace";
  id: string;
  /** The data source of a database. */
  source?: string;
  said: string;
}

/** Where the new pages go. */
async function placeOf(text: string): Promise<Place> {
  if (/^private$/i.test(text)) return { what: "private", id: "", said: "the private pages of the sidebar" };
  const team = /^teamspace:(.+)$/i.exec(text)?.[1];
  if (team) {
    const id = parseRef(team)?.id ?? usage(`'${team}' is not the id of a teamspace`, [`Run \`${BIN} people teams\` for the ids`]);
    return { what: "teamspace", id, said: `teamspace ${short(id)}` };
  }
  const { id, title } = await resolve(text);
  const block = await readRecord("block", id);
  const source = str(block?.collection_id) || str(at(block, "format.collection_pointer.id"));
  if (/^collection_view/.test(str(block?.type)) && source) return { what: "database", id, source, said: named("database", id, title) };
  if (block) return { what: "page", id, said: named("page", id, title ?? titleOf(block)) };
  if (await readRecord("collection", id)) return { what: "database", id, source: id, said: `data source ${short(id)}` };
  return fail("NOT_FOUND", `no page or database with the id ${id}, or this account cannot open it`, [`Run \`${BIN} search "<words>"\` to find it by its words`]);
}

interface Task {
  file: string;
  id: string;
  page: string;
  /** The rows of the file went into this database, which was there before. */
  merged?: boolean;
}

const UPLOADED = { fileURL: "(the address of the upload)", signedToken: "(the token of the upload)" };

/** The two requests that put a file where Notion can read it. */
function uploadSteps(file: Given, spaceId: string, from: number): WriteStep[] {
  return [
    {
      says: `ask for an address for ${file.name}`,
      operation: "import-address",
      input: { body: { bucket: "temporary", name: file.name, contentType: file.type, supportExtraHeaders: true, contentLength: file.data.length, spaceId } },
    },
    {
      says: `upload ${file.name}`,
      operation: "import-bytes",
      input: { space: "s3.us-west-2.amazonaws.com", path: { path: "(the address of the upload)" }, files: { file: { name: file.name, data: file.data, type: file.type } } },
      from: (answers) => {
        const given = dict(answers[from]);
        const to = new URL(str(given.signedPutUrl));
        return {
          space: to.hostname,
          path: { path: to.pathname.slice(1) },
          query: Object.fromEntries(to.searchParams),
          headers: Object.fromEntries(dicts(given.putHeaders).map((header) => [str(header.name), str(header.value)])),
          files: { file: { name: file.name, data: file.data, type: file.type } },
        };
      },
    },
  ];
}

interface Making {
  steps: WriteStep[];
  /** Read from the answers of these steps, in their order: which task works on the file, and where it puts it. */
  task: (answers: unknown[]) => Task;
}

/** What the page sends to have one uploaded file imported. */
async function importSteps(file: Given, to: Place, options: { into: boolean; confluence: boolean; from: number }): Promise<Making> {
  const { id: spaceId } = await currentWorkspace();
  const { from } = options;
  const ids = { flowId: randomUUID(), importId: randomUUID(), importInstanceId: randomUUID() };
  const uploaded = (answers: unknown[], step: number) => ({ fileURL: str(at(answers[step], "url")), signedToken: str(at(answers[step], "signedToken")) });
  const start = (says: string, body: Dict, request: Dict, more: (answers: unknown[]) => Dict): WriteStep => {
    const whole = (rest: Dict) => ({ body: { ...body, task: { ...dict(body.task), request: { ...request, ...rest } } } });
    return { says, operation: "import-start", input: whole(UPLOADED), from: (answers) => whole(more(answers)) };
  };

  if (file.ending === "zip") {
    if (to.what === "private" || to.what === "teamspace") usage("a .zip needs a page or a database to go to", [`${BIN} page create "Import" makes a page for it`]);
    // The import window makes the page first and has it filled. Into a database, or into the page itself, there is nothing to make.
    const makes = to.what === "page" && !options.into;
    const pages: WriteStep[] = makes ? [restPage({ page_id: to.id }, file.stem, undefined, `make the page '${file.stem}' for what is in ${file.name}`)] : [];
    const log: WriteStep[] = options.confluence ? [restPage({ page_id: to.id }, `${file.stem}: import log`, undefined, "make the page for the log of the import")] : [];
    const before = pages.length + log.length;
    const root = (answers: unknown[]): string => (makes ? str(at(answers[from], "id")) : to.id);
    const shown = makes ? "(the id of the new page)" : to.id;
    const steps = [...pages, ...log, ...uploadSteps(file, spaceId, from + before)];
    const zipOf = (answers: unknown[]) => uploaded(answers, from + before);
    const step = options.confluence
      ? start(`import ${file.name}`, { spaceId, entitySize: { importSource: "confluence", entity: "files", count: 1 }, task: { eventName: "parallelImportConfluenceExport" } }, { fileName: file.name, spaceId, page: { id: shown, spaceId }, loggerPageId: "(the id of the log page)", ...ids }, (answers) => ({ ...zipOf(answers), page: { id: root(answers), spaceId }, loggerPageId: str(at(answers[from + pages.length], "id")) }))
      : start(
          `import ${file.name}`,
          { spaceId, entitySize: { importSource: "zip", entity: "files", count: 1 }, task: { eventName: "zipImporterParent" } },
          { fileName: file.name, spaceId, rootPageId: shown, rootTableId: to.what === "database" ? "collection" : "block", ...(to.what === "database" ? { importIntoCollection: true } : {}), ...ids, userTimeZone: zone(), importEntryPoint: "modal" },
          (answers) => ({ ...zipOf(answers), rootPageId: to.what === "database" ? to.source : root(answers) }),
        );
    steps.push(step);
    return { steps, task: (answers) => ({ file: file.name, id: str(at(answers[from + steps.length - 1], "taskId")), page: root(answers) }) };
  }

  const pointer = { table: "block", id: to.id, spaceId };
  const table = /^(csv|xlsx)$/.test(file.ending);
  const location: Dict = to.what === "private" ? { type: "privatePage" } : to.what === "teamspace" ? { type: "team", teamId: to.id } : to.what === "database" ? { type: "collection", pointer: { table: "collection", id: to.source, spaceId } } : { type: "block", pointer };
  const merges = to.what === "database" && table;
  const destination: Dict = options.into ? { type: "replaceBlock", block: { id: to.id, spaceId } } : merges ? { type: "mergeIntoCollection", collection: { id: to.source, spaceId } } : { type: "createPage", importLocation: location };
  const steps = [
    ...uploadSteps(file, spaceId, from),
    start(`import ${file.name}`, { spaceId, entitySize: { importSource: file.ending === "csv" ? "csv" : "file", entity: "files", count: 1 }, task: { eventName: "importFile" } }, { spaceId, fileName: file.name, destination, ...ids, userTimeZone: zone(), importEntryPoint: "modal", fileSize: file.data.length }, (answers) => uploaded(answers, from)),
  ];
  return { steps, task: (answers) => ({ file: file.name, id: str(at(answers[from + 2], "taskId")), page: merges || options.into ? to.id : str(at(answers[from + 2], "singleFileImportResponse.landingPageId")), merged: merges }) };
}

const zone = (): string => Intl.DateTimeFormat().resolvedOptions().timeZone;

/** A page through the official API. A text that starts with a heading gives the page its title there. */
function restPage(parent: Dict, title: string | undefined, markdown: string | undefined, says: string): WriteStep {
  return { says, operation: "rest-import-page", input: { body: { parent, ...(title === undefined ? {} : { properties: { title: { title: [{ type: "text", text: { content: title } }] } } }), ...(markdown === undefined ? {} : { markdown }) } } };
}

const markdownStep = (file: Given, to: Place): Making["steps"] => {
  const text = file.data.toString("utf8").replace(/^\uFEFF/, "");
  const parent: Dict = to.what === "database" ? { data_source_id: to.source } : { page_id: to.id };
  return [restPage(parent, /^\s*# \S/.test(text) ? undefined : file.stem, text, `make a page of ${file.name}`)];
};

const wait = (ms: number): Promise<void> => new Promise((done) => setTimeout(done, ms));

/** Ask until every import has ended or the time is up, and say of each file what became of it. */
async function outcome(tasks: Task[], made: State, seconds: number): Promise<{ state: State; bad: State }> {
  const { id: spaceId } = await currentWorkspace();
  const state: State = { ...made };
  const bad: State = {};
  const until = Date.now() + seconds * 1000;
  const ended: Task[] = [];
  let open = tasks;
  while (open.length) {
    const said = dicts(await api.call("import-state", { body: { spaceId, workflowExecutionIds: open.map((task) => task.id) } }));
    open = open.filter((task) => {
      const one = said.find((entry) => str(entry.taskId, str(entry.id)) === task.id) ?? (open.length === 1 ? said[0] : undefined);
      if (one?.state === "success") return !ended.push(task);
      if (one?.state === "failure") {
        state[task.file] = `failed: ${str(at(one, "error.message"), str(one.error, "Notion gives no reason"))}`;
        bad[task.file] = "imported";
        return false;
      }
      return true;
    });
    if (!open.length || Date.now() >= until) break;
    await wait(800);
  }
  if (ended.length) {
    const pages = await readRecords(ended.map((task) => ({ table: "block", id: task.page })));
    // A database has its name in its data source.
    const sources = await Promise.all(pages.map((page) => (page?.collection_id ? readRecord("collection", str(page.collection_id)) : undefined)));
    ended.forEach((task, i) => {
      const kind = sources[i] ? "database" : "page";
      state[task.file] = `${task.merged ? "rows added to " : ""}${named(kind, task.page, titleOf(sources[i] ?? pages[i]))}`;
    });
  }
  for (const task of open) {
    state[task.file] = `still at work after ${seconds} s: ${link(task.page)}`;
    bad[task.file] = "imported";
  }
  return { state, bad };
}

const file: Command = defineWrite(api, {
  spec: {
    path: "import file",
    summary: "Make pages or databases of files: markdown, text, html, csv, xlsx, docx, pdf, epub, and .zip exports of Notion, Confluence and others",
    positionals: [{ name: "file", desc: "One or more files", required: true, variadic: true }],
    flags: [
      { name: "to", type: "string", value: "<page>", required: true, desc: "Where they go: a page, a database (rows of a .csv are added to it, anything else becomes one page in it), `private`, or `teamspace:<id>`" },
      { name: "into", type: "boolean", desc: "Fill the page of --to itself, which has to be empty, instead of a new page below it" },
      { name: "from", type: "string", value: "<service>", choices: ["confluence"], desc: "The .zip is a space exported from Confluence (HTML export)" },
      { name: "wait", type: "int", value: "<seconds>", default: 180, desc: "How long to wait for the result; 0 returns as soon as the import has started" },
    ],
    examples: [`${BIN} import notes.md table.csv --to <page>`, `${BIN} import more-rows.csv --to <database>`, `${BIN} import export.zip --to <page>`],
    notes: ["Markdown goes through the official API and is there at once; every other kind takes Notion 5 to 15 s", "Pictures a markdown or html file points at on this computer come along only inside a .zip with it", "Of every .zip Notion keeps a page `Import log` in the private pages; `import list` names it"],
  },
  plan: async (parsed) => {
    const files = await Promise.all(parsed.positionals.map(givenFile));
    const to = await placeOf(flagString(parsed, "to") as string);
    const into = flagBool(parsed, "into");
    const confluence = flagString(parsed, "from") === "confluence";
    const seconds = flagInt(parsed, "wait") ?? 180;
    if (into && (files.length > 1 || to.what !== "page")) usage("--into takes one file and a page");
    if (confluence && (to.what !== "page" || files.some((one) => one.ending !== "zip"))) usage("--from confluence takes a .zip and a page");
    const steps: WriteStep[] = [];
    const making: Array<{ file: Given; start: number; task?: Making["task"] }> = [];
    for (const one of files) {
      const direct = isMarkdown(one) && !into && one.data.length < REST_LIMIT && (to.what === "page" || to.what === "database");
      const made: { steps: WriteStep[]; task?: Making["task"] } = direct ? { steps: markdownStep(one, to) } : await importSteps(one, to, { into, confluence, from: steps.length });
      making.push({ file: one, start: steps.length, ...(made.task ? { task: made.task } : {}) });
      steps.push(...made.steps);
    }
    // The answers of all steps but the last reach a plan through `from` only, so the last step hands them on.
    const answers: unknown[] = [];
    const last = steps.at(-1) as WriteStep;
    steps[steps.length - 1] = { ...last, from: (before) => (answers.push(...before), last.from ? last.from(before) : last.input) };
    const plan: WritePlan = {
      target: to.said,
      effect: `import ${files.map((one) => one.name).join(", ")}`,
      done: `imported ${plural(files.length, "file")}`,
      steps,
      whole: true,
      after: (answer) => {
        answers.push(answer);
        return undefined;
      },
      read: async () => {
        // Before the import there is nothing of it to see.
        if (!answers.length) return {};
        const made = Object.fromEntries(making.filter((one) => !one.task).map((one) => [one.file.name, link(str(at(answers[one.start], "id")))]));
        const tasks = making.flatMap((one) => (one.task ? [one.task(answers)] : []));
        if (seconds === 0) return { ...made, ...Object.fromEntries(tasks.map((task) => [task.file, `started: ${link(task.page)}`])) };
        const { state, bad } = await outcome(tasks, made, seconds);
        // A file that failed is held against what was asked for, so the command does not call it done.
        if (Object.keys(bad).length) plan.sets = bad;
        return state;
      },
      check: `${BIN} import list`,
    };
    return plan;
  },
});

const address = (text: string): string => {
  try {
    const url = new URL(/^[a-z]+:\/\//i.test(text) ? text : `https://${text}`);
    if (/^https?:$/.test(url.protocol)) return url.href;
  } catch {
    // said below
  }
  return usage(`'${text}' is no web address`);
};

const web: Command = defineWrite(api, {
  spec: {
    path: "import web",
    summary: "Clip web pages: each becomes a page with its title, address and content, as Notion's web clipper saves it",
    positionals: [{ name: "url", desc: "One or more web addresses", required: true, variadic: true }],
    flags: [
      { name: "to", type: "string", value: "<page>", required: true, desc: "The page or database that gets them" },
      { name: "title", type: "repeat", value: "<title>", desc: "Title of the first address, the second...; without it Notion takes the address until the content is there" },
    ],
    examples: [`${BIN} import web https://example.com/article --to <page>`, `${BIN} import web <url> <url> --to "Reading list"`],
    notes: ["Notion fetches the content itself, some seconds after the command; a page behind a sign-in stays empty"],
  },
  noDiff: "a new page has no state before",
  plan: async (parsed) => {
    const urls = parsed.positionals.map(address);
    const titles = flagList(parsed, "title");
    const to = await resolve(flagString(parsed, "to") as string);
    return {
      target: named("page or database", to.id, to.title),
      effect: `clip ${urls.join(", ")}`,
      done: `clipped ${plural(urls.length, "web page")}`,
      operation: "import-clip",
      input: { body: { type: "block", blockId: to.id, property: "content", items: urls.map((url, i) => ({ url, title: titles[i] ?? url })), from: "chrome" } },
      whole: true,
      after: (answer) => {
        const ids = list(at(answer, "createdBlockIds")).map(String);
        return ids.length ? Object.fromEntries(ids.map((id, i) => [urls[i] ?? `page ${i + 1}`, link(id)])) : undefined;
      },
    };
  },
});

const done: Command = {
  spec: {
    path: "import list",
    kind: "read",
    summary: "List the imports of the workspace: those at work and those that ended, with what came of them",
    flags: pageFlags("about 20 imports"),
    examples: [`${BIN} import list`],
    screen: "list",
  },
  run: async (parsed: Parsed) => {
    const { id: spaceId } = await currentWorkspace();
    const { limit, after } = pagePaging(parsed);
    const [walked, active] = await Promise.all([
      walkPages(site, {
        list: "imports",
        limit,
        after,
        ask: async (cursor) => dict(await api.call("import-done", { body: { spaceId, ...(cursor ? { paginationKey: JSON.parse(cursor) as unknown } : {}) } })),
        rows: (page) => dicts(page.items),
        id: (row) => str(row.taskId),
        next: (page) => (page.nextPageKey ? JSON.stringify(page.nextPageKey) : undefined),
      }),
      after ? [] : api.call("import-state", { body: { spaceId, workflowExecutionIds: [] } }).then(dicts),
    ]);
    return cursorView({
      name: "imports",
      noun: "import",
      view: view("imports of this workspace", "newest first"),
      page: "https://app.notion.com",
      open: `${BIN} page get <page>`,
      rows: walked.rows.map((row) => {
        const failed = Number(row.entityFailedCount ?? 0);
        return { what: str(row.displayName, str(row.importSource)), state: str(row.importStatus), done: Number(row.entitySuccessCount ?? 0) || failed ? `${str(row.entitySuccessCount, "0")} of ${str(row.totalEntityCount, "0")}${failed ? `, ${failed} failed` : ""}` : "", ended: time(row.completedAt) || str(row.completedAt).slice(0, 16).replace("T", " "), page: short(str(row.landingPageId, str(row.loggerPageId))) };
      }),
      after,
      next: walked.next,
      moreCommand: `${BIN} import list${limit ? ` --limit ${limit}` : ""}`,
      ...(active.length ? { extra: { at_work: active.map((one) => `${str(one.taskId, str(one.id))}: ${str(one.state)}`).join(", ") } } : {}),
    });
  },
};

const group: Group = {
  name: "import",
  summary: "Bring in files (markdown, html, csv, docx, pdf, xlsx, epub, zip) and web pages as Notion pages",
  kind: "write",
  subcommands: { file, web, list: done },
  fallback: "file",
};

export default group;

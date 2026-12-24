import { readFile } from "node:fs/promises";
import { basename } from "node:path";
import { fail, usage } from "axi-site-kit";

/** What the import window takes, by the end of the file's name. A program for old Word files knows these as documents too. */
const TYPES: Record<string, string> = {
  md: "text/markdown",
  markdown: "text/markdown",
  mdown: "text/markdown",
  mkdn: "text/markdown",
  mkd: "text/markdown",
  txt: "text/plain",
  html: "text/html",
  htm: "text/html",
  csv: "text/csv",
  docx: "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
  dotx: "application/vnd.openxmlformats-officedocument.wordprocessingml.template",
  docm: "application/vnd.ms-word.document.macroEnabled.12",
  dotm: "application/vnd.ms-word.template.macroEnabled.12",
  pdf: "application/pdf",
  epub: "application/epub+zip",
  xlsx: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
  zip: "application/zip",
};

/** What an outside service exports that Notion takes in another form only. */
const ELSEWHERE: Record<string, string> = {
  enex: "Notion takes no .enex file: Evernote is imported by signing in to it, `notion-axi ui import evernote`",
  json: "Notion takes no .json file: Trello is imported by signing in to it (`notion-axi ui import trello`), or export the board as .csv",
  xls: "Notion takes no .xls file: save it as .xlsx or .csv",
  doc: "Notion takes no .doc file: save it as .docx",
  odt: "Notion takes no .odt file: save it as .docx",
  tsv: "Notion takes no .tsv file: save it as .csv",
};

export interface Given {
  path: string;
  name: string;
  /** The name without its ending: the title of the new page, as in the import window. */
  stem: string;
  ending: string;
  type: string;
  data: Buffer;
}

export async function givenFile(path: string): Promise<Given> {
  const name = basename(path);
  const ending = /\.([^.]+)$/.exec(name)?.[1]?.toLowerCase() ?? "";
  const type = TYPES[ending] ?? usage(`'${name}' cannot be imported`, [ELSEWHERE[ending] ?? `Notion imports ${Object.keys(TYPES).map((one) => `.${one}`).join(", ")}`, "To keep the file itself in a page: `notion-axi file add <page> <path>`"]);
  const data = await readFile(path).catch(() => fail("IO_ERROR", `could not read ${path}`));
  if (!data.length) usage(`'${name}' is empty`);
  return { path, name, stem: name.slice(0, -ending.length - 1), ending, type, data };
}

export const isMarkdown = (file: Given): boolean => /^(md|markdown|mdown|mkdn|mkd)$/.test(file.ending);

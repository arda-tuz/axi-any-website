import { dict, isDict, oneLine, str, type Dict } from "axi-site-kit";
import { site } from "./site.ts";

/** How a project, a person, a time and a file of Overleaf look in every output. */

export const HOME = site.origin;
export const BIN = site.bin;
export type Row = Record<string, unknown>;

/** Overleaf's times, as text or as a number, as `2026-12-23 05:37`, always UTC. */
export function when(value: unknown): string {
  const time = typeof value === "string" ? Date.parse(value) : typeof value === "number" ? value : Number.NaN;
  return Number.isNaN(time) ? "-" : new Date(time).toISOString().slice(0, 16).replace("T", " ");
}
/** Text on one line of a table; `full` keeps all of it. */
export const short = (text: unknown, full = false, max = 160): string => oneLine(str(text), full ? Number.MAX_SAFE_INTEGER : max) || "-";

/** A person as `Ada Deneme <ada@example.org>`: some answers write the names one way, some another. */
export function who(person: unknown): string {
  const one = dict(person);
  const name = [str(one.first_name) || str(one.firstName), str(one.last_name) || str(one.lastName)].filter(Boolean).join(" ");
  const email = str(one.email);
  return name && email ? `${name} <${email}>` : name || email || str(one.id) || str(one._id) || "-";
}

export const pageOf = (id: string): string => `${HOME}/project/${id}`;
/** What the account may do in a project, in the words of the page. */
const LEVELS: Record<string, string> = { owner: "owner", readAndWrite: "can edit", readWrite: "can edit", readOnly: "can view", review: "can review" };
export const level = (value: unknown): string => LEVELS[str(value)] ?? (str(value) || "-");
export const projectName = (id: string, name: string): string => `project ${id} "${name}"`;

/** A value as one shell word. */
export const word = (text: string): string => (/^[\w.:=+/@%-]+$/.test(text) ? text : `'${text.replace(/'/g, "'\\''")}'`);
export const isTrue = (value: unknown): boolean => value === true;
export const linkedFrom = (data: unknown): string => {
  const from = isDict(data) ? (data as Dict) : {};
  if (from.provider === "url") return `the address ${str(from.url)}`;
  if (from.provider === "project_file") return `${str(from.source_entity_path).replace(/^\//, "")} of project ${str(from.source_project_id) || str(from.v1_source_doc_id)}`;
  if (from.provider === "project_output_file") return `the compiled ${str(from.source_output_file_path)} of project ${str(from.source_project_id) || str(from.v1_source_doc_id)}`;
  return str(from.provider);
};

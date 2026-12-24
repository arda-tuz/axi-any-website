import { section } from "../../tools.ts";

export interface Note {
  title: string;
  /** Ids of the people who were there. */
  attendees: string[];
  link: string;
  summary: string;
  notes: string;
  /** Undefined when the site left it out, because it was not asked for. */
  transcript?: string;
}

const attribute = (tag: string, name: string): string => new RegExp(`\\s${name}="([^"]*)"`).exec(tag)?.[1] ?? "";

/** The meeting notes in the text of a page. */
export function notesIn(text: string): Note[] {
  return [...text.matchAll(/^[ \t]*(<meeting-notes(?:\s[^>]*)?>)\n?([\s\S]*?)<\/meeting-notes>/gm)].map(([, open = "", body = ""]) => {
    const said = section(body, "meeting-notes-section-transcript");
    const left = /^\s*Transcript omitted\./.test(said);
    return {
      title: body.split(/<(?:meeting-notes-section-)?(?:summary|notes|transcript)>/)[0]?.replace(/<\/?p>/g, "").trim() ?? "",
      attendees: attribute(open, "attendees").split(",").map((one) => one.trim().replace(/^user:\/\//, "")).filter(Boolean),
      link: attribute(open, "view-url"),
      summary: (section(body, "meeting-notes-section-summary") || section(body, "summary")).trim(),
      notes: (section(body, "meeting-notes-section-notes") || section(body, "notes")).trim(),
      ...(left || !said ? {} : { transcript: spoken(said) }),
    };
  });
}

/** Each part of a transcript names who said it: `Ada: good morning`. */
const spoken = (text: string): string =>
  text
    .replace(/<line([^>]*)>\n?([\s\S]*?)\n?<\/line>/g, (_, tag: string, words: string) => `${attribute(tag, "speaker-name") || attribute(tag, "speaker")}: ${words.trim()}`)
    .replace(/\n{2,}/g, "\n")
    .trim();

/** What is left to do, out of the check boxes of the summary and the notes. */
export const actionsIn = (note: Note): Array<{ done: string; what: string }> => [...`${note.summary}\n${note.notes}`.matchAll(/^\s*- \[([ x])\] (.+)$/gm)].map(([, mark, what = ""]) => ({ done: mark === "x" ? "yes" : "no", what: what.trim() }));

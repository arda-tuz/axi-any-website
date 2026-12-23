import { oneLine } from "axi-site-kit";

/** A LaTeX log as the page shows it: what went wrong, in which file and line. */
export interface Entry { place: string; what: string; near: string }
export interface Log { errors: Entry[]; warnings: Entry[]; boxes: Entry[]; pages: number | undefined }

/** TeX breaks its lines after 79 signs, in the middle of names. */
const whole = (log: string): string[] => {
  const lines: string[] = [];
  let open = false;
  for (const line of log.split("\n")) {
    if (open) lines[lines.length - 1] += line;
    else lines.push(line);
    open = line.length === 79 && !line.endsWith("...");
  }
  return lines;
};

export function readLog(log: string): Log {
  const out: Log = { errors: [], warnings: [], boxes: [], pages: undefined };
  const lines = whole(log);
  // TeX writes "(" and a name when it opens a file, and ")" when it closes one; other brackets count too, so that they pair up.
  const files: string[] = [];
  const here = (): string => files.findLast((one) => one !== "") ?? "";
  const place = (line?: string): string => `${here() || "?"}${line ? `:${line}` : ""}`;
  for (let i = 0; i < lines.length; i += 1) {
    const line = lines[i] as string;
    const error = /^! (.*)/.exec(line);
    if (error) {
      let what = error[1] as string;
      let at: RegExpExecArray | null = null;
      let to = i;
      for (; to < Math.min(lines.length, i + 40) && !at; to += 1) at = /^l\.(\d+) ?(.*)/.exec(lines[to] as string);
      if (/^(LaTeX|Package|Class) /.test(what)) for (let k = i + 1; k < to && /^\([\w-]+\) {2,}/.test(lines[k] as string); k += 1) what += ` ${(lines[k] as string).replace(/^\([\w-]+\) +/, "")}`;
      // An error that ends the run names no line: "Emergency stop", "==> Fatal error".
      if (at || !/^(Emergency stop|==> Fatal)/.test(what)) out.errors.push({ place: place(at?.[1]), what: oneLine(what.replace(/^LaTeX Error: /, ""), 400), near: at?.[2]?.trim() || "-" });
      else if (!out.errors.length) out.errors.push({ place: place(), what, near: "-" });
      if (at) i = to;
      continue;
    }
    const warning = /^(?:(LaTeX|Package|Class|pdfTeX|LuaTeX|XeTeX)(?: ([\w-]+))?(?: Font)? [Ww]arning|LaTeX Font Warning)(?: \(ext4\))?: (.*)/.exec(line);
    if (warning) {
      let what = warning[3] as string;
      while (/^\([\w-]+\) {2,}\S/.test(lines[i + 1] ?? "") || (/^ {2,}\S/.test(lines[i + 1] ?? "") && !/[.!]$/.test(what))) what += ` ${(lines[(i += 1)] as string).replace(/^\([\w-]+\) +/, "").trim()}`;
      const at = /on input line (\d+)/.exec(what);
      out.warnings.push({ place: place(at?.[1]), what: oneLine(`${warning[2] && warning[1] !== "LaTeX" ? `${warning[2]}: ` : ""}${what.replace(/ on input line \d+\.?$/, "")}`, 400), near: "-" });
      continue;
    }
    const box = /^((?:Over|Under)full \\[hv]box) \(([^)]*)\) (.*)/.exec(line);
    if (box) {
      const at = /lines? (\d+)(?:--(\d+))?/.exec(box[3] as string);
      out.boxes.push({ place: place(at?.[1]), what: `${box[1]}, ${box[2]}`, near: oneLine((lines[i + 1] ?? "").replace(/\\[A-Z]+\/\S+ /g, "").replace(/^\[\]/, ""), 120) || "-" });
      i += 1;
      continue;
    }
    const written = /Output written on .*?\((\d+) pages?/.exec(line);
    if (written) out.pages = Number(written[1]);
    for (const [sign, name] of [...line.matchAll(/\(((?:\.{0,2}\/|[\w-]+[\w ./-]*\.(?:tex|sty|cls|bbl|aux|toc|bib|def|cfg|clo|ldf|fd|out|lof|lot|tikz)\b)[^\s()<>{}[\]]*)|\(|\)/g)]) {
      if (sign === ")") files.pop();
      else files.push(name && !name.startsWith("/usr/") ? name.replace(/^(?:\.\/)+/, "").replace(/^\/compile\//, "") : "");
    }
  }
  return out;
}

/** What BibTeX and Biber complain about. */
export const readBib = (log: string): Entry[] =>
  [...log.matchAll(/^(?:Warning--|(?:INFO|WARN|ERROR) - (?=.*(?:not found|didn|missing|error|cannot|duplicate)))(.*(?:\n--.*)?)|^(I couldn't open.*|.*---line \d+ of file .*)/gim)].map((match) => {
    const what = oneLine(match[1] ?? match[2] ?? "", 300);
    const at = /line (\d+) of file (\S+)/.exec(what);
    return { place: at ? `${at[2]}:${at[1]}` : "the bibliography", what: what.replace(/ ?--?-?line \d+ of file \S+/, ""), near: "-" };
  });

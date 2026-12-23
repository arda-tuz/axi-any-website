import type { Command, Group, Output } from "../command.ts";
import { usage } from "../errors.ts";
import type { Api } from "../http.ts";
import { concurrency, listDriftReports, readSession, readSettings, saveDefault, stateDir, tilde, writeSettings } from "../state.ts";
import { setWith } from "../target.ts";

export function configGroup<Id extends string>(api: Api<Id>): Group {
  const site = api.site;
  const bin = site.bin;
  const targets = Object.keys(site.defaults ?? {});
  const keys = [...targets, "concurrency"];

  const show: Command = {
    spec: { path: "config", summary: "Show settings and where this tool keeps its files", examples: [`${bin} config`] },
    run: async (): Promise<Output> => {
      const settings = readSettings(site);
      const session = readSession(site);
      const defaults = Object.fromEntries(
        targets.map((key) => {
          const saved = settings.defaults?.[key];
          return [key, saved ? (saved.label && saved.label !== saved.value ? `${saved.value} (${saved.label})` : saved.value) : `not set: \`${setWith(site, key)}\``];
        }),
      );
      return {
        settings: { ...defaults, concurrency: concurrency(site) },
        session: site.sessionless ? "none needed: this tool reads what is public" : session ? `stored for ${session.user?.name ?? "unknown"} (${session.via})` : "not signed in",
        files: tilde(stateDir(site)),
        drift_reports: listDriftReports(site).length,
      };
    },
  };

  const set: Command = {
    spec: {
      path: "config set",
      summary: "Save a setting",
      positionals: [
        { name: "key", desc: keys.join(" | "), required: true },
        { name: "value", desc: "The value to save", required: true },
      ],
      notes: [
        ...targets.map((key) => `${key}: ${site.defaults?.[key]?.what ?? "a default target"}`),
        "concurrency: how many requests a bulk command keeps in flight at once (1 to 64)",
      ],
      examples: [`${bin} config set ${keys[0]} ${targets.length ? "<value>" : "8"}`],
    },
    run: async (parsed): Promise<Output> => {
      const [key, value] = parsed.positionals as [string, string];
      if (!keys.includes(key)) usage("unknown setting", [`settings: ${keys.join(", ")}`]);
      if (key === "concurrency") {
        const n = Number(value);
        if (!Number.isInteger(n) || n < 1 || n > 64) usage("concurrency is a whole number from 1 to 64");
        if (readSettings(site).concurrency === n) return { concurrency: `${n} (already set, no-op)` };
        writeSettings(site, { ...readSettings(site), concurrency: n });
        return { concurrency: n };
      }
      if (readSettings(site).defaults?.[key]?.value === value) return { [key]: `${value} (already set, no-op)` };
      saveDefault(site, key, value);
      return { [key]: value, note: `commands that take --${key} use this value when the flag is not given` };
    },
  };

  const unset: Command = {
    spec: {
      path: "config unset",
      summary: "Forget a saved setting",
      positionals: [{ name: "key", desc: keys.join(" | "), required: true }],
      examples: [`${bin} config unset ${keys[0]}`],
    },
    run: async (parsed): Promise<Output> => {
      const key = parsed.positionals[0] as string;
      if (!keys.includes(key)) usage("unknown setting", [`settings: ${keys.join(", ")}`]);
      const settings = readSettings(site);
      if (key === "concurrency") {
        if (settings.concurrency === undefined) return { concurrency: "not set (no-op)" };
        const { concurrency: _dropped, ...rest } = settings;
        writeSettings(site, rest);
        return { concurrency: `back to the default (${concurrency(site)})` };
      }
      if (!settings.defaults?.[key]) return { [key]: "not set (no-op)" };
      saveDefault(site, key, undefined);
      return { [key]: "forgotten" };
    },
  };

  return { name: "config", summary: "Show or change settings", subcommands: { show, set, unset }, fallback: "show" };
}

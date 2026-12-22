import type { Group } from "axi-site-kit";
import { exportClass, exportCmd } from "./export.ts";
import { glance } from "./glance.ts";
import { report } from "./report.ts";
import { stats } from "./stats.ts";

const group: Group = {
  name: "instr-stats",
  summary: "Class statistics as the class's instructors see them: Class at a Glance of the class page, the Statistics tab (View, Export) and the class report",
  subcommands: { glance, stats, export: exportCmd, "export-class": exportClass, report },
  fallback: "glance",
};

export default group;

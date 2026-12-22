// Build the package: compile src/ to dist/, make the bin executable, and take a copy of the kit's
// docs (the fixture format, the output vocabulary) so that they travel with the version they describe.
import { execFileSync } from "node:child_process";
import { chmodSync, cpSync, rmSync } from "node:fs";

rmSync("dist", { recursive: true, force: true });
execFileSync("tsc", ["-p", "tsconfig.json"], { stdio: "inherit" });
chmodSync("dist/bin/site-kit.js", 0o755);
rmSync("docs", { recursive: true, force: true });
cpSync("../../docs", "docs", { recursive: true });

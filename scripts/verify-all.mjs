// One-command local audit for FitProof's standalone verification scripts.
// Runs scripts/verify-qr.mjs, scripts/verify-roi.mjs, and
// scripts/verify-snapshot.mjs sequentially, prints a crisp summary table,
// and exits non-zero if any check fails. Zero new dependencies.
//
// Run: node scripts/verify-all.mjs

import { execFileSync } from "child_process";
import path from "path";
import { fileURLToPath } from "url";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const REPO_ROOT = path.resolve(__dirname, "..");

const SCRIPTS = [
  { id: "verify-qr", file: path.join(REPO_ROOT, "scripts", "verify-qr.mjs") },
  { id: "verify-roi", file: path.join(REPO_ROOT, "scripts", "verify-roi.mjs") },
  {
    id: "verify-snapshot",
    file: path.join(REPO_ROOT, "scripts", "verify-snapshot.mjs"),
  },
];

function padRight(text, width) {
  return text + " ".repeat(Math.max(0, width - text.length));
}

async function main() {
  const results = [];
  let overallExitCode = 0;

  console.log("FitProof standalone verification audit\n");
  console.log(
    padRight("Script", 18) + "| " + padRight("Status", 10) + "| Output",
  );
  console.log(
    "-".repeat(18) + "-+-" + "-".repeat(10) + "-+-" + "-".repeat(40),
  );

  for (const script of SCRIPTS) {
    let exitCode;
    let stdout = "";
    let stderr = "";
    try {
      const result = execFileSync("node", [script.file], {
        encoding: "utf8",
        maxBuffer: 10 * 1024 * 1024,
      });
      exitCode = 0;
      stdout = typeof result === "string" ? result : "";
    } catch (error) {
      exitCode = error.status || 1;
      stdout = typeof error.stdout === "string" ? error.stdout : "";
      stderr = typeof error.stderr === "string" ? error.stderr : "";
    }

    const passed = exitCode === 0;
    if (!passed) {
      overallExitCode = 1;
    }
    results.push({ id: script.id, passed, stdout, stderr });

    const lines = stdout
      .trim()
      .split("\n")
      .filter((line) => line.length > 0);
    const lastLine = lines[lines.length - 1] || "";
    // Prefer the final "All ... passed/failed" summary line if present.
    const summaryLine = lines.findLast((line) => line.startsWith("All "));
    const displayLine = summaryLine || lastLine;
    const status = passed ? "PASS" : "FAIL";
    console.log(
      padRight(script.id, 18) +
        "| " +
        padRight(status, 10) +
        "| " +
        displayLine,
    );
    if (!passed && stderr) {
      console.log("  stderr: " + stderr.split("\n").slice(0, 3).join(" | "));
    }
  }

  console.log(
    "\n" +
      "-".repeat(18) +
      "-+-" +
      "-".repeat(10) +
      "-+-" +
      "-".repeat(40),
  );
  const passedCount = results.filter((r) => r.passed).length;
  console.log(
    `Summary: ${passedCount} / ${results.length} script(s) passed.`,
  );

  if (overallExitCode !== 0) {
    console.error("One or more verification scripts failed.");
    process.exit(overallExitCode);
  }
  console.log("All standalone verification scripts passed.");
  process.exit(0);
}

void main();

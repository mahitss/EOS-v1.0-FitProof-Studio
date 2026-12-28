// One-command submission guard for FitProof Studio. Zero dependencies: runs
// scripts/verify-all.mjs and scripts/check-live.mjs (passing --require-live
// when invoked with --live) and prints a single Submission Readiness summary.
//
// Run: node scripts/preflight-submit.mjs
//      node scripts/preflight-submit.mjs --live
//
// Default exit code: 0 when the standalone suite passes (3/3) and both the
// web and API endpoints return HTTP 200 (honest demo mode is allowed).
// With --live: exits 0 only when /healthz also reports mode=live; exits 2 when
// /healthz reports mode=demo (with the Render action printed); other failures
// exit 1. Uses process.exitCode only (never process.exit()).

import { spawnSync } from "node:child_process";
import path from "node:path";
import { fileURLToPath } from "node:url";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const VERIFY_ALL = path.join(__dirname, "verify-all.mjs");
const CHECK_LIVE = path.join(__dirname, "check-live.mjs");

const WEB_DISPLAY = "https://fitproof-studio.vercel.app";
const RENDER_SERVICE = "srv-dcnuuj4ipgvc73dplsug";

function runNode(scriptPath, extraArgs) {
  const result = spawnSync(process.execPath, [scriptPath, ...extraArgs], {
    encoding: "utf8",
    maxBuffer: 10 * 1024 * 1024,
    timeout: 180000,
  });
  return {
    status: typeof result.status === "number" ? result.status : 1,
    stdout: typeof result.stdout === "string" ? result.stdout : "",
    stderr: typeof result.stderr === "string" ? result.stderr : "",
    error: result.error ? String(result.error.message || result.error) : null,
  };
}

function extractHttpStatus(line) {
  if (!line) return null;
  const ok = line.match(/->\s*OK\s+(\d{3})/);
  if (ok) return ok[1];
  const failed = line.match(/HTTP\s+(\d{3})/);
  if (failed) return failed[1];
  return null;
}

function extractMode(line) {
  if (!line) return "unknown";
  const match = line.match(/\bmode=([A-Za-z0-9_-]+)/);
  return match ? match[1] : "unknown";
}

async function main() {
  const args = process.argv.slice(2);
  const unknown = args.filter((arg) => arg !== "--live");
  if (unknown.length > 0) {
    console.error("Unknown argument(s): " + unknown.join(", "));
    console.error("Usage: node scripts/preflight-submit.mjs [--live]");
    process.exitCode = 64;
    return;
  }
  const requireLive = args.includes("--live");

  const verify = runNode(VERIFY_ALL, []);
  const liveArgs = requireLive ? ["--require-live"] : [];
  const live = runNode(CHECK_LIVE, liveArgs);

  const verifySummaryMatch = verify.stdout.match(
    /Summary:\s*(\d+)\s*\/\s*(\d+)\s+script\(s\) passed\./,
  );
  const suitePassed =
    verify.status === 0 &&
    verifySummaryMatch !== null &&
    verifySummaryMatch[1] === verifySummaryMatch[2];
  const suiteLabel = verifySummaryMatch
    ? verifySummaryMatch[1] + "/" + verifySummaryMatch[2] + " " + (suitePassed ? "PASS" : "FAIL")
    : "FAIL";

  const liveLines = live.stdout.split(/\r?\n/);
  const webLine = liveLines.find((line) => line.startsWith("Web "));
  const apiLine = liveLines.find((line) => line.startsWith("API "));

  const webStatus = extractHttpStatus(webLine);
  const apiStatus = extractHttpStatus(apiLine);
  const apiMode = extractMode(apiLine);

  const webOk = webStatus === "200";
  const apiOk = apiStatus === "200";
  const liveMode = apiMode === "live";
  const demoMode = apiMode === "demo";

  let remainingAction;
  if (webOk && apiOk && suitePassed && liveMode) {
    remainingAction = "READY TO SUBMIT";
  } else if (demoMode) {
    remainingAction =
      "SET CLOTHSY_API_KEY ON RENDER " + RENDER_SERVICE;
  } else if (!suitePassed) {
    remainingAction = "FIX STANDALONE VERIFICATION SUITE (3/3 PASS)";
  } else {
    remainingAction = "FIX FAILED WEB/API CHECKS ABOVE";
  }

  console.log("Submission Readiness");
  console.log("--------------------");
  console.log(
    "Web:              " +
      (webOk ? "HTTP " + webStatus : webStatus ? "HTTP " + webStatus + " (FAIL)" : "UNREACHABLE") +
      " (" +
      WEB_DISPLAY +
      ")",
  );
  console.log(
    "API:              " +
      (apiOk ? "HTTP " + apiStatus : apiStatus ? "HTTP " + apiStatus + " (FAIL)" : "UNREACHABLE") +
      ", mode=" +
      apiMode,
  );
  console.log("Standalone suite: " + suiteLabel);
  console.log("Remaining action: " + remainingAction);

  const ready = webOk && apiOk && suitePassed;
  if (!requireLive) {
    process.exitCode = ready ? 0 : 1;
    return;
  }
  if (ready && liveMode) {
    process.exitCode = 0;
    return;
  }
  if (demoMode) {
    process.exitCode = 2;
    return;
  }
  process.exitCode = 1;
}

void main();

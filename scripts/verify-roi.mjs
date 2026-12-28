// Standalone Node verification for the pure ROI calculation helper
// (apps/web/lib/roi.ts). Zero new dependencies: uses only Node built-ins
// (child_process, fs, os, path, url).
//
// Compiles roi.ts with the project's own TypeScript compiler into a temp dir,
// imports the compiled module, and asserts that calculateROI() handles measured
// cache rates, modeled fallback (< 2 runs), zero/boundary inputs without NaN or
// negative savings, and that projectedReturnSavings.low <= mid <= high.
// Exits 0 when all checks pass, non-zero otherwise.
//
// Run: node scripts/verify-roi.mjs

import { execFileSync } from "child_process";
import fs from "fs";
import os from "os";
import path from "path";
import { fileURLToPath, pathToFileURL } from "url";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const REPO_ROOT = path.resolve(__dirname, "..");
const ROI_TS = path.join(REPO_ROOT, "apps", "web", "lib", "roi.ts");
const TSC_JS = path.join(
  REPO_ROOT,
  "apps",
  "web",
  "node_modules",
  "typescript",
  "bin",
  "tsc",
);
const OUT_DIR = path.join(os.tmpdir(), "fitproof-verify-roi");

let failures = 0;

function assert(condition, message) {
  if (!condition) {
    console.error("FAIL: " + message);
    failures += 1;
  } else {
    console.log("ok: " + message);
  }
}

async function main() {
  // 1. Compile roi.ts (TypeScript) to ESM in a temp dir using the project's tsc.
  fs.rmSync(OUT_DIR, { recursive: true, force: true });
  fs.mkdirSync(OUT_DIR, { recursive: true });

  try {
    execFileSync(
      "node",
      [
        TSC_JS,
        ROI_TS,
        "--module",
        "es2020",
        "--target",
        "es2020",
        "--outDir",
        OUT_DIR,
        "--esModuleInterop",
        "--skipLibCheck",
      ],
      { stdio: "pipe" },
    );
  } catch (error) {
    console.error("FAIL: tsc compilation of apps/web/lib/roi.ts failed.");
    if (error && error.stderr) {
      console.error(String(error.stderr));
    }
    process.exit(1);
  }

  // 2. Import the compiled module.
  const moduleUrl = pathToFileURL(path.join(OUT_DIR, "roi.js")).href;
  const { calculateROI } = await import(moduleUrl);

  // 3. Real measured cache rate (2+ runs): 10 cache hits out of 20 runs = 0.5.
  const measured = calculateROI({
    monthlyTryOns: 1000,
    aov: 120,
    returnRatePct: 30,
    costPerRun: 0.5,
    cacheHitRate: 0.5,
  });
  assert(
    measured.cacheHitRateMode === "measured",
    "calculateROI reports cacheHitRateMode: measured for 2+ runs",
  );
  assert(
    Math.abs(measured.cacheHitRate - 0.5) < 1e-9,
    "calculateROI uses the measured cache rate 0.5",
  );
  assert(
    measured.creditsSavedMonthly === 500,
    "creditsSavedMonthly = 1000 * 0.5 = 500",
  );
  assert(
    measured.cacheSavingsMonthly === 250,
    "cacheSavingsMonthly = 500 * 0.5 = 250",
  );

  // 4. Fallback when fewer than 2 runs (cacheHitRate undefined): modeled 0.35.
  const modeled = calculateROI({
    monthlyTryOns: 1000,
    aov: 120,
    returnRatePct: 30,
    costPerRun: 0.5,
  });
  assert(
    modeled.cacheHitRateMode === "modeled",
    "calculateROI reports cacheHitRateMode: modeled when < 2 runs",
  );
  assert(
    Math.abs(modeled.cacheHitRate - 0.35) < 1e-9,
    "calculateROI falls back to the modeled cache rate 0.35",
  );
  assert(
    modeled.creditsSavedMonthly === 350,
    "creditsSavedMonthly = 1000 * 0.35 = 350 (modeled)",
  );
  assert(
    modeled.cacheSavingsMonthly === 175,
    "cacheSavingsMonthly = 350 * 0.5 = 175 (modeled)",
  );

  // 5. Zero/boundary inputs must not produce NaN or negative savings.
  const zero = calculateROI({
    monthlyTryOns: 0,
    aov: 0,
    returnRatePct: 0,
    costPerRun: 0,
    cacheHitRate: undefined,
  });
  assert(
    Number.isFinite(zero.creditsSavedMonthly) &&
    !Number.isNaN(zero.creditsSavedMonthly),
    "creditsSavedMonthly is finite (not NaN) for zero inputs",
  );
  assert(
    Number.isFinite(zero.cacheSavingsMonthly) &&
    !Number.isNaN(zero.cacheSavingsMonthly),
    "cacheSavingsMonthly is finite (not NaN) for zero inputs",
  );
  assert(
    zero.creditsSavedMonthly >= 0,
    "creditsSavedMonthly is not negative for zero inputs",
  );
  assert(
    zero.cacheSavingsMonthly >= 0,
    "cacheSavingsMonthly is not negative for zero inputs",
  );
  assert(
    zero.projectedReturnSavings.low >= 0,
    "projectedReturnSavings.low is not negative for zero inputs",
  );
  assert(
    zero.projectedReturnSavings.mid >= 0,
    "projectedReturnSavings.mid is not negative for zero inputs",
  );
  assert(
    zero.projectedReturnSavings.high >= 0,
    "projectedReturnSavings.high is not negative for zero inputs",
  );
  assert(
    zero.netMonthlyImpact >= 0,
    "netMonthlyImpact is not negative for zero inputs",
  );

  // 6. projectedReturnSavings.low <= mid <= high for a realistic input.
  const savingsOrder = calculateROI({
    monthlyTryOns: 2000,
    aov: 85,
    returnRatePct: 25,
    costPerRun: 0.4,
    cacheHitRate: 0.6,
  });
  assert(
    savingsOrder.projectedReturnSavings.low <=
      savingsOrder.projectedReturnSavings.mid,
    "projectedReturnSavings.low <= mid",
  );
  assert(
    savingsOrder.projectedReturnSavings.mid <=
      savingsOrder.projectedReturnSavings.high,
    "projectedReturnSavings.mid <= high",
  );
  assert(
    savingsOrder.projectedReturnSavings.low >= 0 &&
    savingsOrder.projectedReturnSavings.high >=
      savingsOrder.projectedReturnSavings.low,
    "projectedReturnSavings bounds are non-negative and ordered",
  );

  if (failures > 0) {
    console.error("\n" + failures + " verification check(s) failed.");
    process.exit(1);
  }
  console.log("\nAll ROI verification checks passed.");
  process.exit(0);
}

void main();

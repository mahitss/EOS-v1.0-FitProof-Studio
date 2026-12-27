// Standalone Node verification for the pure client-side QR encoder (apps/web/lib/qr.ts).
// Zero new dependencies: uses only Node built-ins (child_process, fs, os, path, url).
//
// Compiles qr.ts with the project's own TypeScript compiler into a temp dir, imports the
// compiled module, and asserts that qrSvgPath produces a valid inline SVG <path> for a
// realistic #snapshot= link. Exits 0 when all checks pass, non-zero otherwise.
//
// Run: node scripts/verify-qr.mjs

import { execFileSync } from "child_process";
import fs from "fs";
import os from "os";
import path from "path";
import { fileURLToPath, pathToFileURL } from "url";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const REPO_ROOT = path.resolve(__dirname, "..");
const QR_TS = path.join(REPO_ROOT, "apps", "web", "lib", "qr.ts");
const TSC_JS = path.join(
  REPO_ROOT,
  "apps",
  "web",
  "node_modules",
  "typescript",
  "bin",
  "tsc",
);
const OUT_DIR = path.join(os.tmpdir(), "fitproof-verify-qr");

let failures = 0;

function assert(condition, message) {
  if (!condition) {
    console.error("FAIL: " + message);
    failures += 1;
  } else {
    console.log("ok: " + message);
  }
}

// Base64URL encode without dependencies (matches lib/snapshot.ts).
function base64UrlEncode(input) {
  const buf = Buffer.from(input, "utf8");
  return buf
    .toString("base64")
    .replace(/\+/g, "-")
    .replace(/\//g, "_")
    .replace(/=+$/, "");
}

async function main() {
  // 1. Compile qr.ts (TypeScript) to ESM in a temp dir using the project's tsc.
  fs.rmSync(OUT_DIR, { recursive: true, force: true });
  fs.mkdirSync(OUT_DIR, { recursive: true });

  try {
    execFileSync(
      "node",
      [
        TSC_JS,
        QR_TS,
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
    console.error(
      "FAIL: tsc compilation of apps/web/lib/qr.ts failed.",
    );
    if (error && error.stderr) {
      console.error(String(error.stderr));
    }
    process.exit(1);
  }

  // 2. Import the compiled module.
  const moduleUrl = pathToFileURL(path.join(OUT_DIR, "qr.js")).href;
  const { qrSvgPath } = await import(moduleUrl);

  // 3. Build a realistic #snapshot= link (base64url hash of a SnapshotSummary).
  const encoded = base64UrlEncode(
    JSON.stringify({
      version: "1",
      mode: "demo",
      runs: 2,
      coldRuns: 1,
      cacheHits: 1,
      winnerTitle: "Camel Oversized Coat",
      fitNotes: { "Camel Oversized Coat": "True to size" },
    }),
  );
  const url =
    "http://127.0.0.1:3001/#snapshot=" + encoded;

  // 4. Assert valid inline SVG <path> output.
  const out = qrSvgPath(url);
  assert(
    out !== null,
    "qrSvgPath returns non-null for a real #snapshot= link",
  );
  if (out !== null) {
    assert(
      typeof out.size === "number" &&
        Number.isInteger(out.size) &&
        out.size > 0,
      "QR module size is a positive integer",
    );
    assert(
      typeof out.path === "string" && out.path.length > 0,
      "QR SVG <path> d attribute is non-empty",
    );
    assert(
      out.path.startsWith("M"),
      "QR path begins with an SVG moveto command",
    );
    assert(
      out.path.includes("h1v1h-1z"),
      "QR path draws unit dark modules",
    );
    assert(
      out.size >= 21 && out.size <= 177,
      "QR size " + out.size + " is within valid version range (21-177 modules)",
    );
  }

  // 5. An oversized payload must gracefully return null (version 20 capacity cap).
  const tooLong = "x".repeat(4000);
  const longUrl =
    "http://127.0.0.1:3001/#snapshot=" + base64UrlEncode(tooLong);
  const longOut = qrSvgPath(longUrl);
  assert(
    longOut === null,
    "qrSvgPath returns null when the payload exceeds version 20 capacity",
  );

  if (failures > 0) {
    console.error("\n" + failures + " verification check(s) failed.");
    process.exit(1);
  }
  console.log("\nAll QR verification checks passed.");
  process.exit(0);
}

void main();

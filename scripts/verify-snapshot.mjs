// Standalone Node verification for the read-only session snapshot module
// (apps/web/lib/snapshot.ts). Zero new dependencies: uses only Node built-ins
// (child_process, fs, os, path, url).
//
// Compiles snapshot.ts with the project's own TypeScript compiler into a temp
// dir, imports the compiled module, and asserts round-trip encode/decode
// preserves winnerTitle + fitNotes, backward-compatible decoding of older
// payloads without them, and that malformed/truncated/oversized #snapshot=
// strings return null without throwing. Exits 0 when all checks pass,
// non-zero otherwise.
//
// Run: node scripts/verify-snapshot.mjs

import { execFileSync } from "child_process";
import fs from "fs";
import os from "os";
import path from "path";
import { fileURLToPath, pathToFileURL } from "url";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const REPO_ROOT = path.resolve(__dirname, "..");
const SNAPSHOT_TS = path.join(REPO_ROOT, "apps", "web", "lib", "snapshot.ts");
const TSC_JS = path.join(
  REPO_ROOT,
  "apps",
  "web",
  "node_modules",
  "typescript",
  "bin",
  "tsc",
);
const OUT_DIR = path.join(os.tmpdir(), "fitproof-verify-snapshot");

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
  // 1. Compile snapshot.ts (TypeScript) to ESM in a temp dir using the
  // project's own tsc.
  fs.rmSync(OUT_DIR, { recursive: true, force: true });
  fs.mkdirSync(OUT_DIR, { recursive: true });

  try {
    execFileSync(
      "node",
      [
        TSC_JS,
        SNAPSHOT_TS,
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
      "FAIL: tsc compilation of apps/web/lib/snapshot.ts failed.",
    );
    if (error && error.stderr) {
      console.error(String(error.stderr));
    }
    process.exit(1);
  }

  // 2. Import the compiled module.
  const moduleUrl = pathToFileURL(path.join(OUT_DIR, "snapshot.js")).href;
  const {
    buildSnapshotHash,
    parseSnapshotHash,
    encodeSnapshot,
  } = await import(moduleUrl);

  // 3. Round-trip encode/decode preserves winnerTitle and fitNotes.
  const summary = {
    version: "1",
    mode: "demo",
    runs: 2,
    coldRuns: 1,
    cacheHits: 1,
    p50TotalMs: 900,
    p95TotalMs: 1200,
    speedupLabel: "n/a",
    creditsSaved: 1,
    preflightSavedBytes: 5120,
    preflightSavedPct: 12,
    generatedAt: Date.now(),
    winnerTitle: "Camel Oversized Coat",
    fitNotes: { "Camel Oversized Coat": "True to size" },
  };
  const hash = buildSnapshotHash(summary);
  assert(hash !== null, "buildSnapshotHash returns non-null for valid summary");
  if (hash !== null) {
    const parsed = parseSnapshotHash(hash);
    assert(parsed.ok === true, "parseSnapshotHash returns ok for round-trip");
    if (parsed.ok) {
      assert(
        parsed.summary.winnerTitle === "Camel Oversized Coat",
        "round-trip preserves winnerTitle",
      );
      assert(
        parsed.summary.fitNotes !== undefined &&
          parsed.summary.fitNotes["Camel Oversized Coat"] === "True to size",
        "round-trip preserves fitNotes",
      );
    }
  }

  // 4. Backward-compatible: older payload without winnerTitle/fitNotes decodes
  // cleanly (optional fields simply absent).
  const legacySummary = {
    version: "1",
    mode: "demo",
    runs: 1,
    coldRuns: 1,
    cacheHits: 0,
    p50TotalMs: 450,
    p95TotalMs: 450,
    speedupLabel: "—",
    creditsSaved: 0,
    preflightSavedBytes: 0,
    preflightSavedPct: 0,
    generatedAt: Date.now(),
  };
  const legacyHash = buildSnapshotHash(legacySummary);
  assert(
    legacyHash !== null,
    "buildSnapshotHash returns non-null for legacy summary",
  );
  if (legacyHash !== null) {
    const legacyParsed = parseSnapshotHash(legacyHash);
    assert(
      legacyParsed.ok === true,
      "parseSnapshotHash returns ok for legacy payload",
    );
    if (legacyParsed.ok) {
      assert(
        legacyParsed.summary.winnerTitle === undefined,
        "legacy payload has no winnerTitle",
      );
      assert(
        legacyParsed.summary.fitNotes === undefined,
        "legacy payload has no fitNotes",
      );
    }
  }

  // 5. Malformed / truncated / oversized #snapshot= strings return null
  // without throwing.
  const badHashes = [
    null,
    "",
    "#snapshot=",
    "#snapshot=notbase64!!!",
    "#snapshot=" + "x".repeat(5000), // oversized encoded payload
    "#nosnapshot=abc",
    "#snapshot=" + Buffer.from("{broken json").toString("base64url"),
  ];
  for (const bad of badHashes) {
    let threw = false;
    let result = null;
    try {
      result = parseSnapshotHash(bad);
    } catch {
      threw = true;
    }
    assert(
      !threw,
      "parseSnapshotHash does not throw for " +
        (bad === null ? "null" : bad.slice(0, 24) + "..."),
    );
    assert(
      result === null || result.ok === false,
      "parseSnapshotHash returns ok=false for malformed input " +
        (bad === null ? "null" : bad.slice(0, 24) + "..."),
    );
  }

  // 6. encodeSnapshot returns null when the payload exceeds the size cap.
  const oversized = {
    version: "1",
    mode: "demo",
    runs: 0,
    coldRuns: 0,
    cacheHits: 0,
    p50TotalMs: null,
    p95TotalMs: null,
    speedupLabel: "x".repeat(5000), // pushes payload over the cap
    creditsSaved: 0,
    preflightSavedBytes: 0,
    preflightSavedPct: null,
    generatedAt: null,
  };
  const oversizedEncoded = encodeSnapshot(oversized);
  assert(
    oversizedEncoded === null,
    "encodeSnapshot returns null for oversized payload",
  );

  if (failures > 0) {
    console.error("\n" + failures + " verification check(s) failed.");
    process.exit(1);
  }
  console.log("\nAll snapshot verification checks passed.");
  process.exit(0);
}

void main();

// Live-readiness health probe for FitProof Studio. Zero dependencies: uses
// only Node's built-in fetch. Probes the canonical Vercel web URL and the
// Render API /healthz endpoint, then prints a crisp 2-line readiness summary.
//
// Default behavior: exits 0 when both endpoints respond HTTP 200 (the web body
// must be non-empty HTML and the API must answer /healthz with its JSON
// status/mode). The API's reported mode is surfaced honestly: "demo" until
// CLOTHSY_API_KEY is set on Render, then "live" once the key is active.
//
// --require-live: exits 0 only when /healthz also reports mode=live. When
// /healthz reports mode=demo, prints a crisp 3-bullet Render checklist and
// exits 2. Any other failure exits 1.
//
// Run: node scripts/check-live.mjs [--require-live]
// Optional overrides: WEB_URL=... API_HEALTH_URL=... node scripts/check-live.mjs

const WEB_URL = process.env.WEB_URL || "https://fitproof-studio.vercel.app/";
const API_HEALTH_URL =
  process.env.API_HEALTH_URL ||
  "https://fitproof-api-dezq.onrender.com/healthz";

const TIMEOUT_MS = 60000;

async function probe(url) {
  try {
    const response = await fetch(url, {
      method: "GET",
      redirect: "follow",
      headers: { accept: "*/*" },
      signal: AbortSignal.timeout(TIMEOUT_MS),
    });
    const contentType = response.headers.get("content-type") || "";
    const body = await response.text();
    return {
      status: response.status,
      contentType,
      body,
      error: null,
    };
  } catch (error) {
    return {
      status: null,
      contentType: "",
      body: "",
      error: error instanceof Error ? error.message : String(error),
    };
  }
}

function evaluateWeb(result) {
  const prefix = "Web  " + WEB_URL + " -> ";
  if (result.error) {
    return { ok: false, line: prefix + "FAIL (request failed: " + result.error + ")" };
  }
  if (result.status !== 200) {
    return { ok: false, line: prefix + "FAIL (HTTP " + result.status + ")" };
  }
  const bytes = Buffer.byteLength(result.body, "utf8");
  const isHtml = result.contentType.toLowerCase().includes("text/html");
  if (!isHtml || bytes === 0) {
    return {
      ok: false,
      line:
        prefix +
        "FAIL (HTTP 200 but empty or non-HTML body; " +
        bytes +
        " bytes, content-type: " +
        (result.contentType || "unknown") +
        ")",
    };
  }
  return {
    ok: true,
    line: prefix + "OK 200 (" + bytes.toLocaleString("en-US") + " bytes HTML)",
  };
}

function evaluateApi(result) {
  const prefix = "API  " + API_HEALTH_URL + " -> ";
  if (result.error) {
    return {
      ok: false,
      mode: null,
      line: prefix + "FAIL (request failed: " + result.error + ")",
    };
  }
  if (result.status !== 200) {
    return {
      ok: false,
      mode: null,
      line: prefix + "FAIL (HTTP " + result.status + ")",
    };
  }
  let parsed;
  try {
    parsed = JSON.parse(result.body);
  } catch {
    return {
      ok: false,
      mode: null,
      line: prefix + "FAIL (HTTP 200 but /healthz body was not valid JSON)",
    };
  }
  const status =
    parsed && typeof parsed.status === "string" ? parsed.status : "unknown";
  const mode =
    parsed && typeof parsed.mode === "string" ? parsed.mode : "unknown";
  const modeNote =
    mode === "live"
      ? "live (CLOTHSY_API_KEY active)"
      : mode === "demo"
        ? "demo (CLOTHSY_API_KEY not set on Render)"
        : "unknown mode";
  return {
    ok: true,
    mode,
    line: prefix + "OK 200 (status=" + status + ", mode=" + mode + " — " + modeNote + ")",
  };
}

function printRenderChecklist() {
  console.log("");
  console.log(
    "Live mode required, but /healthz reports mode=demo. Fix on Render:",
  );
  console.log(
    "- Open Render -> fitproof-api (srv-dcnuuj4ipgvc73dplsug) -> Environment.",
  );
  console.log(
    "- Set CLOTHSY_API_KEY (non-empty, no leading/trailing spaces) and Save.",
  );
  console.log(
    "- Wait for the deploy to reach Live, then re-run: node scripts/check-live.mjs --require-live",
  );
}

async function main() {
  const args = process.argv.slice(2);
  const unknown = args.filter((arg) => arg !== "--require-live");
  if (unknown.length > 0) {
    console.error("Unknown argument(s): " + unknown.join(", "));
    console.error("Usage: node scripts/check-live.mjs [--require-live]");
    process.exitCode = 64;
    return;
  }
  const requireLive = args.includes("--require-live");

  const [webResult, apiResult] = await Promise.all([
    probe(WEB_URL),
    probe(API_HEALTH_URL),
  ]);

  const web = evaluateWeb(webResult);
  const api = evaluateApi(apiResult);

  console.log(web.line);
  console.log(api.line);

  // Prefer process.exitCode over process.exit() so in-flight fetch/undici
  // handles close cleanly on every platform (including Windows).
  if (!web.ok || !api.ok) {
    process.exitCode = 1;
    return;
  }
  if (!requireLive) {
    process.exitCode = 0;
    return;
  }
  if (api.mode === "live") {
    process.exitCode = 0;
    return;
  }
  if (api.mode === "demo") {
    printRenderChecklist();
    process.exitCode = 2;
    return;
  }
  process.exitCode = 1;
}

void main();

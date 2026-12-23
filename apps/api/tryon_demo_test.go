package main

import (
	"bytes"
	"encoding/json"
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"
	"time"
)

func decodeStats(t *testing.T, body []byte) statsResponse {
	t.Helper()
	var stats statsResponse
	if err := json.Unmarshal(body, &stats); err != nil {
		t.Fatalf("stats response is not valid JSON: %v (%q)", err, body)
	}
	return stats
}

func getStats(t *testing.T, router http.Handler) (statsResponse, []byte) {
	t.Helper()
	rec := httptest.NewRecorder()
	router.ServeHTTP(rec, httptest.NewRequest(http.MethodGet, "/api/stats", nil))
	if rec.Code != http.StatusOK {
		t.Fatalf("GET /api/stats status = %d, want 200 (body: %s)", rec.Code, rec.Body.String())
	}
	if ct := rec.Header().Get("Content-Type"); ct != "application/json; charset=utf-8" {
		t.Errorf("GET /api/stats Content-Type = %q, want application/json; charset=utf-8", ct)
	}
	if got := rec.Header().Get("Cache-Control"); got != "no-store" {
		t.Errorf("GET /api/stats Cache-Control = %q, want no-store", got)
	}
	return decodeStats(t, rec.Body.Bytes()), rec.Body.Bytes()
}

// assertProgressOnly verifies that a non-terminal frame carries exactly
// stage, elapsed_ms, and message, and no terminal-only fields.
func assertProgressOnly(t *testing.T, frame sseFrame) {
	t.Helper()
	assertProgressFields(t, frame)
	if frame.keyCount() != 3 {
		t.Errorf("progress frame has keys %v, want only stage, elapsed_ms, message", frame.raw)
	}
	for _, key := range []string{"result_url", "is_demo", "cache_hit", "credits_used", "credits_remaining", "timings_ms", "code", "mode"} {
		if frame.hasKey(key) {
			t.Errorf("progress frame stage %q must not carry %q", frame.Stage, key)
		}
	}
}

func TestDemoStreamEmitsAllStagesAndCompletePayload(t *testing.T) {
	cfg := testConfig()
	svc, guard, store, _ := newTestService(cfg, tryonServiceOptions{demoDelays: fastDemoDelays()})
	router := newRouterWithService(cfg, svc)

	parts := append(validParts(), multipartPart{name: "client_preflight_ms", value: "250"})
	rec := httptest.NewRecorder()
	router.ServeHTTP(rec, newStreamRequest(t, parts))

	if rec.Code != http.StatusOK {
		t.Fatalf("status = %d, want 200 (body: %s)", rec.Code, rec.Body.String())
	}
	assertSSEHeaders(t, rec.Header())

	body := rec.Body.Bytes()
	if bytes.Contains(body, []byte(testClothsKey)) {
		t.Errorf("SSE stream leaked an API key: %s", body)
	}

	frames := parseSSE(t, body)
	assertStages(t, frames, "validated", "cache_check", "uploading", "queued", "polling", "complete")

	var previousElapsed int64 = -1
	for i, frame := range frames[:len(frames)-1] {
		assertProgressOnly(t, frame)
		if *frame.ElapsedMs < previousElapsed {
			t.Errorf("frame %d elapsed_ms went backwards: %d after %d", i, *frame.ElapsedMs, previousElapsed)
		}
		previousElapsed = *frame.ElapsedMs
	}

	complete := frames[len(frames)-1]
	assertComplete(t, complete, true, false, 1)
	if complete.keyCount() != 9 {
		t.Errorf("complete event has %d keys (%v), want exactly 9 required fields", complete.keyCount(), complete.raw)
	}
	if complete.Message == nil || !strings.Contains(*complete.Message, "Demo mode") {
		t.Errorf("complete message = %v, want it to state demo mode clearly", complete.Message)
	}
	if complete.ResultURL == nil || *complete.ResultURL != "" {
		t.Errorf("demo result_url = %v, want an explicit empty string (no fake live result URL)", complete.ResultURL)
	}
	if complete.CreditsRemaining == nil || *complete.CreditsRemaining != 99 {
		t.Errorf("credits_remaining = %v, want 99", complete.CreditsRemaining)
	}
	if complete.TimingsMs.ClientPreflight == nil || *complete.TimingsMs.ClientPreflight != 250 {
		t.Errorf("timings_ms.client_preflight = %v, want 250", complete.TimingsMs.ClientPreflight)
	}
	if complete.TimingsMs.Upload <= 0 {
		t.Errorf("timings_ms.upload = %d, want > 0 with a 12ms simulated upload", complete.TimingsMs.Upload)
	}
	if complete.TimingsMs.Generation <= 0 {
		t.Errorf("timings_ms.generation = %d, want > 0 with simulated queued+poll delays", complete.TimingsMs.Generation)
	}
	if complete.hasKey("code") || complete.hasKey("mode") {
		t.Errorf("complete event must not carry error fields: %v", complete.raw)
	}

	if used, remaining, _ := guard.Snapshot(); used != 1 || remaining != 99 {
		t.Errorf("credits used/remaining = %d/%d, want 1/99", used, remaining)
	}
	snap := store.Snapshot()
	if snap.TotalRequests != 1 || snap.CacheHits != 0 || snap.DemoRuns != 1 || snap.LiveRuns != 0 {
		t.Errorf("stats = %+v, want total=1 cache=0 demo=1 live=0", snap)
	}
	if snap.AvgTotalMs <= 0 || snap.AvgUploadMs <= 0 || snap.AvgGenerationMs <= 0 {
		t.Errorf("averages = total %v upload %v generation %v, want all > 0", snap.AvgTotalMs, snap.AvgUploadMs, snap.AvgGenerationMs)
	}
	if snap.AvgClientPreflightMs != 250 {
		t.Errorf("AvgClientPreflightMs = %v, want 250", snap.AvgClientPreflightMs)
	}
}

func TestDemoCacheHitUsesZeroCreditsAndIsCaseInsensitive(t *testing.T) {
	cfg := testConfig()
	svc, guard, store, _ := newTestService(cfg, tryonServiceOptions{demoDelays: fastDemoDelays()})
	router := newRouterWithService(cfg, svc)

	// First request populates the cache and consumes one credit.
	rec := httptest.NewRecorder()
	router.ServeHTTP(rec, newStreamRequest(t, validParts()))
	if rec.Code != http.StatusOK {
		t.Fatalf("first request status = %d, want 200 (body: %s)", rec.Code, rec.Body.String())
	}
	first := parseSSE(t, rec.Body.Bytes())
	assertStages(t, first, "validated", "cache_check", "uploading", "queued", "polling", "complete")
	assertComplete(t, first[len(first)-1], true, false, 1)

	// Second request: identical image bytes, title differs only by case and
	// surrounding whitespace -> same SHA-256 cache key, 0 credits.
	secondParts := replacePart(validParts(), "garment_title", multipartPart{name: "garment_title", value: "  linen summer dress  "})
	rec = httptest.NewRecorder()
	router.ServeHTTP(rec, newStreamRequest(t, secondParts))
	if rec.Code != http.StatusOK {
		t.Fatalf("second request status = %d, want 200 (body: %s)", rec.Code, rec.Body.String())
	}
	assertSSEHeaders(t, rec.Header())
	second := parseSSE(t, rec.Body.Bytes())
	assertStages(t, second, "validated", "cache_check", "complete")
	hit := second[len(second)-1]
	assertComplete(t, hit, true, true, 0)
	if hit.CreditsRemaining == nil || *hit.CreditsRemaining != 99 {
		t.Errorf("cache hit credits_remaining = %v, want 99 (unchanged)", hit.CreditsRemaining)
	}
	if hit.Message == nil || !strings.Contains(*hit.Message, "cache") {
		t.Errorf("cache hit message = %v, want it to mention the cache", hit.Message)
	}
	if hit.TimingsMs.Upload != 0 || hit.TimingsMs.Generation != 0 {
		t.Errorf("cache hit timings upload/generation = %d/%d, want 0/0", hit.TimingsMs.Upload, hit.TimingsMs.Generation)
	}

	if used, remaining, _ := guard.Snapshot(); used != 1 || remaining != 99 {
		t.Errorf("credits after cache hit = %d/%d, want 1/99", used, remaining)
	}

	// Third request: different garment bytes -> cache miss, second credit.
	thirdParts := replacePart(validParts(), "garment_image", multipartPart{
		name: "garment_image", fileName: "garment.jpg", contentType: "image/jpeg", data: otherJPEG,
	})
	rec = httptest.NewRecorder()
	router.ServeHTTP(rec, newStreamRequest(t, thirdParts))
	if rec.Code != http.StatusOK {
		t.Fatalf("third request status = %d, want 200 (body: %s)", rec.Code, rec.Body.String())
	}
	third := parseSSE(t, rec.Body.Bytes())
	assertStages(t, third, "validated", "cache_check", "uploading", "queued", "polling", "complete")
	assertComplete(t, third[len(third)-1], true, false, 1)
	if got := *third[len(third)-1].CreditsRemaining; got != 98 {
		t.Errorf("third request credits_remaining = %d, want 98", got)
	}

	if used, remaining, _ := guard.Snapshot(); used != 2 || remaining != 98 {
		t.Errorf("credits after third request = %d/%d, want 2/98", used, remaining)
	}
	snap := store.Snapshot()
	if snap.TotalRequests != 3 || snap.CacheHits != 1 || snap.DemoRuns != 2 || snap.LiveRuns != 0 {
		t.Errorf("stats = %+v, want total=3 cache=1 demo=2 live=0", snap)
	}
}

func TestStatsEndpointReflectsPipelineActivity(t *testing.T) {
	cfg := testConfig()
	svc, _, store, _ := newTestService(cfg, tryonServiceOptions{demoDelays: fastDemoDelays()})
	router := newRouterWithService(cfg, svc)

	// Fresh state: every required key is present with zeroed values.
	rec := httptest.NewRecorder()
	router.ServeHTTP(rec, httptest.NewRequest(http.MethodGet, "/api/stats", nil))
	if rec.Code != http.StatusOK {
		t.Fatalf("GET /api/stats status = %d, want 200", rec.Code)
	}
	var raw map[string]any
	if err := json.Unmarshal(rec.Body.Bytes(), &raw); err != nil {
		t.Fatalf("stats response is not JSON: %v (%q)", err, rec.Body.Bytes())
	}
	for _, key := range []string{
		"total_requests", "cache_hits", "live_runs", "demo_runs",
		"credits_used", "credits_remaining", "avg_total_ms", "avg_upload_ms",
		"avg_generation_ms", "mode",
	} {
		if _, ok := raw[key]; !ok {
			t.Errorf("stats response is missing required key %q", key)
		}
	}
	fresh := decodeStats(t, rec.Body.Bytes())
	if fresh.TotalRequests != 0 || fresh.CacheHits != 0 || fresh.LiveRuns != 0 || fresh.DemoRuns != 0 {
		t.Errorf("fresh stats counts = %+v, want all zero", fresh)
	}
	if fresh.CreditsUsed != 0 || fresh.CreditsRemaining != 100 {
		t.Errorf("fresh credits used/remaining = %d/%d, want 0/100", fresh.CreditsUsed, fresh.CreditsRemaining)
	}
	if fresh.AvgTotalMs != 0 || fresh.AvgUploadMs != 0 || fresh.AvgGenerationMs != 0 {
		t.Errorf("fresh averages = %v/%v/%v, want 0", fresh.AvgTotalMs, fresh.AvgUploadMs, fresh.AvgGenerationMs)
	}
	if fresh.Mode != "demo" {
		t.Errorf("fresh mode = %q, want demo", fresh.Mode)
	}

	// One miss + one cache hit.
	for _, parts := range [][]multipartPart{validParts(), validParts()} {
		r := httptest.NewRecorder()
		router.ServeHTTP(r, newStreamRequest(t, parts))
		if r.Code != http.StatusOK {
			t.Fatalf("stream status = %d, want 200", r.Code)
		}
	}

	got, body := getStats(t, router)
	if bytes.Contains(body, []byte(testClothsKey)) {
		t.Error("stats response must never contain CLOTHSY_API_KEY")
	}
	if got.TotalRequests != 2 || got.CacheHits != 1 || got.DemoRuns != 1 || got.LiveRuns != 0 {
		t.Errorf("stats counts = %+v, want total=2 cache=1 demo=1 live=0", got)
	}
	if got.CreditsUsed != 1 || got.CreditsRemaining != 99 {
		t.Errorf("stats credits used/remaining = %d/%d, want 1/99", got.CreditsUsed, got.CreditsRemaining)
	}
	if got.AvgTotalMs <= 0 || got.AvgUploadMs <= 0 || got.AvgGenerationMs <= 0 {
		t.Errorf("stats averages = total %v upload %v generation %v, want all > 0", got.AvgTotalMs, got.AvgUploadMs, got.AvgGenerationMs)
	}
	if got.Mode != "demo" {
		t.Errorf("stats mode = %q, want demo", got.Mode)
	}

	// The endpoint mirrors the store snapshot.
	snap := store.Snapshot()
	if snap.TotalRequests != got.TotalRequests || snap.CacheHits != got.CacheHits ||
		snap.DemoRuns != got.DemoRuns || snap.LiveRuns != got.LiveRuns ||
		snap.AvgTotalMs != got.AvgTotalMs || snap.AvgUploadMs != got.AvgUploadMs ||
		snap.AvgGenerationMs != got.AvgGenerationMs {
		t.Errorf("GET /api/stats = %+v, store snapshot = %+v; want identical aggregates", got, snap)
	}
}

func TestCreditBudgetExhaustedRejectsNewWorkButCacheStillServes(t *testing.T) {
	cfg := testConfig()
	cfg.CreditBudgetCap = 1
	svc, guard, store, _ := newTestService(cfg, tryonServiceOptions{demoDelays: zeroDemoDelays()})
	router := newRouterWithService(cfg, svc)

	// Occupy the only credit, simulating a try-on that is still in flight.
	if !guard.Reserve() {
		t.Fatal("could not reserve the single available credit")
	}

	rec := httptest.NewRecorder()
	router.ServeHTTP(rec, newStreamRequest(t, validParts()))
	if rec.Code != http.StatusOK {
		t.Fatalf("status = %d, want 200 SSE stream even on budget exhaustion (body: %s)", rec.Code, rec.Body.String())
	}
	assertSSEHeaders(t, rec.Header())
	frames := parseSSE(t, rec.Body.Bytes())
	assertStages(t, frames, "validated", "cache_check", "error")
	assertProgressOnly(t, frames[0])
	assertProgressOnly(t, frames[1])

	failed := frames[len(frames)-1]
	if failed.Stage != "error" {
		t.Fatalf("terminal stage = %q, want error", failed.Stage)
	}
	assertProgressFields(t, failed)
	if failed.Code != codeCreditBudgetExhausted {
		t.Errorf("error code = %q, want %q", failed.Code, codeCreditBudgetExhausted)
	}
	if failed.Mode != "demo" {
		t.Errorf("error mode = %q, want the demo hint", failed.Mode)
	}
	if !failed.hasKey("mode") {
		t.Error("CREDIT_BUDGET_EXHAUSTED error must carry a top-level mode key")
	}
	if failed.Message == nil || !strings.Contains(*failed.Message, "mode: demo") || !strings.Contains(*failed.Message, "CREDIT_BUDGET_CAP") {
		t.Errorf("error message = %v, want it to hint at mode: demo and CREDIT_BUDGET_CAP", failed.Message)
	}
	if failed.CreditsUsed == nil || *failed.CreditsUsed != 0 {
		t.Errorf("error credits_used = %v, want 0", failed.CreditsUsed)
	}
	if failed.CreditsRemaining == nil || *failed.CreditsRemaining != 0 {
		t.Errorf("error credits_remaining = %v, want 0", failed.CreditsRemaining)
	}
	if failed.hasKey("result_url") || failed.hasKey("timings_ms") || failed.hasKey("is_demo") || failed.hasKey("cache_hit") {
		t.Errorf("error event must not carry success fields: %v", failed.raw)
	}
	if failed.Message == nil || *failed.Message == "" {
		t.Error("error event is missing message")
	}

	// A rejected reservation must not consume or corrupt the budget.
	if used, remaining, _ := guard.Snapshot(); used != 1 || remaining != 0 {
		t.Errorf("credits after exhausted rejection = %d/%d, want 1/0", used, remaining)
	}
	if snap := store.Snapshot(); snap.TotalRequests != 1 || snap.DemoRuns != 0 || snap.LiveRuns != 0 || snap.CacheHits != 0 {
		t.Errorf("stats after exhausted rejection = %+v, want total=1 with no runs", snap)
	}

	// Free the credit; the same request now executes and fills the cache.
	guard.Refund()
	rec = httptest.NewRecorder()
	router.ServeHTTP(rec, newStreamRequest(t, validParts()))
	if rec.Code != http.StatusOK {
		t.Fatalf("status after refund = %d, want 200", rec.Code)
	}
	okFrames := parseSSE(t, rec.Body.Bytes())
	assertStages(t, okFrames, "validated", "cache_check", "uploading", "queued", "polling", "complete")
	assertComplete(t, okFrames[len(okFrames)-1], true, false, 1)
	if got := *okFrames[len(okFrames)-1].CreditsRemaining; got != 0 {
		t.Errorf("credits_remaining after using the only credit = %d, want 0", got)
	}

	// The single credit is now in use (budget exhausted again), yet an
	// identical request is served from cache with 0 credits.
	rec = httptest.NewRecorder()
	router.ServeHTTP(rec, newStreamRequest(t, validParts()))
	if rec.Code != http.StatusOK {
		t.Fatalf("cached status = %d, want 200", rec.Code)
	}
	cachedFrames := parseSSE(t, rec.Body.Bytes())
	assertStages(t, cachedFrames, "validated", "cache_check", "complete")
	assertComplete(t, cachedFrames[len(cachedFrames)-1], true, true, 0)
	if got := *cachedFrames[len(cachedFrames)-1].CreditsRemaining; got != 0 {
		t.Errorf("cached credits_remaining = %d, want 0", got)
	}

	if used, remaining, _ := guard.Snapshot(); used != 1 || remaining != 0 {
		t.Errorf("final credits = %d/%d, want 1/0", used, remaining)
	}
	snap := store.Snapshot()
	if snap.TotalRequests != 3 || snap.DemoRuns != 1 || snap.CacheHits != 1 || snap.LiveRuns != 0 {
		t.Errorf("final stats = %+v, want total=3 demo=1 cache=1 live=0", snap)
	}
}

func TestSSEWriterCloseBlocksFurtherEmits(t *testing.T) {
	rec := httptest.NewRecorder()
	writer := newSSEWriter(rec, time.Now(), time.Second)
	assertSSEHeaders(t, rec.Header())

	writer.emitProgress("validated", "ok")
	writer.close()
	// Emits after close must not reach the ResponseWriter; this is what keeps
	// the singleflight goroutine safe once the handler has returned.
	writer.emitProgress("uploading", "too late")
	writer.emit(completeEvent{Stage: "complete", ElapsedMs: 1, Message: "late"})

	frames := parseSSE(t, rec.Body.Bytes())
	if len(frames) != 1 {
		t.Fatalf("frames after close = %d, want 1", len(frames))
	}
	assertStages(t, frames, "validated")
}

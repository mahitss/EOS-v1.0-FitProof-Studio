package main

import (
	"bytes"
	"context"
	"net/http"
	"net/http/httptest"
	"strings"
	"sync"
	"sync/atomic"
	"testing"
	"time"

	"github.com/mahitss/fitproof-studio/apps/api/internal/cache"
	"github.com/mahitss/fitproof-studio/apps/api/internal/clothsy"
)

func TestLiveModeSuccessPipelineAndCache(t *testing.T) {
	mock := newMockCloths(t)
	client := clothsy.New(clothsy.Options{
		BaseURL:      mock.baseURL,
		APIKey:       testClothsKey,
		HTTPClient:   mock.httpClient,
		PollInterval: 5 * time.Millisecond,
		PollTimeout:  2 * time.Second,
	})
	cfg := liveTestConfig(mock.baseURL)
	svc, guard, store, c := newTestService(cfg, tryonServiceOptions{client: client})
	router := newRouterWithService(cfg, svc)

	// Title with surrounding whitespace: trimmed before hashing and before
	// being forwarded to Clothsy.
	parts := replacePart(validParts(), "garment_title", multipartPart{name: "garment_title", value: "   Linen Summer Dress   "})
	rec := httptest.NewRecorder()
	router.ServeHTTP(rec, newStreamRequest(t, parts))
	if rec.Code != http.StatusOK {
		t.Fatalf("status = %d, want 200 (body: %s)", rec.Code, rec.Body.String())
	}
	assertSSEHeaders(t, rec.Header())

	body := rec.Body.Bytes()
	if bytes.Contains(body, []byte(testClothsKey)) {
		t.Errorf("SSE stream leaked CLOTHSY_API_KEY: %s", body)
	}

	frames := parseSSE(t, body)
	assertStages(t, frames, "validated", "cache_check", "uploading", "queued", "polling", "polling", "polling", "complete")
	for _, frame := range frames[:len(frames)-1] {
		assertProgressOnly(t, frame)
	}

	complete := frames[len(frames)-1]
	assertComplete(t, complete, false, false, 1)
	if complete.keyCount() != 9 {
		t.Errorf("complete event has keys %v, want exactly the 9 required fields", complete.raw)
	}
	if complete.ResultURL == nil || *complete.ResultURL != mock.resultURL {
		t.Errorf("result_url = %v, want %q", complete.ResultURL, mock.resultURL)
	}
	if complete.CreditsRemaining == nil || *complete.CreditsRemaining != 99 {
		t.Errorf("credits_remaining = %v, want 99", complete.CreditsRemaining)
	}
	if complete.TimingsMs.ClientPreflight != nil {
		t.Errorf("client_preflight = %d, want omitted when not supplied", *complete.TimingsMs.ClientPreflight)
	}
	if complete.TimingsMs.Generation <= 0 {
		t.Errorf("timings_ms.generation = %d, want > 0 with two 5ms polls", complete.TimingsMs.Generation)
	}

	uploads, creates, polls := mock.counts()
	if uploads != 2 || creates != 1 || polls != 2 {
		t.Errorf("upstream calls uploads/creates/polls = %d/%d/%d, want 2/1/2", uploads, creates, polls)
	}
	keys := mock.keysIssued()
	if len(keys) != 1 || !idempotencyKeyPattern.MatchString(keys[0]) {
		t.Errorf("Idempotency-Key values sent = %v, want one key matching Clothsy's rules", keys)
	}

	if used, remaining, _ := guard.Snapshot(); used != 1 || remaining != 99 {
		t.Errorf("credits used/remaining = %d/%d, want 1/99", used, remaining)
	}
	if mem, ok := c.(*cache.Memory); !ok || mem.Len() != 1 {
		t.Errorf("cache entries = %d, want 1", mem.Len())
	}
	if snap := store.Snapshot(); snap.TotalRequests != 1 || snap.LiveRuns != 1 || snap.DemoRuns != 0 || snap.CacheHits != 0 {
		t.Errorf("stats = %+v, want total=1 live=1 demo=0 cache=0", snap)
	}

	// Identical request differing only in title case: cache hit, zero credits,
	// no additional upstream traffic.
	cachedParts := replacePart(validParts(), "garment_title", multipartPart{name: "garment_title", value: "LINEN SUMMER DRESS"})
	rec = httptest.NewRecorder()
	router.ServeHTTP(rec, newStreamRequest(t, cachedParts))
	if rec.Code != http.StatusOK {
		t.Fatalf("cached status = %d, want 200 (body: %s)", rec.Code, rec.Body.String())
	}
	cachedFrames := parseSSE(t, rec.Body.Bytes())
	assertStages(t, cachedFrames, "validated", "cache_check", "complete")
	cached := cachedFrames[len(cachedFrames)-1]
	assertComplete(t, cached, false, true, 0)
	if cached.ResultURL == nil || *cached.ResultURL != mock.resultURL {
		t.Errorf("cached result_url = %v, want %q", cached.ResultURL, mock.resultURL)
	}
	if cached.CreditsRemaining == nil || *cached.CreditsRemaining != 99 {
		t.Errorf("cached credits_remaining = %v, want 99", cached.CreditsRemaining)
	}
	if !cached.hasKey("is_demo") || cached.IsDemo == nil || *cached.IsDemo {
		t.Error("live cache hit must report is_demo: false explicitly")
	}

	if u, cr, p := mock.counts(); u != 2 || cr != 1 || p != 2 {
		t.Errorf("upstream calls after cache hit uploads/creates/polls = %d/%d/%d, want 2/1/2", u, cr, p)
	}
	if used, remaining, _ := guard.Snapshot(); used != 1 || remaining != 99 {
		t.Errorf("credits after cache hit = %d/%d, want 1/99", used, remaining)
	}

	got, statsBody := getStats(t, router)
	if bytes.Contains(statsBody, []byte(testClothsKey)) {
		t.Error("GET /api/stats leaked CLOTHSY_API_KEY")
	}
	if got.TotalRequests != 2 || got.CacheHits != 1 || got.LiveRuns != 1 || got.DemoRuns != 0 {
		t.Errorf("stats counts = %+v, want total=2 cache=1 live=1 demo=0", got)
	}
	if got.CreditsUsed != 1 || got.CreditsRemaining != 99 {
		t.Errorf("stats credits used/remaining = %d/%d, want 1/99", got.CreditsUsed, got.CreditsRemaining)
	}
	if got.AvgTotalMs <= 0 || got.AvgGenerationMs <= 0 {
		t.Errorf("stats averages total/generation = %v/%v, want both > 0", got.AvgTotalMs, got.AvgGenerationMs)
	}
	if got.Mode != "live" {
		t.Errorf("stats mode = %q, want live", got.Mode)
	}

	mock.mu.Lock()
	authFailures := mock.authFailureCount
	mock.mu.Unlock()
	if authFailures != 0 {
		t.Errorf("mock Clothsy saw %d authorization failures, want 0", authFailures)
	}
}

func TestLiveUpstreamFailuresEmitTypedErrorsAndRefundCredits(t *testing.T) {
	uploadOK := func(w http.ResponseWriter, _ *http.Request) {
		writeTestJSON(w, http.StatusCreated, `{"id":"img_ok","expiresAt":"2026-12-24T00:00:00.000Z"}`)
	}

	tests := []struct {
		name        string
		handler     func(t *testing.T) http.HandlerFunc
		wantCode    string
		wantMessage string
		wantStages  []string
	}{
		{
			name: "create fails with insufficient credits",
			handler: func(t *testing.T) http.HandlerFunc {
				return func(w http.ResponseWriter, r *http.Request) {
					switch {
					case r.Method == http.MethodPost && r.URL.Path == "/api/v1/images":
						uploadOK(w, r)
					case r.Method == http.MethodPost && r.URL.Path == "/api/v1/tryons":
						writeTestJSON(w, http.StatusPaymentRequired, `{"error":"No credits left on the Clothsy account.","code":"INSUFFICIENT_CREDITS"}`)
					default:
						t.Errorf("unexpected Clothsy request %s %s", r.Method, r.URL.Path)
						writeTestJSON(w, http.StatusNotFound, `{"error":"not found","code":"NOT_FOUND"}`)
					}
				}
			},
			wantCode:    "INSUFFICIENT_CREDITS",
			wantMessage: "No credits left on the Clothsy account.",
			wantStages:  []string{"validated", "cache_check", "uploading", "error"},
		},
		{
			name: "upload error echoes the API key",
			handler: func(t *testing.T) http.HandlerFunc {
				return func(w http.ResponseWriter, r *http.Request) {
					writeTestJSON(w, http.StatusUnauthorized, `{"error":"Key `+testClothsKey+` is revoked.","code":"INVALID_API_KEY"}`)
				}
			},
			wantCode:    "INVALID_API_KEY",
			wantMessage: "Key [redacted] is revoked.",
			wantStages:  []string{"validated", "cache_check", "uploading", "error"},
		},
		{
			name: "poll reports failed status",
			handler: func(t *testing.T) http.HandlerFunc {
				return func(w http.ResponseWriter, r *http.Request) {
					switch {
					case r.Method == http.MethodPost && r.URL.Path == "/api/v1/images":
						uploadOK(w, r)
					case r.Method == http.MethodPost && r.URL.Path == "/api/v1/tryons":
						writeTestJSON(w, http.StatusAccepted, `{"id":"trn_fail","status":"pending","pollUrl":"/api/v1/tryons/trn_fail"}`)
					case r.Method == http.MethodGet && r.URL.Path == "/api/v1/tryons/trn_fail":
						writeTestJSON(w, http.StatusOK, `{"id":"trn_fail","status":"failed","resultUrl":null,"message":"That try-on did not finish. Your credit has been returned."}`)
					default:
						t.Errorf("unexpected Clothsy request %s %s", r.Method, r.URL.Path)
						writeTestJSON(w, http.StatusNotFound, `{"error":"not found","code":"NOT_FOUND"}`)
					}
				}
			},
			wantCode:    "TRYON_FAILED",
			wantMessage: "That try-on did not finish. Your credit has been returned.",
			wantStages:  []string{"validated", "cache_check", "uploading", "queued", "polling", "polling", "error"},
		},
	}

	for _, tt := range tests {
		t.Run(tt.name, func(t *testing.T) {
			server := httptest.NewServer(tt.handler(t))
			t.Cleanup(server.Close)
			baseURL := server.URL + "/api/v1"
			client := clothsy.New(clothsy.Options{
				BaseURL:      baseURL,
				APIKey:       testClothsKey,
				HTTPClient:   server.Client(),
				PollInterval: 2 * time.Millisecond,
				PollTimeout:  500 * time.Millisecond,
			})
			cfg := liveTestConfig(baseURL)
			mem := cache.NewMemory(cacheTTL, cacheMaxEntries)
			svc, guard, store, _ := newTestService(cfg, tryonServiceOptions{client: client, cache: mem})
			router := newRouterWithService(cfg, svc)

			rec := httptest.NewRecorder()
			router.ServeHTTP(rec, newStreamRequest(t, validParts()))
			if rec.Code != http.StatusOK {
				t.Fatalf("status = %d, want 200 SSE stream (body: %s)", rec.Code, rec.Body.String())
			}
			assertSSEHeaders(t, rec.Header())

			body := rec.Body.Bytes()
			if bytes.Contains(body, []byte(testClothsKey)) {
				t.Errorf("SSE stream leaked CLOTHSY_API_KEY: %s", body)
			}
			frames := parseSSE(t, body)
			assertStages(t, frames, tt.wantStages...)
			for _, frame := range frames[:len(frames)-1] {
				assertProgressOnly(t, frame)
			}

			last := frames[len(frames)-1]
			if last.Stage != "error" {
				t.Fatalf("terminal stage = %q, want error", last.Stage)
			}
			assertProgressFields(t, last)
			if last.Code != tt.wantCode {
				t.Errorf("error code = %q, want %q", last.Code, tt.wantCode)
			}
			if last.Message == nil || *last.Message != tt.wantMessage {
				t.Errorf("error message = %v, want %q", last.Message, tt.wantMessage)
			}
			if last.hasKey("mode") {
				t.Errorf("non-budget error must not carry a mode hint: %v", last.raw)
			}
			if last.CreditsUsed == nil || *last.CreditsUsed != 0 {
				t.Errorf("error credits_used = %v, want 0 (refunded)", last.CreditsUsed)
			}
			if last.CreditsRemaining == nil || *last.CreditsRemaining != 100 {
				t.Errorf("error credits_remaining = %v, want 100 (refunded)", last.CreditsRemaining)
			}
			if last.keyCount() != 6 {
				t.Errorf("error event has keys %v, want stage, elapsed_ms, message, code, credits_used, credits_remaining", last.raw)
			}
			for _, key := range []string{"result_url", "is_demo", "cache_hit", "timings_ms"} {
				if last.hasKey(key) {
					t.Errorf("error event must not carry %q", key)
				}
			}

			if used, remaining, _ := guard.Snapshot(); used != 0 || remaining != 100 {
				t.Errorf("credits after failed run = %d/%d, want 0/100 (reservation refunded)", used, remaining)
			}
			if snap := store.Snapshot(); snap.TotalRequests != 1 || snap.LiveRuns != 0 || snap.DemoRuns != 0 || snap.CacheHits != 0 {
				t.Errorf("stats after failed run = %+v, want total=1 with no runs", snap)
			}
			if mem.Len() != 0 {
				t.Errorf("failed run populated the cache with %d entries, want 0", mem.Len())
			}
		})
	}
}

// countingCache records how many Get calls the pipeline makes so the
// singleflight test can tell when every caller has passed its fast-path lookup.
type countingCache struct {
	cache.Cache
	gets atomic.Int64
}

func (c *countingCache) Get(key string) (cache.Entry, bool) {
	c.gets.Add(1)
	return c.Cache.Get(key)
}

func TestSingleflightCoalescesConcurrentIdenticalRequests(t *testing.T) {
	const callers = 6

	mock := newMockCloths(t)
	mock.pollsBeforeSuccess = 0 // first poll reports success
	mock.gate = make(chan struct{})
	mock.entered = make(chan struct{})

	client := clothsy.New(clothsy.Options{
		BaseURL:      mock.baseURL,
		APIKey:       testClothsKey,
		HTTPClient:   mock.httpClient,
		PollInterval: 2 * time.Millisecond,
		PollTimeout:  2 * time.Second,
	})
	cfg := liveTestConfig(mock.baseURL)
	spy := &countingCache{Cache: cache.NewMemory(cacheTTL, cacheMaxEntries)}
	svc, guard, store, _ := newTestService(cfg, tryonServiceOptions{client: client, cache: spy})
	router := newRouterWithService(cfg, svc)

	body, contentType := buildMultipartBody(t, validParts())
	recorders := make([]*httptest.ResponseRecorder, callers)
	var wg sync.WaitGroup
	for i := 0; i < callers; i++ {
		wg.Add(1)
		go func(i int) {
			defer wg.Done()
			req := httptest.NewRequest(http.MethodPost, "/api/tryons/stream", bytes.NewReader(body))
			req.Header.Set("Content-Type", contentType)
			rec := httptest.NewRecorder()
			router.ServeHTTP(rec, req)
			recorders[i] = rec
		}(i)
	}
	// Cleanups run LIFO: unblock the leader and wait for callers before closing
	// the mock server, so a failed assertion can never deadlock shutdown.
	t.Cleanup(func() { wg.Wait() })
	var gateOnce sync.Once
	releaseGate := func() { gateOnce.Do(func() { close(mock.gate) }) }
	t.Cleanup(releaseGate)

	// Wait until the singleflight leader is blocked inside the first upload.
	select {
	case <-mock.entered:
	case <-time.After(testTimeout):
		t.Fatal("timed out waiting for the leader to reach Clothsy")
	}
	// The leader performs 2 cache lookups (fast path + re-check inside the
	// flight); every follower performs 1 before joining the flight. Once all
	// have done their lookup, give them a moment to emit cache_check and call
	// DoChan, then let the leader's upload finish.
	waitFor(t, testTimeout, "all callers to perform their cache lookup", func() bool {
		return spy.gets.Load() >= callers+1
	})
	time.Sleep(50 * time.Millisecond)
	releaseGate()
	wg.Wait()

	var (
		leaderCount    int
		followerCount  int
		leaderStages   []string
		leaderComplete sseFrame
	)
	for i, rec := range recorders {
		if rec.Code != http.StatusOK {
			t.Fatalf("caller %d status = %d, want 200 (body: %s)", i, rec.Code, rec.Body.String())
		}
		assertSSEHeaders(t, rec.Header())
		frames := parseSSE(t, rec.Body.Bytes())
		last := frames[len(frames)-1]
		if last.Stage != "complete" {
			t.Fatalf("caller %d terminal stage = %q, want complete (frames: %v)", i, last.Stage, stagesOf(frames))
		}
		if last.CreditsUsed == nil || last.CreditsRemaining == nil {
			t.Fatalf("caller %d complete event is missing credits fields: %v", i, last.raw)
		}
		if *last.CreditsRemaining != 99 {
			t.Errorf("caller %d credits_remaining = %d, want 99", i, *last.CreditsRemaining)
		}
		if last.ResultURL == nil || *last.ResultURL != mock.resultURL {
			t.Errorf("caller %d result_url = %v, want %q", i, last.ResultURL, mock.resultURL)
		}

		switch *last.CreditsUsed {
		case 1:
			leaderCount++
			leaderStages = stagesOf(frames)
			leaderComplete = last
		case 0:
			followerCount++
			assertComplete(t, last, false, false, 0)
			assertStages(t, frames, "validated", "cache_check", "complete")
			if last.CacheHit == nil || *last.CacheHit {
				t.Errorf("caller %d coalesced follower must not claim cache_hit=true", i)
			}
		default:
			t.Errorf("caller %d credits_used = %d, want 0 (follower) or 1 (leader)", i, *last.CreditsUsed)
		}
	}
	if leaderCount != 1 || followerCount != callers-1 {
		t.Fatalf("leader/follower responses = %d/%d, want 1/%d", leaderCount, followerCount, callers-1)
	}
	wantLeaderStages := "validated,cache_check,uploading,queued,polling,polling,complete"
	if got := strings.Join(leaderStages, ","); got != wantLeaderStages {
		t.Errorf("leader stages = %s, want %s", got, wantLeaderStages)
	}
	assertComplete(t, leaderComplete, false, false, 1)
	if leaderComplete.CacheHit == nil || *leaderComplete.CacheHit {
		t.Error("leader complete event must report cache_hit=false")
	}

	uploads, creates, polls := mock.counts()
	if uploads != 2 || creates != 1 || polls != 1 {
		t.Errorf("upstream calls uploads/creates/polls = %d/%d/%d, want 2/1/1 (one shared execution)", uploads, creates, polls)
	}
	if keys := mock.keysIssued(); len(keys) != 1 {
		t.Errorf("Idempotency-Key values issued = %v, want exactly 1", keys)
	}
	if used, remaining, _ := guard.Snapshot(); used != 1 || remaining != 99 {
		t.Errorf("credits used/remaining = %d/%d, want 1/99 (one credit for the shared run)", used, remaining)
	}
	snap := store.Snapshot()
	if snap.TotalRequests != callers || snap.LiveRuns != 1 || snap.CacheHits != 0 || snap.DemoRuns != 0 {
		t.Errorf("stats = %+v, want total=%d live=1 cache=0 demo=0", snap, callers)
	}
}

func TestStreamRespectsClientCancellationAndRefundsCredit(t *testing.T) {
	cfg := testConfig()
	delays := &demoDelays{upload: 20 * time.Millisecond, queued: 20 * time.Millisecond, poll: 500 * time.Millisecond}
	svc, guard, store, c := newTestService(cfg, tryonServiceOptions{demoDelays: delays})
	server := httptest.NewServer(newRouterWithService(cfg, svc))
	t.Cleanup(server.Close)

	body, contentType := buildMultipartBody(t, validParts())
	ctx, cancel := context.WithCancel(context.Background())
	defer cancel()
	req, err := http.NewRequestWithContext(ctx, http.MethodPost, server.URL+"/api/tryons/stream", bytes.NewReader(body))
	if err != nil {
		t.Fatalf("build request: %v", err)
	}
	req.Header.Set("Content-Type", contentType)

	resp, err := server.Client().Do(req)
	if err != nil {
		t.Fatalf("stream request failed: %v", err)
	}
	defer resp.Body.Close()
	if resp.StatusCode != http.StatusOK {
		t.Fatalf("status = %d, want 200", resp.StatusCode)
	}
	assertSSEHeaders(t, resp.Header)

	// The stream is open and the leader holds a credit while simulating work.
	waitFor(t, testTimeout, "the leader to reserve a credit", func() bool { return guard.Used() == 1 })

	// Disconnect mid-run. The pipeline must observe r.Context().Done(), stop
	// its simulated work early, and refund the reservation.
	cancel()
	_ = resp.Body.Close()

	waitFor(t, testTimeout, "the cancelled run to refund its credit", func() bool { return guard.Used() == 0 })
	waitFor(t, testTimeout, "the cancelled request to be recorded", func() bool { return store.Snapshot().TotalRequests == 1 })

	if used, remaining, _ := guard.Snapshot(); used != 0 || remaining != 100 {
		t.Errorf("credits after cancellation = %d/%d, want 0/100", used, remaining)
	}
	snap := store.Snapshot()
	if snap.TotalRequests != 1 || snap.DemoRuns != 0 || snap.LiveRuns != 0 || snap.CacheHits != 0 {
		t.Errorf("stats after cancellation = %+v, want total=1 with no completed runs", snap)
	}
	if mem, ok := c.(*cache.Memory); !ok || mem.Len() != 0 {
		t.Errorf("cancelled run must not populate the cache")
	}
}

func TestNewIdempotencyKeyFormatAndUniqueness(t *testing.T) {
	seen := make(map[string]struct{}, 200)
	for i := 0; i < 200; i++ {
		key, err := newIdempotencyKey()
		if err != nil {
			t.Fatalf("newIdempotencyKey() error = %v", err)
		}
		if !idempotencyKeyPattern.MatchString(key) {
			t.Fatalf("key %q does not match Clothsy's Idempotency-Key rules", key)
		}
		if _, dup := seen[key]; dup {
			t.Fatalf("duplicate Idempotency-Key generated: %q", key)
		}
		seen[key] = struct{}{}
	}

	if got := extensionFor("image/png"); got != ".png" {
		t.Errorf("extensionFor(image/png) = %q, want .png", got)
	}
	if got := extensionFor("image/jpeg"); got != ".jpg" {
		t.Errorf("extensionFor(image/jpeg) = %q, want .jpg", got)
	}
}

func TestNewTryonServiceWiring(t *testing.T) {
	t.Run("demo mode has no live client", func(t *testing.T) {
		cfg := testConfig()
		svc := newTryonService(cfg, tryonServiceOptions{})
		if svc.mode != "demo" {
			t.Errorf("mode = %q, want demo", svc.mode)
		}
		if svc.client != nil {
			t.Error("demo service must not construct a live Clothsy client")
		}
		if svc.cache == nil || svc.guard == nil || svc.stats == nil {
			t.Fatal("service collaborators must default to non-nil implementations")
		}
		if svc.guard.Cap() != cfg.CreditBudgetCap {
			t.Errorf("guard cap = %d, want %d", svc.guard.Cap(), cfg.CreditBudgetCap)
		}
	})

	t.Run("live mode builds client from config", func(t *testing.T) {
		cfg := liveTestConfig("https://api.example.test/api/v1")
		svc := newTryonService(cfg, tryonServiceOptions{
			pollInterval: 3 * time.Millisecond,
			pollTimeout:  40 * time.Millisecond,
		})
		if svc.mode != "live" {
			t.Errorf("mode = %q, want live", svc.mode)
		}
		if svc.client == nil {
			t.Fatal("live service must construct a Clothsy client")
		}
		if got := svc.client.PollInterval(); got != 3*time.Millisecond {
			t.Errorf("PollInterval() = %s, want 3ms", got)
		}
		if got := svc.client.PollTimeout(); got != 40*time.Millisecond {
			t.Errorf("PollTimeout() = %s, want 40ms", got)
		}
	})
}

func TestTryonRoutesAndCORS(t *testing.T) {
	router, _, _, _ := newTestRouterDemo(t, zeroDemoDelays())

	for _, tc := range []struct{ method, path string }{
		{http.MethodGet, "/api/tryons/stream"},
		{http.MethodPost, "/api/stats"},
	} {
		rec := httptest.NewRecorder()
		router.ServeHTTP(rec, httptest.NewRequest(tc.method, tc.path, nil))
		if rec.Code != http.StatusMethodNotAllowed {
			t.Errorf("%s %s status = %d, want 405", tc.method, tc.path, rec.Code)
		}
	}

	// Preflight for the stream endpoint from the allowed origin.
	req := httptest.NewRequest(http.MethodOptions, "/api/tryons/stream", nil)
	req.Header.Set("Origin", testAllowedOrigin)
	req.Header.Set("Access-Control-Request-Method", http.MethodPost)
	req.Header.Set("Access-Control-Request-Headers", "content-type")
	rec := httptest.NewRecorder()
	router.ServeHTTP(rec, req)
	if rec.Code != http.StatusOK {
		t.Fatalf("preflight status = %d, want 200", rec.Code)
	}
	if got := rec.Header().Get("Access-Control-Allow-Origin"); got != testAllowedOrigin {
		t.Errorf("Access-Control-Allow-Origin = %q, want %q", got, testAllowedOrigin)
	}
	if got := rec.Header().Get("Access-Control-Allow-Methods"); !strings.Contains(got, http.MethodPost) {
		t.Errorf("Access-Control-Allow-Methods = %q, want it to contain POST", got)
	}
	if got := rec.Header().Get("Access-Control-Allow-Headers"); !strings.Contains(strings.ToLower(got), "content-type") {
		t.Errorf("Access-Control-Allow-Headers = %q, want it to contain Content-Type", got)
	}

	// Disallowed origin gets no CORS grant on the new routes either.
	req = httptest.NewRequest(http.MethodOptions, "/api/tryons/stream", nil)
	req.Header.Set("Origin", "https://evil.example")
	req.Header.Set("Access-Control-Request-Method", http.MethodPost)
	rec = httptest.NewRecorder()
	router.ServeHTTP(rec, req)
	if got := rec.Header().Get("Access-Control-Allow-Origin"); got != "" {
		t.Errorf("Access-Control-Allow-Origin = %q, want empty for disallowed origin", got)
	}
}

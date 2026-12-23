package main

import (
	"context"
	"crypto/rand"
	"encoding/hex"
	"encoding/json"
	"errors"
	"fmt"
	"net/http"
	"sync/atomic"
	"time"

	"golang.org/x/sync/singleflight"

	"github.com/mahitss/fitproof-studio/apps/api/internal/cache"
	"github.com/mahitss/fitproof-studio/apps/api/internal/clothsy"
	"github.com/mahitss/fitproof-studio/apps/api/internal/credits"
	"github.com/mahitss/fitproof-studio/apps/api/internal/stats"
)

const (
	cacheTTL        = 30 * time.Minute
	cacheMaxEntries = 512
	// Covers the worst-case live run: two 30s upload timeouts, a 30s create
	// timeout, and the 60s polling window, with headroom for SSE writes.
	defaultSSEWriteWindow = 3 * time.Minute
)

// demoDelays are the short, realistic waits used in demo mode so every SSE
// stage behaves like the live pipeline without contacting Clothsy.
type demoDelays struct {
	upload time.Duration
	queued time.Duration
	poll   time.Duration
}

var defaultDemoDelays = demoDelays{
	upload: 180 * time.Millisecond,
	queued: 120 * time.Millisecond,
	poll:   350 * time.Millisecond,
}

// tryonServiceOptions lets tests inject fast clocks, fakes, or tighter budgets.
// Zero values select production defaults.
type tryonServiceOptions struct {
	cache          cache.Cache
	guard          *credits.Guard
	stats          *stats.Store
	client         *clothsy.Client
	demoDelays     *demoDelays
	pollInterval   time.Duration
	pollTimeout    time.Duration
	httpClient     *http.Client
	sseWriteWindow time.Duration
}

// tryonService owns the server-side try-on pipeline: validation happens in
// validate.go, then cache lookup, singleflight coalescing, credit reservation,
// live/demo execution, SSE emission, and telemetry.
type tryonService struct {
	mode           string
	cache          cache.Cache
	guard          *credits.Guard
	stats          *stats.Store
	client         *clothsy.Client // nil in demo mode
	group          singleflight.Group
	demoDelays     demoDelays
	sseWriteWindow time.Duration
}

func newTryonService(cfg Config, opts tryonServiceOptions) *tryonService {
	svc := &tryonService{
		mode:           cfg.Mode(),
		cache:          opts.cache,
		guard:          opts.guard,
		stats:          opts.stats,
		client:         opts.client,
		demoDelays:     defaultDemoDelays,
		sseWriteWindow: defaultSSEWriteWindow,
	}
	if svc.cache == nil {
		svc.cache = cache.NewMemory(cacheTTL, cacheMaxEntries)
	}
	if svc.guard == nil {
		svc.guard = credits.NewGuard(cfg.CreditBudgetCap)
	}
	if svc.stats == nil {
		svc.stats = stats.New()
	}
	if opts.demoDelays != nil {
		svc.demoDelays = *opts.demoDelays
	}
	if opts.sseWriteWindow > 0 {
		svc.sseWriteWindow = opts.sseWriteWindow
	}
	if svc.mode == "live" && svc.client == nil {
		svc.client = clothsy.New(clothsy.Options{
			BaseURL:      cfg.ClothsBaseURL,
			APIKey:       cfg.ClothsAPIKey,
			HTTPClient:   opts.httpClient,
			PollInterval: opts.pollInterval,
			PollTimeout:  opts.pollTimeout,
		})
	}
	return svc
}

// runOutcome is the shared result of one cache/execution lookup. A nil error
// with cacheHit true means the result came from (or was shared via) the cache.
type runOutcome struct {
	entry        cache.Entry
	cacheHit     bool
	creditsUsed  int
	uploadMs     int64
	generationMs int64
}

// runError is a failure produced by the pipeline itself (as opposed to an
// upstream *clothsy.APIError) that maps directly onto an SSE error event.
type runError struct {
	Code    string
	Message string
	Mode    string
}

func (e *runError) Error() string {
	return e.Code + ": " + e.Message
}

type statsResponse struct {
	TotalRequests        int64   `json:"total_requests"`
	CacheHits            int64   `json:"cache_hits"`
	LiveRuns             int64   `json:"live_runs"`
	DemoRuns             int64   `json:"demo_runs"`
	CreditsUsed          int     `json:"credits_used"`
	CreditsRemaining     int     `json:"credits_remaining"`
	AvgTotalMs           float64 `json:"avg_total_ms"`
	AvgUploadMs          float64 `json:"avg_upload_ms"`
	AvgGenerationMs      float64 `json:"avg_generation_ms"`
	AvgClientPreflightMs float64 `json:"avg_client_preflight_ms"`
	Mode                 string  `json:"mode"`
}

// handleStream implements POST /api/tryons/stream.
func (s *tryonService) handleStream(w http.ResponseWriter, r *http.Request) {
	start := time.Now()
	elapsed := func() int64 { return time.Since(start).Milliseconds() }

	// 1. Validation. Failures return typed JSON 4xx responses before SSE begins
	// and never count as pipeline requests in /api/stats.
	input, apiErr := parseTryonRequest(w, r)
	if apiErr != nil {
		writeAPIError(w, apiErr)
		return
	}

	key := cache.Key(input.PersonImage, input.GarmentImage, input.Title)

	// 2. Fast-path cache hit: no credits, no singleflight, no upstream call.
	if entry, ok := s.cache.Get(key); ok {
		emitter := newSSEWriter(w, start, s.sseWriteWindow)
		defer emitter.close()
		emitter.emitProgress("validated", "Person and garment images validated (JPEG/PNG within size limits).")
		emitter.emitProgress("cache_check", "Cache hit: an identical request already has a stored result.")
		s.finishSuccess(emitter, elapsed(), &runOutcome{entry: entry, cacheHit: true}, input.ClientPreflightMs, false)
		return
	}

	// 3. Cache miss: open the SSE stream and coalesce identical concurrent
	// requests with singleflight so double-clicks never burn two credits.
	emitter := newSSEWriter(w, start, s.sseWriteWindow)
	defer emitter.close()
	emitter.emitProgress("validated", "Person and garment images validated (JPEG/PNG within size limits).")
	emitter.emitProgress("cache_check", "Cache miss: no stored result for this request.")

	ctx := r.Context()
	var isLeader atomic.Bool
	resultCh := s.group.DoChan(key, func() (any, error) {
		isLeader.Store(true)
		return s.execute(ctx, key, input, start, emitter)
	})

	select {
	case <-ctx.Done():
		// Client disconnected. The shared execution observes the same context
		// and refunds its credit; nothing more can be written to the client.
		s.stats.Record(stats.Record{Mode: s.mode, TotalMs: elapsed()})
		return

	case res := <-resultCh:
		if ctx.Err() != nil {
			s.stats.Record(stats.Record{Mode: s.mode, TotalMs: elapsed()})
			return
		}
		leader := isLeader.Load()

		if res.Err != nil {
			emitter.emit(s.buildErrorEvent(res.Err, elapsed()))
			s.stats.Record(stats.Record{
				Mode:              s.mode,
				RanExecution:      leader,
				Succeeded:         false,
				TotalMs:           elapsed(),
				ClientPreflightMs: input.ClientPreflightMs,
			})
			return
		}

		outcome, ok := res.Val.(*runOutcome)
		if !ok || outcome == nil {
			emitter.emit(s.buildErrorEvent(errors.New("singleflight returned no outcome"), elapsed()))
			s.stats.Record(stats.Record{
				Mode:              s.mode,
				RanExecution:      leader,
				Succeeded:         false,
				TotalMs:           elapsed(),
				ClientPreflightMs: input.ClientPreflightMs,
			})
			return
		}

		view := *outcome
		if !leader {
			// Coalesced callers share the leader's execution and never pay an
			// extra credit for it.
			view.creditsUsed = 0
		}
		executed := leader && !view.cacheHit
		s.finishSuccess(emitter, elapsed(), &view, input.ClientPreflightMs, executed)
	}
}

// finishSuccess emits the terminal complete event and records telemetry.
// executed is true only for the singleflight leader that actually performed a
// non-cached run (live or demo).
func (s *tryonService) finishSuccess(emitter *sseWriter, elapsedMs int64, outcome *runOutcome, clientPreflight *int64, executed bool) {
	entry := outcome.entry

	message := "Try-on completed."
	switch {
	case outcome.cacheHit:
		message = "Result served from cache; 0 credits used."
	case entry.IsDemo:
		message = "Demo mode: simulated try-on completed without calling Clothsy."
	}

	emitter.emit(completeEvent{
		Stage:            "complete",
		ElapsedMs:        elapsedMs,
		Message:          message,
		ResultURL:        entry.ResultURL,
		IsDemo:           entry.IsDemo,
		CacheHit:         outcome.cacheHit,
		CreditsUsed:      outcome.creditsUsed,
		CreditsRemaining: s.guard.Remaining(),
		TimingsMs: timingsMS{
			Total:           elapsedMs,
			Upload:          outcome.uploadMs,
			Generation:      outcome.generationMs,
			ClientPreflight: clientPreflight,
		},
	})

	s.stats.Record(stats.Record{
		Mode:              modeFor(entry.IsDemo),
		CacheHit:          outcome.cacheHit,
		RanExecution:      executed,
		Succeeded:         executed,
		TotalMs:           elapsedMs,
		UploadMs:          outcome.uploadMs,
		GenerationMs:      outcome.generationMs,
		SampleUpload:      executed,
		SampleGeneration:  executed,
		ClientPreflightMs: clientPreflight,
	})
}

// execute runs inside singleflight.DoChan. Only the singleflight leader runs
// this function; concurrent identical callers share its return values.
func (s *tryonService) execute(ctx context.Context, key string, input tryonInput, start time.Time, emitter *sseWriter) (*runOutcome, error) {
	elapsed := func() int64 { return time.Since(start).Milliseconds() }
	emit := func(stage, message string) {
		emitter.emit(progressEvent{
			Stage:     stage,
			ElapsedMs: elapsed(),
			Message:   message,
		})
	}

	// Re-check the cache after becoming the singleflight leader: a previous
	// flight may have stored this result between our lookup and this call.
	if entry, ok := s.cache.Get(key); ok {
		return &runOutcome{entry: entry, cacheHit: true}, nil
	}

	// Reserve one credit before doing any billable work. Every failure path
	// below (including cancellation) refunds it via the deferred check.
	if !s.guard.Reserve() {
		return nil, &runError{
			Code: codeCreditBudgetExhausted,
			Message: fmt.Sprintf(
				"Credit budget exhausted (mode: %s): all %d credits are in use. Try again later or raise CREDIT_BUDGET_CAP.",
				s.mode, s.guard.Cap(),
			),
			Mode: s.mode,
		}
	}
	refund := true
	defer func() {
		if refund {
			s.guard.Refund()
		}
	}()

	outcome := &runOutcome{}

	if s.mode == "demo" {
		// Demo mode runs the same pipeline with short simulated waits and never
		// contacts Clothsy. The result is clearly flagged is_demo: true.
		emit("uploading", "Demo mode: simulating upload of person and garment images.")

		uploadStart := time.Now()
		if err := sleepCtx(ctx, s.demoDelays.upload); err != nil {
			return nil, err
		}
		outcome.uploadMs = time.Since(uploadStart).Milliseconds()

		generationStart := time.Now()
		emit("queued", "Demo mode: try-on queued for simulated generation.")
		if err := sleepCtx(ctx, s.demoDelays.queued); err != nil {
			return nil, err
		}

		emit("polling", "Demo mode: waiting for simulated generation to finish.")
		if err := sleepCtx(ctx, s.demoDelays.poll); err != nil {
			return nil, err
		}
		outcome.generationMs = time.Since(generationStart).Milliseconds()
		outcome.entry = cache.Entry{ResultURL: "", IsDemo: true}
	} else {
		emit("uploading", "Uploading person and garment images to Clothsy.")

		uploadStart := time.Now()
		personID, err := s.client.UploadImage(ctx, "person"+extensionFor(input.PersonContentType), input.PersonContentType, input.PersonImage)
		if err != nil {
			return nil, err
		}
		garmentID, err := s.client.UploadImage(ctx, "garment"+extensionFor(input.GarmentContentType), input.GarmentContentType, input.GarmentImage)
		if err != nil {
			return nil, err
		}
		outcome.uploadMs = time.Since(uploadStart).Milliseconds()

		generationStart := time.Now()
		idempotencyKey, err := newIdempotencyKey()
		if err != nil {
			return nil, &runError{Code: codeInternalError, Message: "Could not create a unique request key for Clothsy."}
		}

		job, err := s.client.CreateTryOn(ctx, clothsy.CreateTryOnRequest{
			PersonImageID:  personID,
			GarmentImageID: garmentID,
			Title:          input.Title,
			IdempotencyKey: idempotencyKey,
		})
		if err != nil {
			return nil, err
		}
		emit("queued", "Try-on queued at Clothsy.")

		emit("polling", "Generation in progress; polling Clothsy for completion.")
		polls := 0
		tryon, err := s.client.PollTryOn(ctx, job.ID, func(status clothsy.TryOnStatus) {
			polls++
			emit("polling", fmt.Sprintf("Clothsy status: %s (poll %d).", status.Status, polls))
		})
		if err != nil {
			return nil, err
		}
		if tryon.ResultURL == nil {
			return nil, &clothsy.APIError{Code: clothsy.CodeUpstreamBadResponse, Message: "Clothsy reported success without a usable result URL."}
		}
		outcome.generationMs = time.Since(generationStart).Milliseconds()
		outcome.entry = cache.Entry{ResultURL: *tryon.ResultURL, IsDemo: false}
	}

	// Success: store the result (metadata only, never image bytes), keep the
	// credit, and publish the outcome to any coalesced callers.
	s.cache.Set(key, outcome.entry)
	refund = false
	outcome.creditsUsed = 1
	return outcome, nil
}

// buildErrorEvent maps pipeline and Clothsy errors onto a safe SSE error event.
func (s *tryonService) buildErrorEvent(err error, elapsedMs int64) errorEvent {
	event := errorEvent{
		Stage:            "error",
		ElapsedMs:        elapsedMs,
		CreditsUsed:      0,
		CreditsRemaining: s.guard.Remaining(),
	}

	var pipelineErr *runError
	var upstreamErr *clothsy.APIError
	switch {
	case errors.As(err, &pipelineErr):
		event.Code = pipelineErr.Code
		event.Message = pipelineErr.Message
		event.Mode = pipelineErr.Mode
	case errors.As(err, &upstreamErr):
		event.Code = upstreamErr.Code
		event.Message = upstreamErr.Message
	case errors.Is(err, context.Canceled), errors.Is(err, context.DeadlineExceeded):
		event.Code = codeRequestCancelled
		event.Message = "The shared try-on request was cancelled before it finished. Please retry."
	default:
		event.Code = codeInternalError
		event.Message = "Try-on failed unexpectedly. Please retry."
	}
	return event
}

// handleStats implements GET /api/stats.
func (s *tryonService) handleStats(w http.ResponseWriter, _ *http.Request) {
	totals := s.stats.Snapshot()
	used, remaining, _ := s.guard.Snapshot()

	body := statsResponse{
		TotalRequests:        totals.TotalRequests,
		CacheHits:            totals.CacheHits,
		LiveRuns:             totals.LiveRuns,
		DemoRuns:             totals.DemoRuns,
		CreditsUsed:          used,
		CreditsRemaining:     remaining,
		AvgTotalMs:           totals.AvgTotalMs,
		AvgUploadMs:          totals.AvgUploadMs,
		AvgGenerationMs:      totals.AvgGenerationMs,
		AvgClientPreflightMs: totals.AvgClientPreflightMs,
		Mode:                 s.mode,
	}

	w.Header().Set("Content-Type", "application/json; charset=utf-8")
	w.Header().Set("Cache-Control", "no-store")
	w.WriteHeader(http.StatusOK)
	_ = json.NewEncoder(w).Encode(body)
}

func modeFor(isDemo bool) string {
	if isDemo {
		return "demo"
	}
	return "live"
}

func extensionFor(contentType string) string {
	if contentType == "image/png" {
		return ".png"
	}
	return ".jpg"
}

// sleepCtx waits for delay or until ctx is done, whichever comes first.
func sleepCtx(ctx context.Context, delay time.Duration) error {
	if delay <= 0 {
		return ctx.Err()
	}
	timer := time.NewTimer(delay)
	defer timer.Stop()

	select {
	case <-ctx.Done():
		return ctx.Err()
	case <-timer.C:
		return nil
	}
}

// newIdempotencyKey returns a Clothsy-compatible Idempotency-Key: 8-128
// characters of letters, digits, "_" or "-".
func newIdempotencyKey() (string, error) {
	var raw [16]byte
	if _, err := rand.Read(raw[:]); err != nil {
		return "", err
	}
	return "fp-" + hex.EncodeToString(raw[:]), nil
}

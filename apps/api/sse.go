package main

import (
	"encoding/json"
	"fmt"
	"net/http"
	"sync"
	"time"
)

// SSE event payloads. Every event has stage, elapsed_ms, and message. The
// terminal "complete" event additionally carries the final payload, and the
// terminal "error" event carries code (plus mode for budget hints).
type progressEvent struct {
	Stage     string `json:"stage"`
	ElapsedMs int64  `json:"elapsed_ms"`
	Message   string `json:"message"`
}

// timingsMS holds per-request latency telemetry in milliseconds.
type timingsMS struct {
	Total           int64  `json:"total"`
	Upload          int64  `json:"upload"`
	Generation      int64  `json:"generation"`
	ClientPreflight *int64 `json:"client_preflight,omitempty"`
}

type completeEvent struct {
	Stage            string    `json:"stage"`
	ElapsedMs        int64     `json:"elapsed_ms"`
	Message          string    `json:"message"`
	ResultURL        string    `json:"result_url"`
	IsDemo           bool      `json:"is_demo"`
	CacheHit         bool      `json:"cache_hit"`
	CreditsUsed      int       `json:"credits_used"`
	CreditsRemaining int       `json:"credits_remaining"`
	TimingsMs        timingsMS `json:"timings_ms"`
}

type errorEvent struct {
	Stage            string `json:"stage"`
	ElapsedMs        int64  `json:"elapsed_ms"`
	Message          string `json:"message"`
	Code             string `json:"code"`
	Mode             string `json:"mode,omitempty"`
	CreditsUsed      int    `json:"credits_used"`
	CreditsRemaining int    `json:"credits_remaining"`
}

// sseWriter serializes JSON events as Server-Sent Events and flushes each one.
// Writes are mutex-protected so terminal events emitted by the handler can
// never interleave with progress events.
type sseWriter struct {
	mu      sync.Mutex
	w       http.ResponseWriter
	flusher http.Flusher
	start   time.Time
	broken  bool
	closed  bool
}

// newSSEWriter sets the SSE headers, extends this response's write deadline
// (the server-wide WriteTimeout is shorter than a full 60s generation), and
// starts the stream with HTTP 200.
func newSSEWriter(w http.ResponseWriter, start time.Time, writeWindow time.Duration) *sseWriter {
	controller := http.NewResponseController(w)
	_ = controller.SetWriteDeadline(time.Now().Add(writeWindow))

	header := w.Header()
	header.Set("Content-Type", "text/event-stream")
	header.Set("Cache-Control", "no-cache")
	header.Set("Connection", "keep-alive")
	header.Set("X-Accel-Buffering", "no")
	w.WriteHeader(http.StatusOK)

	flusher, _ := w.(http.Flusher)
	writer := &sseWriter{w: w, flusher: flusher, start: start}
	writer.flush()
	return writer
}

// elapsedMs returns milliseconds since the request started.
func (s *sseWriter) elapsedMs() int64 {
	return time.Since(s.start).Milliseconds()
}

// emitProgress sends a non-terminal stage event.
func (s *sseWriter) emitProgress(stage, message string) {
	s.emit(progressEvent{
		Stage:     stage,
		ElapsedMs: s.elapsedMs(),
		Message:   message,
	})
}

// emit writes one "data: <json>\n\n" frame and flushes it. Once a write fails
// the stream is marked broken and further emits are no-ops.
func (s *sseWriter) emit(payload any) {
	s.mu.Lock()
	defer s.mu.Unlock()
	if s.broken || s.closed {
		return
	}

	encoded, err := json.Marshal(payload)
	if err != nil {
		s.broken = true
		return
	}
	if _, err := fmt.Fprintf(s.w, "data: %s\n\n", encoded); err != nil {
		s.broken = true
		return
	}
	s.flush()
}

// close marks the stream finished. It waits for any in-flight emit and makes
// every later emit a no-op, so the singleflight goroutine can never touch the
// ResponseWriter after the handler has returned.
func (s *sseWriter) close() {
	s.mu.Lock()
	defer s.mu.Unlock()
	s.closed = true
}

func (s *sseWriter) flush() {
	if s.flusher != nil {
		s.flusher.Flush()
	}
}

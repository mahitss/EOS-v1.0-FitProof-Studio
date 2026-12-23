package main

import (
	"bytes"
	"encoding/json"
	"fmt"
	"io"
	"mime/multipart"
	"net/http"
	"net/http/httptest"
	"net/textproto"
	"strings"
	"testing"
	"time"

	"github.com/mahitss/fitproof-studio/apps/api/internal/cache"
	"github.com/mahitss/fitproof-studio/apps/api/internal/credits"
	"github.com/mahitss/fitproof-studio/apps/api/internal/stats"
)

const testClothsKey = "test-only-not-a-real-key-keep-secret"

var (
	// Minimal magic-byte prefixes so http.DetectContentType sniffs these as
	// image/jpeg and image/png. They are not decodable images: upload
	// validation only sniffs the content type and hashes the bytes.
	personJPEG  = append([]byte{0xFF, 0xD8, 0xFF, 0xE0, 0x00, 0x10, 'J', 'F', 'I', 'F', 0x00}, bytes.Repeat([]byte("person"), 16)...)
	garmentPNG  = append([]byte{0x89, 'P', 'N', 'G', 0x0D, 0x0A, 0x1A, 0x0A, 0x00, 0x00, 0x00, 0x0D}, bytes.Repeat([]byte("garment"), 16)...)
	otherJPEG   = append([]byte{0xFF, 0xD8, 0xFF, 0xE1, 0x00, 0x10, 'E', 'x', 'i', 'f', 0x00}, bytes.Repeat([]byte("other"), 16)...)
	gifBytes    = []byte("GIF89a\x01\x00\x01\x00\x00\x00\x00;")
	plainBytes  = []byte("this is definitely not an image, just plain text")
	validTitle  = "Linen Summer Dress"
	testTimeout = 5 * time.Second
)

// fastDemoDelays keeps demo-mode tests quick while still producing non-zero
// upload/generation timings.
func fastDemoDelays() *demoDelays {
	return &demoDelays{
		upload: 12 * time.Millisecond,
		queued: 4 * time.Millisecond,
		poll:   8 * time.Millisecond,
	}
}

// zeroDemoDelays removes simulated waits for tests that only care about
// validation or concurrency.
func zeroDemoDelays() *demoDelays {
	return &demoDelays{}
}

type multipartPart struct {
	name        string
	value       string
	fileName    string
	contentType string
	data        []byte
}

// validParts returns a complete, valid set of form parts. Tests mutate copies
// of this slice to isolate one rule at a time.
func validParts() []multipartPart {
	return []multipartPart{
		{name: "person_image", fileName: "person.jpg", contentType: "image/jpeg", data: personJPEG},
		{name: "garment_image", fileName: "garment.png", contentType: "image/png", data: garmentPNG},
		{name: "garment_title", value: validTitle},
		{name: "consent", value: "true"},
	}
}

func partIndex(parts []multipartPart, name string) int {
	for i, p := range parts {
		if p.name == name {
			return i
		}
	}
	return -1
}

func replacePart(parts []multipartPart, name string, replacement multipartPart) []multipartPart {
	out := append([]multipartPart(nil), parts...)
	if i := partIndex(out, name); i >= 0 {
		out[i] = replacement
		return out
	}
	return append(out, replacement)
}

func withoutPart(parts []multipartPart, name string) []multipartPart {
	out := make([]multipartPart, 0, len(parts))
	for _, p := range parts {
		if p.name != name {
			out = append(out, p)
		}
	}
	return out
}

var multipartBoundarySeq int

func buildMultipartBody(t *testing.T, parts []multipartPart) ([]byte, string) {
	t.Helper()
	var buf bytes.Buffer
	writer := multipart.NewWriter(&buf)
	for _, p := range parts {
		if p.fileName == "" {
			if err := writer.WriteField(p.name, p.value); err != nil {
				t.Fatalf("WriteField(%q): %v", p.name, err)
			}
			continue
		}
		disposition := fmt.Sprintf(`form-data; name="%s"; filename="%s"`, p.name, p.fileName)
		header := make(textproto.MIMEHeader)
		header.Set("Content-Disposition", disposition)
		if p.contentType != "" {
			header.Set("Content-Type", p.contentType)
		}
		part, err := writer.CreatePart(header)
		if err != nil {
			t.Fatalf("CreatePart(%q): %v", p.name, err)
		}
		if _, err := part.Write(p.data); err != nil {
			t.Fatalf("write part %q: %v", p.name, err)
		}
	}
	if err := writer.Close(); err != nil {
		t.Fatalf("close multipart writer: %v", err)
	}
	return buf.Bytes(), writer.FormDataContentType()
}

func newStreamRequest(t *testing.T, parts []multipartPart) *http.Request {
	t.Helper()
	body, contentType := buildMultipartBody(t, parts)
	req := httptest.NewRequest(http.MethodPost, "/api/tryons/stream", bytes.NewReader(body))
	req.Header.Set("Content-Type", contentType)
	return req
}

// newRawStreamRequest builds a request around an already-encoded body.
func newRawStreamRequest(t *testing.T, body []byte, contentType string) *http.Request {
	t.Helper()
	req := httptest.NewRequest(http.MethodPost, "/api/tryons/stream", bytes.NewReader(body))
	if contentType != "" {
		req.Header.Set("Content-Type", contentType)
	}
	return req
}

// sseFrame is one decoded "data: {...}" SSE event. Pointer fields distinguish
// a missing key from a zero value.
type sseFrame struct {
	Stage            string         `json:"stage"`
	ElapsedMs        *int64         `json:"elapsed_ms"`
	Message          *string        `json:"message"`
	ResultURL        *string        `json:"result_url"`
	IsDemo           *bool          `json:"is_demo"`
	CacheHit         *bool          `json:"cache_hit"`
	CreditsUsed      *int           `json:"credits_used"`
	CreditsRemaining *int           `json:"credits_remaining"`
	TimingsMs        *timingsMS     `json:"timings_ms"`
	Code             string         `json:"code"`
	Mode             string         `json:"mode"`
	raw              map[string]any `json:"-"`
}

func (f sseFrame) hasKey(key string) bool {
	_, ok := f.raw[key]
	return ok
}

func (f sseFrame) keyCount() int {
	return len(f.raw)
}

// parseSSE validates the exact wire framing ("data: <single-line JSON>\n\n")
// and decodes every frame.
func parseSSE(t *testing.T, body []byte) []sseFrame {
	t.Helper()
	if len(body) == 0 {
		t.Fatal("SSE body is empty")
	}
	if !bytes.HasSuffix(body, []byte("\n\n")) {
		t.Fatalf("SSE body must end with a blank line; got %q", body)
	}
	if bytes.HasPrefix(body, []byte(":")) || bytes.Contains(body, []byte("\nevent:")) || bytes.Contains(body, []byte("id:")) {
		t.Fatalf("SSE body contains unexpected framing fields: %q", body)
	}
	chunks := bytes.Split(bytes.TrimSuffix(body, []byte("\n\n")), []byte("\n\n"))
	frames := make([]sseFrame, 0, len(chunks))
	for i, chunk := range chunks {
		if !bytes.HasPrefix(chunk, []byte("data: ")) {
			t.Fatalf("frame %d does not start with %q: %q", i, "data: ", chunk)
		}
		payload := chunk[len("data: "):]
		if bytes.ContainsAny(payload, "\r\n") {
			t.Fatalf("frame %d payload must be single-line JSON: %q", i, payload)
		}
		var frame sseFrame
		if err := json.Unmarshal(payload, &frame); err != nil {
			t.Fatalf("frame %d is not valid JSON: %v (%q)", i, err, payload)
		}
		if err := json.Unmarshal(payload, &frame.raw); err != nil {
			t.Fatalf("frame %d raw decode failed: %v", i, err)
		}
		frames = append(frames, frame)
	}
	return frames
}

func stagesOf(frames []sseFrame) []string {
	stages := make([]string, len(frames))
	for i, f := range frames {
		stages[i] = f.Stage
	}
	return stages
}

func assertStages(t *testing.T, frames []sseFrame, want ...string) {
	t.Helper()
	got := strings.Join(stagesOf(frames), ",")
	if wantJoined := strings.Join(want, ","); got != wantJoined {
		t.Fatalf("event stages = %s, want %s", got, wantJoined)
	}
}

// assertAnyFrame checks that each frame carries stage, elapsed_ms, and message.
func assertProgressFields(t *testing.T, frame sseFrame) {
	t.Helper()
	if frame.Stage == "" {
		t.Error("event is missing stage")
	}
	if frame.ElapsedMs == nil {
		t.Errorf("stage %q is missing elapsed_ms", frame.Stage)
	} else if *frame.ElapsedMs < 0 {
		t.Errorf("stage %q has negative elapsed_ms %d", frame.Stage, *frame.ElapsedMs)
	}
	if frame.Message == nil || *frame.Message == "" {
		t.Errorf("stage %q is missing message", frame.Stage)
	}
}

// assertComplete checks the terminal success payload shape shared by demo,
// live, and cache-hit responses.
func assertComplete(t *testing.T, frame sseFrame, wantDemo, wantCacheHit bool, wantCredits int) {
	t.Helper()
	if frame.Stage != "complete" {
		t.Fatalf("terminal stage = %q, want complete", frame.Stage)
	}
	assertProgressFields(t, frame)
	if frame.ResultURL == nil {
		t.Fatal("complete event is missing result_url")
	}
	if frame.IsDemo == nil {
		t.Fatal("complete event is missing is_demo")
	}
	if *frame.IsDemo != wantDemo {
		t.Errorf("is_demo = %v, want %v", *frame.IsDemo, wantDemo)
	}
	if frame.CacheHit == nil {
		t.Fatal("complete event is missing cache_hit")
	}
	if *frame.CacheHit != wantCacheHit {
		t.Errorf("cache_hit = %v, want %v", *frame.CacheHit, wantCacheHit)
	}
	if frame.CreditsUsed == nil {
		t.Fatal("complete event is missing credits_used")
	}
	if *frame.CreditsUsed != wantCredits {
		t.Errorf("credits_used = %d, want %d", *frame.CreditsUsed, wantCredits)
	}
	if frame.CreditsRemaining == nil {
		t.Error("complete event is missing credits_remaining")
	}
	if frame.TimingsMs == nil {
		t.Fatal("complete event is missing timings_ms")
	}
	if frame.TimingsMs.Total < 0 || frame.TimingsMs.Upload < 0 || frame.TimingsMs.Generation < 0 {
		t.Errorf("timings_ms has negative value: %+v", *frame.TimingsMs)
	}
	if frame.ElapsedMs != nil && frame.TimingsMs.Total != *frame.ElapsedMs {
		t.Errorf("timings_ms.total = %d, want elapsed_ms %d", frame.TimingsMs.Total, *frame.ElapsedMs)
	}
}

// assertSSEHeaders checks the exact streaming headers required by the spec.
func assertSSEHeaders(t *testing.T, header http.Header) {
	t.Helper()
	want := map[string]string{
		"Content-Type":      "text/event-stream",
		"Cache-Control":     "no-cache",
		"Connection":        "keep-alive",
		"X-Accel-Buffering": "no",
	}
	for key, wantValue := range want {
		if got := header.Get(key); got != wantValue {
			t.Errorf("header %s = %q, want %q", key, got, wantValue)
		}
	}
}

func writeTestJSON(w http.ResponseWriter, status int, body string) {
	w.Header().Set("Content-Type", "application/json")
	w.WriteHeader(status)
	_, _ = io.WriteString(w, body)
}

// newTestService builds a service with isolated collaborators so tests can
// inspect cache, credits, and stats directly.
func newTestService(cfg Config, opts tryonServiceOptions) (*tryonService, *credits.Guard, *stats.Store, cache.Cache) {
	if opts.guard == nil {
		opts.guard = credits.NewGuard(cfg.CreditBudgetCap)
	}
	if opts.stats == nil {
		opts.stats = stats.New()
	}
	if opts.cache == nil {
		opts.cache = cache.NewMemory(cacheTTL, cacheMaxEntries)
	}
	svc := newTryonService(cfg, opts)
	return svc, opts.guard, opts.stats, opts.cache
}

// newTestRouterDemo wires a demo-mode router around isolated collaborators.
func newTestRouterDemo(t *testing.T, delays *demoDelays) (http.Handler, *credits.Guard, *stats.Store, cache.Cache) {
	t.Helper()
	cfg := testConfig()
	svc, guard, store, c := newTestService(cfg, tryonServiceOptions{demoDelays: delays})
	return newRouterWithService(cfg, svc), guard, store, c
}

func liveTestConfig(baseURL string) Config {
	cfg := testConfig()
	cfg.ClothsAPIKey = testClothsKey
	cfg.ClothsBaseURL = baseURL
	return cfg
}

// waitFor polls cond until it is true or the timeout elapses.
func waitFor(t *testing.T, timeout time.Duration, what string, cond func() bool) {
	t.Helper()
	deadline := time.Now().Add(timeout)
	for time.Now().Before(deadline) {
		if cond() {
			return
		}
		time.Sleep(2 * time.Millisecond)
	}
	t.Fatalf("timed out after %s waiting for %s", timeout, what)
}

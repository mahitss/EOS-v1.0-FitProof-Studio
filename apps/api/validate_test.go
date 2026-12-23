package main

import (
	"bytes"
	"encoding/json"
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"
)

func oversizedImage(prefix []byte) []byte {
	data := make([]byte, maxImageBytes+1)
	copy(data, prefix)
	return data
}

func exactLimitImage(prefix []byte) []byte {
	data := make([]byte, maxImageBytes)
	copy(data, prefix)
	return data
}

// preambleOverLimitBody builds a valid multipart body containing two 4 MB
// images preceded by a 2.5 MB preamble, so the total body is ~10.5 MB and the
// 10 MB whole-request cap is hit while reading the second image.
func preambleOverLimitBody(t *testing.T) ([]byte, string) {
	t.Helper()
	parts := replacePart(validParts(), "person_image", multipartPart{
		name: "person_image", fileName: "person.jpg", contentType: "image/jpeg", data: exactLimitImage(personJPEG),
	})
	parts = replacePart(parts, "garment_image", multipartPart{
		name: "garment_image", fileName: "garment.png", contentType: "image/png", data: exactLimitImage(garmentPNG),
	})
	body, contentType := buildMultipartBody(t, parts)
	if len(body) > maxTotalBodyBytes {
		t.Fatalf("two 4 MB images unexpectedly exceed the 10 MB total cap (%d bytes)", len(body))
	}
	// The preamble is a sequence of short CRLF-terminated lines so the
	// multipart reader's bufio line scanner never reports a buffer overflow.
	line := []byte(strings.Repeat("p", 1023) + "\r\n")
	repeat := (5<<19)/len(line) + 1 // ~2.5 MB
	preamble := bytes.Repeat(line, repeat)
	combined := make([]byte, 0, len(preamble)+len(body))
	combined = append(combined, preamble...)
	combined = append(combined, body...)
	return combined, contentType
}

func TestStreamValidationErrors(t *testing.T) {
	router, guard, store, _ := newTestRouterDemo(t, zeroDemoDelays())

	title120 := strings.Repeat("é", 120)

	tests := []struct {
		name       string
		build      func(t *testing.T) *http.Request
		wantStatus int
		wantCode   string
	}{
		{
			name: "non-multipart content type",
			build: func(t *testing.T) *http.Request {
				return newRawStreamRequest(t, []byte(`{"garment_title":"Linen Summer Dress"}`), "application/json")
			},
			wantStatus: http.StatusUnsupportedMediaType,
			wantCode:   codeUnsupportedMediaType,
		},
		{
			name: "missing content type",
			build: func(t *testing.T) *http.Request {
				return newRawStreamRequest(t, []byte("anything"), "")
			},
			wantStatus: http.StatusUnsupportedMediaType,
			wantCode:   codeUnsupportedMediaType,
		},
		{
			name: "malformed multipart body",
			build: func(t *testing.T) *http.Request {
				return newRawStreamRequest(t, []byte("this is not a multipart body"), "multipart/form-data; boundary=doesnotexist")
			},
			wantStatus: http.StatusBadRequest,
			wantCode:   codeInvalidMultipart,
		},
		{
			name: "missing person image",
			build: func(t *testing.T) *http.Request {
				return newStreamRequest(t, withoutPart(validParts(), "person_image"))
			},
			wantStatus: http.StatusBadRequest,
			wantCode:   codeMissingField,
		},
		{
			name: "missing garment image",
			build: func(t *testing.T) *http.Request {
				return newStreamRequest(t, withoutPart(validParts(), "garment_image"))
			},
			wantStatus: http.StatusBadRequest,
			wantCode:   codeMissingField,
		},
		{
			name: "missing garment title",
			build: func(t *testing.T) *http.Request {
				return newStreamRequest(t, withoutPart(validParts(), "garment_title"))
			},
			wantStatus: http.StatusBadRequest,
			wantCode:   codeMissingField,
		},
		{
			name: "missing consent",
			build: func(t *testing.T) *http.Request {
				return newStreamRequest(t, withoutPart(validParts(), "consent"))
			},
			wantStatus: http.StatusBadRequest,
			wantCode:   codeConsentRequired,
		},
		{
			name: "consent false",
			build: func(t *testing.T) *http.Request {
				return newStreamRequest(t, replacePart(validParts(), "consent", multipartPart{name: "consent", value: "false"}))
			},
			wantStatus: http.StatusBadRequest,
			wantCode:   codeConsentRequired,
		},
		{
			name: "consent uppercase TRUE",
			build: func(t *testing.T) *http.Request {
				return newStreamRequest(t, replacePart(validParts(), "consent", multipartPart{name: "consent", value: "TRUE"}))
			},
			wantStatus: http.StatusBadRequest,
			wantCode:   codeConsentRequired,
		},
		{
			name: "consent numeric 1",
			build: func(t *testing.T) *http.Request {
				return newStreamRequest(t, replacePart(validParts(), "consent", multipartPart{name: "consent", value: "1"}))
			},
			wantStatus: http.StatusBadRequest,
			wantCode:   codeConsentRequired,
		},
		{
			name: "consent with surrounding spaces",
			build: func(t *testing.T) *http.Request {
				return newStreamRequest(t, replacePart(validParts(), "consent", multipartPart{name: "consent", value: " true "}))
			},
			wantStatus: http.StatusBadRequest,
			wantCode:   codeConsentRequired,
		},
		{
			name: "title too short after trim",
			build: func(t *testing.T) *http.Request {
				return newStreamRequest(t, replacePart(validParts(), "garment_title", multipartPart{name: "garment_title", value: "  ab  "}))
			},
			wantStatus: http.StatusBadRequest,
			wantCode:   codeInvalidTitle,
		},
		{
			name: "title only whitespace",
			build: func(t *testing.T) *http.Request {
				return newStreamRequest(t, replacePart(validParts(), "garment_title", multipartPart{name: "garment_title", value: "   \t  "}))
			},
			wantStatus: http.StatusBadRequest,
			wantCode:   codeInvalidTitle,
		},
		{
			name: "title 121 runes",
			build: func(t *testing.T) *http.Request {
				return newStreamRequest(t, replacePart(validParts(), "garment_title", multipartPart{name: "garment_title", value: title120 + "é"}))
			},
			wantStatus: http.StatusBadRequest,
			wantCode:   codeInvalidTitle,
		},
		{
			name: "title with newline",
			build: func(t *testing.T) *http.Request {
				return newStreamRequest(t, replacePart(validParts(), "garment_title", multipartPart{name: "garment_title", value: "Linen\nSummer Dress"}))
			},
			wantStatus: http.StatusBadRequest,
			wantCode:   codeInvalidTitle,
		},
		{
			name: "title with invalid UTF-8",
			build: func(t *testing.T) *http.Request {
				value := string([]byte{0xff, 0xfe, 'a', 'b', 'c', 'd'})
				return newStreamRequest(t, replacePart(validParts(), "garment_title", multipartPart{name: "garment_title", value: value}))
			},
			wantStatus: http.StatusBadRequest,
			wantCode:   codeInvalidTitle,
		},
		{
			name: "title field too large",
			build: func(t *testing.T) *http.Request {
				return newStreamRequest(t, replacePart(validParts(), "garment_title", multipartPart{name: "garment_title", value: strings.Repeat("a", maxFormFieldBytes+1)}))
			},
			wantStatus: http.StatusBadRequest,
			wantCode:   codeFieldTooLarge,
		},
		{
			name: "preflight negative",
			build: func(t *testing.T) *http.Request {
				return newStreamRequest(t, append(validParts(), multipartPart{name: "client_preflight_ms", value: "-1"}))
			},
			wantStatus: http.StatusBadRequest,
			wantCode:   codeInvalidPreflight,
		},
		{
			name: "preflight fractional",
			build: func(t *testing.T) *http.Request {
				return newStreamRequest(t, append(validParts(), multipartPart{name: "client_preflight_ms", value: "12.5"}))
			},
			wantStatus: http.StatusBadRequest,
			wantCode:   codeInvalidPreflight,
		},
		{
			name: "preflight non-numeric",
			build: func(t *testing.T) *http.Request {
				return newStreamRequest(t, append(validParts(), multipartPart{name: "client_preflight_ms", value: "fast"}))
			},
			wantStatus: http.StatusBadRequest,
			wantCode:   codeInvalidPreflight,
		},
		{
			name: "preflight empty",
			build: func(t *testing.T) *http.Request {
				return newStreamRequest(t, append(validParts(), multipartPart{name: "client_preflight_ms", value: ""}))
			},
			wantStatus: http.StatusBadRequest,
			wantCode:   codeInvalidPreflight,
		},
		{
			name: "preflight overflow",
			build: func(t *testing.T) *http.Request {
				return newStreamRequest(t, append(validParts(), multipartPart{name: "client_preflight_ms", value: "99999999999999999999999"}))
			},
			wantStatus: http.StatusBadRequest,
			wantCode:   codeInvalidPreflight,
		},
		{
			name: "duplicate title",
			build: func(t *testing.T) *http.Request {
				return newStreamRequest(t, append(validParts(), multipartPart{name: "garment_title", value: "Another Title"}))
			},
			wantStatus: http.StatusBadRequest,
			wantCode:   codeDuplicateField,
		},
		{
			name: "duplicate consent",
			build: func(t *testing.T) *http.Request {
				return newStreamRequest(t, append(validParts(), multipartPart{name: "consent", value: "true"}))
			},
			wantStatus: http.StatusBadRequest,
			wantCode:   codeDuplicateField,
		},
		{
			name: "duplicate person image",
			build: func(t *testing.T) *http.Request {
				return newStreamRequest(t, append(validParts(), multipartPart{name: "person_image", fileName: "again.jpg", contentType: "image/jpeg", data: personJPEG}))
			},
			wantStatus: http.StatusBadRequest,
			wantCode:   codeDuplicateField,
		},
		{
			name: "unknown text field",
			build: func(t *testing.T) *http.Request {
				return newStreamRequest(t, append(validParts(), multipartPart{name: "extra", value: "surprise"}))
			},
			wantStatus: http.StatusBadRequest,
			wantCode:   codeUnknownField,
		},
		{
			name: "unknown file field",
			build: func(t *testing.T) *http.Request {
				return newStreamRequest(t, append(validParts(), multipartPart{name: "hack", fileName: "hack.png", contentType: "image/png", data: garmentPNG}))
			},
			wantStatus: http.StatusBadRequest,
			wantCode:   codeUnknownField,
		},
		{
			name: "image field without filename",
			build: func(t *testing.T) *http.Request {
				return newStreamRequest(t, replacePart(validParts(), "person_image", multipartPart{name: "person_image", value: "not a file upload"}))
			},
			wantStatus: http.StatusBadRequest,
			wantCode:   codeInvalidImage,
		},
		{
			name: "empty person image",
			build: func(t *testing.T) *http.Request {
				return newStreamRequest(t, replacePart(validParts(), "person_image", multipartPart{name: "person_image", fileName: "person.jpg", contentType: "image/jpeg", data: nil}))
			},
			wantStatus: http.StatusBadRequest,
			wantCode:   codeInvalidImage,
		},
		{
			name: "text bytes with jpg filename and image/jpeg header",
			build: func(t *testing.T) *http.Request {
				return newStreamRequest(t, replacePart(validParts(), "garment_image", multipartPart{name: "garment_image", fileName: "garment.jpg", contentType: "image/jpeg", data: plainBytes}))
			},
			wantStatus: http.StatusUnsupportedMediaType,
			wantCode:   codeUnsupportedImageType,
		},
		{
			name: "gif bytes disguised as jpeg",
			build: func(t *testing.T) *http.Request {
				return newStreamRequest(t, replacePart(validParts(), "person_image", multipartPart{name: "person_image", fileName: "person.jpg", contentType: "image/jpeg", data: gifBytes}))
			},
			wantStatus: http.StatusUnsupportedMediaType,
			wantCode:   codeUnsupportedImageType,
		},
		{
			name: "pdf bytes disguised as png",
			build: func(t *testing.T) *http.Request {
				return newStreamRequest(t, replacePart(validParts(), "garment_image", multipartPart{name: "garment_image", fileName: "garment.png", contentType: "image/png", data: []byte("%PDF-1.7 not an image")}))
			},
			wantStatus: http.StatusUnsupportedMediaType,
			wantCode:   codeUnsupportedImageType,
		},
		{
			name: "svg markup disguised as png",
			build: func(t *testing.T) *http.Request {
				return newStreamRequest(t, replacePart(validParts(), "garment_image", multipartPart{name: "garment_image", fileName: "garment.png", contentType: "image/png", data: []byte(`<svg xmlns="http://www.w3.org/2000/svg"></svg>`)}))
			},
			wantStatus: http.StatusUnsupportedMediaType,
			wantCode:   codeUnsupportedImageType,
		},
		{
			name: "person image over 4 MB",
			build: func(t *testing.T) *http.Request {
				return newStreamRequest(t, replacePart(validParts(), "person_image", multipartPart{name: "person_image", fileName: "person.jpg", contentType: "image/jpeg", data: oversizedImage(personJPEG)}))
			},
			wantStatus: http.StatusRequestEntityTooLarge,
			wantCode:   codeImageTooLarge,
		},
		{
			name: "garment image over 4 MB",
			build: func(t *testing.T) *http.Request {
				return newStreamRequest(t, replacePart(validParts(), "garment_image", multipartPart{name: "garment_image", fileName: "garment.png", contentType: "image/png", data: oversizedImage(garmentPNG)}))
			},
			wantStatus: http.StatusRequestEntityTooLarge,
			wantCode:   codeImageTooLarge,
		},
		{
			name: "total body over 10 MB",
			build: func(t *testing.T) *http.Request {
				body, contentType := preambleOverLimitBody(t)
				return newRawStreamRequest(t, body, contentType)
			},
			wantStatus: http.StatusRequestEntityTooLarge,
			wantCode:   codePayloadTooLarge,
		},
	}

	for _, tt := range tests {
		t.Run(tt.name, func(t *testing.T) {
			req := tt.build(t)
			rec := httptest.NewRecorder()
			router.ServeHTTP(rec, req)

			if rec.Code != tt.wantStatus {
				t.Fatalf("status = %d, want %d (body: %s)", rec.Code, tt.wantStatus, rec.Body.String())
			}

			// A failure before SSE begins must be typed JSON, never an event stream.
			if ct := rec.Header().Get("Content-Type"); ct != "application/json; charset=utf-8" {
				t.Errorf("Content-Type = %q, want application/json; charset=utf-8", ct)
			}
			if got := rec.Header().Get("Cache-Control"); got != "no-store" {
				t.Errorf("Cache-Control = %q, want no-store", got)
			}
			if got := rec.Header().Get("X-Accel-Buffering"); got != "" {
				t.Errorf("X-Accel-Buffering = %q, want empty for a JSON error", got)
			}

			bodyBytes := rec.Body.Bytes()
			if bytes.Contains(bodyBytes, []byte("data:")) {
				t.Errorf("error response looks like SSE: %q", bodyBytes)
			}
			var raw map[string]any
			if err := json.Unmarshal(bodyBytes, &raw); err != nil {
				t.Fatalf("error body is not JSON: %v (%q)", err, bodyBytes)
			}
			if len(raw) != 2 {
				t.Errorf("error body has %d fields (%v), want exactly error and code", len(raw), raw)
			}
			if msg, ok := raw["error"].(string); !ok || strings.TrimSpace(msg) == "" {
				t.Errorf("error field = %v, want non-empty string", raw["error"])
			}
			if got, _ := raw["code"].(string); got != tt.wantCode {
				t.Errorf("code = %q, want %q (body: %s)", got, tt.wantCode, bodyBytes)
			}
		})
	}

	// Rejected requests never enter the pipeline (no credits, no stats).
	if used, remaining, _ := guard.Snapshot(); used != 0 || remaining != testConfig().CreditBudgetCap {
		t.Errorf("credits used/remaining after validation errors = %d/%d, want 0/%d", used, remaining, testConfig().CreditBudgetCap)
	}
	if snap := store.Snapshot(); snap.TotalRequests != 0 || snap.CacheHits != 0 || snap.DemoRuns != 0 || snap.LiveRuns != 0 {
		t.Errorf("stats after validation errors = %+v, want all counts zero", snap)
	}
}

func TestStreamAcceptsBoundaryValidInputs(t *testing.T) {
	tests := []struct {
		name  string
		parts func() []multipartPart
	}{
		{
			name: "title exactly 3 runes",
			parts: func() []multipartPart {
				return replacePart(validParts(), "garment_title", multipartPart{name: "garment_title", value: "Hat"})
			},
		},
		{
			name: "title exactly 120 multibyte runes with surrounding whitespace",
			parts: func() []multipartPart {
				return replacePart(validParts(), "garment_title", multipartPart{name: "garment_title", value: "   " + strings.Repeat("é", 120) + "   "})
			},
		},
		{
			name: "preflight zero",
			parts: func() []multipartPart {
				return append(validParts(), multipartPart{name: "client_preflight_ms", value: "0"})
			},
		},
		{
			name: "images exactly at the 4 MB limit",
			parts: func() []multipartPart {
				out := replacePart(validParts(), "person_image", multipartPart{name: "person_image", fileName: "person.jpg", contentType: "image/jpeg", data: exactLimitImage(personJPEG)})
				return replacePart(out, "garment_image", multipartPart{name: "garment_image", fileName: "garment.png", contentType: "image/png", data: exactLimitImage(garmentPNG)})
			},
		},
		{
			name: "jpeg and png swapped between fields",
			parts: func() []multipartPart {
				out := replacePart(validParts(), "person_image", multipartPart{name: "person_image", fileName: "person.png", contentType: "image/png", data: otherJPEG})
				return replacePart(out, "garment_image", multipartPart{name: "garment_image", fileName: "garment.jpg", contentType: "image/jpeg", data: garmentPNG})
			},
		},
	}

	for _, tt := range tests {
		t.Run(tt.name, func(t *testing.T) {
			router, guard, store, _ := newTestRouterDemo(t, zeroDemoDelays())
			rec := httptest.NewRecorder()
			router.ServeHTTP(rec, newStreamRequest(t, tt.parts()))

			if rec.Code != http.StatusOK {
				t.Fatalf("status = %d, want 200 (body: %s)", rec.Code, rec.Body.String())
			}
			assertSSEHeaders(t, rec.Header())
			frames := parseSSE(t, rec.Body.Bytes())
			assertStages(t, frames, "validated", "cache_check", "uploading", "queued", "polling", "complete")
			assertComplete(t, frames[len(frames)-1], true, false, 1)

			if used, remaining, _ := guard.Snapshot(); used != 1 || remaining != testConfig().CreditBudgetCap-1 {
				t.Errorf("credits used/remaining = %d/%d, want 1/%d", used, remaining, testConfig().CreditBudgetCap-1)
			}
			if snap := store.Snapshot(); snap.TotalRequests != 1 || snap.DemoRuns != 1 {
				t.Errorf("stats total/demo = %d/%d, want 1/1", snap.TotalRequests, snap.DemoRuns)
			}
		})
	}
}

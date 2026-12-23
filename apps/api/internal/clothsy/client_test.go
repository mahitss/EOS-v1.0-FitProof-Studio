package clothsy

import (
	"context"
	"encoding/json"
	"errors"
	"io"
	"net/http"
	"net/http/httptest"
	"strings"
	"sync/atomic"
	"testing"
	"time"
)

const testAPIKey = "test-only-not-a-real-key-123"

func newTestClient(t *testing.T, handler http.HandlerFunc, pollInterval, pollTimeout time.Duration) *Client {
	t.Helper()
	server := httptest.NewServer(handler)
	t.Cleanup(server.Close)
	return New(Options{
		BaseURL:      server.URL + "/api/v1",
		APIKey:       testAPIKey,
		HTTPClient:   server.Client(),
		PollInterval: pollInterval,
		PollTimeout:  pollTimeout,
	})
}

func writeJSON(w http.ResponseWriter, status int, body string) {
	w.Header().Set("Content-Type", "application/json")
	w.WriteHeader(status)
	_, _ = io.WriteString(w, body)
}

func asAPIError(t *testing.T, err error) *APIError {
	t.Helper()
	if err == nil {
		t.Fatal("expected an error, got nil")
	}
	var apiErr *APIError
	if !errors.As(err, &apiErr) {
		t.Fatalf("error type = %T (%v), want *APIError", err, err)
	}
	if strings.Contains(strings.ToLower(apiErr.Error()), strings.ToLower(testAPIKey)) {
		t.Fatalf("APIError leaks the API key: %q", apiErr.Error())
	}
	return apiErr
}

func TestNewDefaults(t *testing.T) {
	client := New(Options{})
	if client.PollInterval() != 2*time.Second {
		t.Errorf("PollInterval() = %s, want 2s", client.PollInterval())
	}
	if client.PollTimeout() != 60*time.Second {
		t.Errorf("PollTimeout() = %s, want 60s", client.PollTimeout())
	}
	if client.httpClient.Timeout != 30*time.Second {
		t.Errorf("default HTTP timeout = %s, want 30s", client.httpClient.Timeout)
	}
}

func TestUploadImageSendsMultipartAndAuth(t *testing.T) {
	payload := []byte("fake-jpeg-bytes-for-upload-test")

	client := newTestClient(t, func(w http.ResponseWriter, r *http.Request) {
		if r.Method != http.MethodPost || r.URL.Path != "/api/v1/images" {
			t.Errorf("request = %s %s, want POST /api/v1/images", r.Method, r.URL.Path)
		}
		if got := r.Header.Get("Authorization"); got != "Bearer "+testAPIKey {
			t.Errorf("Authorization = %q, want Bearer test key", got)
		}
		if got := r.Header.Get("Accept"); got != "application/json" {
			t.Errorf("Accept = %q, want application/json", got)
		}

		file, header, err := r.FormFile("file")
		if err != nil {
			t.Errorf("FormFile(file) error = %v", err)
			writeJSON(w, http.StatusBadRequest, `{"error":"missing file","code":"BAD_REQUEST"}`)
			return
		}
		defer file.Close()
		gotBytes, _ := io.ReadAll(file)
		if string(gotBytes) != string(payload) {
			t.Errorf("uploaded bytes = %q, want original payload", gotBytes)
		}
		if header.Filename != "person.jpg" {
			t.Errorf("uploaded filename = %q, want person.jpg", header.Filename)
		}
		if got := header.Header.Get("Content-Type"); got != "image/jpeg" {
			t.Errorf("uploaded content type = %q, want image/jpeg", got)
		}

		writeJSON(w, http.StatusCreated, `{"id":"img_person_1","expiresAt":"2026-12-24T00:00:00.000Z"}`)
	}, time.Millisecond, time.Second)

	id, err := client.UploadImage(context.Background(), "person.jpg", "image/jpeg", payload)
	if err != nil {
		t.Fatalf("UploadImage() error = %v", err)
	}
	if id != "img_person_1" {
		t.Errorf("UploadImage() id = %q, want img_person_1", id)
	}
}

func TestUploadImageUpstreamErrors(t *testing.T) {
	tests := []struct {
		name        string
		status      int
		body        string
		wantStatus  int
		wantCode    string
		wantMessage string
		notContains string
	}{
		{
			name:        "typed upstream error",
			status:      http.StatusRequestEntityTooLarge,
			body:        `{"error":"The file is larger than 4 MB.","code":"IMAGE_TOO_LARGE"}`,
			wantStatus:  413,
			wantCode:    "IMAGE_TOO_LARGE",
			wantMessage: "The file is larger than 4 MB.",
		},
		{
			name:        "upstream echoes API key in message",
			status:      http.StatusUnauthorized,
			body:        `{"error":"Key ` + testAPIKey + ` is revoked","code":"INVALID_API_KEY"}`,
			wantStatus:  401,
			wantCode:    "INVALID_API_KEY",
			wantMessage: "Key [redacted] is revoked",
			notContains: testAPIKey,
		},
		{
			name:        "non-JSON error body is not echoed",
			status:      http.StatusBadGateway,
			body:        `<html>bad gateway secret-ish</html>`,
			wantStatus:  502,
			wantCode:    CodeUpstreamError,
			wantMessage: "Clothsy returned HTTP 502.",
			notContains: "secret-ish",
		},
		{
			name:        "non-conforming code falls back",
			status:      http.StatusTeapot,
			body:        `{"error":"odd","code":"bad code!"}`,
			wantStatus:  418,
			wantCode:    CodeUpstreamError,
			wantMessage: "odd",
		},
		{
			name:        "empty error body gets generic message",
			status:      http.StatusServiceUnavailable,
			body:        ``,
			wantStatus:  503,
			wantCode:    CodeUpstreamError,
			wantMessage: "Clothsy returned HTTP 503.",
		},
	}

	for _, tt := range tests {
		t.Run(tt.name, func(t *testing.T) {
			client := newTestClient(t, func(w http.ResponseWriter, r *http.Request) {
				w.WriteHeader(tt.status)
				_, _ = io.WriteString(w, tt.body)
			}, time.Millisecond, time.Second)

			_, err := client.UploadImage(context.Background(), "person.jpg", "image/jpeg", []byte("data"))
			apiErr := asAPIError(t, err)
			if apiErr.Status != tt.wantStatus {
				t.Errorf("Status = %d, want %d", apiErr.Status, tt.wantStatus)
			}
			if apiErr.Code != tt.wantCode {
				t.Errorf("Code = %q, want %q", apiErr.Code, tt.wantCode)
			}
			if apiErr.Message != tt.wantMessage {
				t.Errorf("Message = %q, want %q", apiErr.Message, tt.wantMessage)
			}
			if tt.notContains != "" && strings.Contains(err.Error(), tt.notContains) {
				t.Errorf("error %q must not contain %q", err.Error(), tt.notContains)
			}
		})
	}
}

func TestUploadImageBadSuccessResponses(t *testing.T) {
	responses := []struct {
		name string
		body string
	}{
		{name: "missing id", body: `{}`},
		{name: "blank id", body: `{"id":"   "}`},
		{name: "invalid json", body: `not-json`},
	}
	for _, tt := range responses {
		t.Run(tt.name, func(t *testing.T) {
			client := newTestClient(t, func(w http.ResponseWriter, r *http.Request) {
				writeJSON(w, http.StatusCreated, tt.body)
			}, time.Millisecond, time.Second)

			_, err := client.UploadImage(context.Background(), "person.png", "image/png", []byte("data"))
			apiErr := asAPIError(t, err)
			if apiErr.Code != CodeUpstreamBadResponse {
				t.Errorf("Code = %q, want %q", apiErr.Code, CodeUpstreamBadResponse)
			}
		})
	}
}

func TestUploadImageTransportErrors(t *testing.T) {
	t.Run("unreachable", func(t *testing.T) {
		server := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {}))
		baseURL := server.URL
		server.Close()
		client := New(Options{BaseURL: baseURL, APIKey: testAPIKey})

		_, err := client.UploadImage(context.Background(), "person.jpg", "image/jpeg", []byte("data"))
		apiErr := asAPIError(t, err)
		if apiErr.Code != CodeUpstreamUnreachable || apiErr.Status != 0 {
			t.Errorf("error = %+v, want %s with status 0", apiErr, CodeUpstreamUnreachable)
		}
	})

	t.Run("client timeout", func(t *testing.T) {
		release := make(chan struct{})
		server := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
			select {
			case <-r.Context().Done():
			case <-release:
			}
		}))
		t.Cleanup(server.Close)
		t.Cleanup(func() { close(release) })
		client := New(Options{
			BaseURL:    server.URL,
			APIKey:     testAPIKey,
			HTTPClient: &http.Client{Timeout: 25 * time.Millisecond},
		})

		_, err := client.UploadImage(context.Background(), "person.jpg", "image/jpeg", []byte("data"))
		apiErr := asAPIError(t, err)
		if apiErr.Code != CodeUpstreamTimeout || apiErr.Status != http.StatusGatewayTimeout {
			t.Errorf("error = %+v, want %s with status 504", apiErr, CodeUpstreamTimeout)
		}
	})

	t.Run("caller context canceled", func(t *testing.T) {
		// The server only notices a disconnected client once the handler
		// returns or reads, so release the handler explicitly after the test
		// body so httptest.Server.Close does not block. Cleanups run LIFO, so
		// close(release) runs before the server.Close registered above.
		release := make(chan struct{})
		client := newTestClient(t, func(w http.ResponseWriter, r *http.Request) {
			select {
			case <-r.Context().Done():
			case <-release:
			}
		}, time.Millisecond, time.Second)
		t.Cleanup(func() { close(release) })

		ctx, cancel := context.WithCancel(context.Background())
		go func() {
			time.Sleep(20 * time.Millisecond)
			cancel()
		}()

		_, err := client.UploadImage(ctx, "person.jpg", "image/jpeg", []byte("data"))
		if !errors.Is(err, context.Canceled) {
			t.Fatalf("error = %v, want context.Canceled", err)
		}
	})
}

func TestCreateTryOnSendsJSONAndIdempotencyKey(t *testing.T) {
	const idemKey = "fp-0123456789abcdef0123456789abcdef"

	client := newTestClient(t, func(w http.ResponseWriter, r *http.Request) {
		if r.Method != http.MethodPost || r.URL.Path != "/api/v1/tryons" {
			t.Errorf("request = %s %s, want POST /api/v1/tryons", r.Method, r.URL.Path)
		}
		if got := r.Header.Get("Authorization"); got != "Bearer "+testAPIKey {
			t.Errorf("Authorization = %q, want Bearer test key", got)
		}
		if got := r.Header.Get("Idempotency-Key"); got != idemKey {
			t.Errorf("Idempotency-Key = %q, want %q", got, idemKey)
		}
		if got := r.Header.Get("Content-Type"); got != "application/json" {
			t.Errorf("Content-Type = %q, want application/json", got)
		}

		var body map[string]any
		if err := json.NewDecoder(r.Body).Decode(&body); err != nil {
			t.Errorf("decode body: %v", err)
		}
		if len(body) != 4 {
			t.Errorf("body has %d fields (%v), want exactly 4", len(body), body)
		}
		if body["personImageId"] != "img_person" {
			t.Errorf("personImageId = %v, want img_person", body["personImageId"])
		}
		if body["garmentImageId"] != "img_garment" {
			t.Errorf("garmentImageId = %v, want img_garment", body["garmentImageId"])
		}
		if body["title"] != "Linen Summer Dress" {
			t.Errorf("title = %v, want Linen Summer Dress", body["title"])
		}
		if consent, ok := body["consent"].(bool); !ok || !consent {
			t.Errorf("consent = %v, want boolean true", body["consent"])
		}

		writeJSON(w, http.StatusAccepted, `{"id":"trn_123","status":"pending","pollUrl":"/api/v1/tryons/trn_123"}`)
	}, time.Millisecond, time.Second)

	job, err := client.CreateTryOn(context.Background(), CreateTryOnRequest{
		PersonImageID:  "img_person",
		GarmentImageID: "img_garment",
		Title:          "Linen Summer Dress",
		IdempotencyKey: idemKey,
	})
	if err != nil {
		t.Fatalf("CreateTryOn() error = %v", err)
	}
	if job.ID != "trn_123" || job.Status != "pending" || job.PollURL != "/api/v1/tryons/trn_123" {
		t.Errorf("job = %+v, want id trn_123 / status pending / pollUrl", job)
	}
}

func TestCreateTryOnErrors(t *testing.T) {
	tests := []struct {
		status   int
		body     string
		wantCode string
	}{
		{status: http.StatusPaymentRequired, body: `{"error":"No credits left.","code":"INSUFFICIENT_CREDITS"}`, wantCode: "INSUFFICIENT_CREDITS"},
		{status: http.StatusBadRequest, body: `{"error":"Idempotency-Key required.","code":"MISSING_IDEMPOTENCY_KEY"}`, wantCode: "MISSING_IDEMPOTENCY_KEY"},
		{status: http.StatusTooManyRequests, body: `{"error":"Slow down.","code":"RATE_LIMITED"}`, wantCode: "RATE_LIMITED"},
		{status: http.StatusForbidden, body: `{"error":"consent wasn't true","code":"CONSENT_REQUIRED"}`, wantCode: "CONSENT_REQUIRED"},
	}
	for _, tt := range tests {
		t.Run(tt.wantCode, func(t *testing.T) {
			client := newTestClient(t, func(w http.ResponseWriter, r *http.Request) {
				w.WriteHeader(tt.status)
				_, _ = io.WriteString(w, tt.body)
			}, time.Millisecond, time.Second)

			_, err := client.CreateTryOn(context.Background(), CreateTryOnRequest{
				PersonImageID:  "a",
				GarmentImageID: "b",
				Title:          "A title",
				IdempotencyKey: "fp-0123456789abcdef",
			})
			apiErr := asAPIError(t, err)
			if apiErr.Code != tt.wantCode || apiErr.Status != tt.status {
				t.Errorf("error = %+v, want code %s status %d", apiErr, tt.wantCode, tt.status)
			}
		})
	}

	t.Run("bad success response", func(t *testing.T) {
		client := newTestClient(t, func(w http.ResponseWriter, r *http.Request) {
			writeJSON(w, http.StatusAccepted, `{"status":"pending"}`)
		}, time.Millisecond, time.Second)

		_, err := client.CreateTryOn(context.Background(), CreateTryOnRequest{IdempotencyKey: "fp-0123456789abcdef"})
		if apiErr := asAPIError(t, err); apiErr.Code != CodeUpstreamBadResponse {
			t.Errorf("Code = %q, want %q", apiErr.Code, CodeUpstreamBadResponse)
		}
	})
}

func TestGetTryOnParsesAndSanitizes(t *testing.T) {
	client := newTestClient(t, func(w http.ResponseWriter, r *http.Request) {
		if r.Method != http.MethodGet || r.URL.Path != "/api/v1/tryons/trn_123" {
			t.Errorf("request = %s %s, want GET /api/v1/tryons/trn_123", r.Method, r.URL.Path)
		}
		if got := r.Header.Get("Authorization"); got != "Bearer "+testAPIKey {
			t.Errorf("Authorization = %q, want Bearer test key", got)
		}
		writeJSON(w, http.StatusOK, `{"id":"trn_123","status":"failed","resultUrl":null,"message":"  Bad\nkey `+testAPIKey+` here  "}`)
	}, time.Millisecond, time.Second)

	status, err := client.GetTryOn(context.Background(), "trn_123")
	if err != nil {
		t.Fatalf("GetTryOn() error = %v", err)
	}
	if status.Status != "failed" || status.ResultURL != nil {
		t.Errorf("status = %+v, want failed with nil resultUrl", status)
	}
	if strings.Contains(status.Message, testAPIKey) {
		t.Errorf("Message leaked API key: %q", status.Message)
	}
	if status.Message != "Bad key [redacted] here" {
		t.Errorf("Message = %q, want sanitized message", status.Message)
	}
}

func TestGetTryOnErrors(t *testing.T) {
	t.Run("upstream error", func(t *testing.T) {
		client := newTestClient(t, func(w http.ResponseWriter, r *http.Request) {
			writeJSON(w, http.StatusNotFound, `{"error":"No try-on with that id.","code":"NOT_FOUND"}`)
		}, time.Millisecond, time.Second)

		_, err := client.GetTryOn(context.Background(), "missing")
		apiErr := asAPIError(t, err)
		if apiErr.Code != "NOT_FOUND" || apiErr.Status != http.StatusNotFound {
			t.Errorf("error = %+v, want NOT_FOUND 404", apiErr)
		}
	})

	t.Run("invalid json", func(t *testing.T) {
		client := newTestClient(t, func(w http.ResponseWriter, r *http.Request) {
			writeJSON(w, http.StatusOK, `{`)
		}, time.Millisecond, time.Second)

		_, err := client.GetTryOn(context.Background(), "trn_1")
		if apiErr := asAPIError(t, err); apiErr.Code != CodeUpstreamBadResponse {
			t.Errorf("Code = %q, want %q", apiErr.Code, CodeUpstreamBadResponse)
		}
	})

	t.Run("path id is escaped", func(t *testing.T) {
		var gotPath string
		client := newTestClient(t, func(w http.ResponseWriter, r *http.Request) {
			gotPath = r.URL.EscapedPath()
			writeJSON(w, http.StatusOK, `{"id":"x","status":"pending","resultUrl":null}`)
		}, time.Millisecond, time.Second)

		if _, err := client.GetTryOn(context.Background(), "a/b c"); err != nil {
			t.Fatalf("GetTryOn() error = %v", err)
		}
		if wantPath := "/api/v1/tryons/a%2Fb%20c"; gotPath != wantPath {
			t.Errorf("escaped path = %q, want %q", gotPath, wantPath)
		}
	})
}

func TestPollTryOnPendingThenSuccess(t *testing.T) {
	var polls atomic.Int32
	server := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		if r.URL.Path != "/api/v1/tryons/trn_123" {
			t.Errorf("path = %q, want /api/v1/tryons/trn_123", r.URL.Path)
		}
		switch polls.Add(1) {
		case 1, 2:
			writeJSON(w, http.StatusOK, `{"id":"trn_123","status":"pending","resultUrl":null}`)
		default:
			writeJSON(w, http.StatusOK, `{"id":"trn_123","status":"success","resultUrl":"https://cdn.example/out.jpg"}`)
		}
	}))
	t.Cleanup(server.Close)

	client := New(Options{
		BaseURL:      server.URL + "/api/v1",
		APIKey:       testAPIKey,
		HTTPClient:   server.Client(),
		PollInterval: 5 * time.Millisecond,
		PollTimeout:  500 * time.Millisecond,
	})

	var observed []string
	status, err := client.PollTryOn(context.Background(), "trn_123", func(update TryOnStatus) {
		observed = append(observed, update.Status)
	})
	if err != nil {
		t.Fatalf("PollTryOn() error = %v", err)
	}
	if status.Status != "success" || status.ResultURL == nil || *status.ResultURL != "https://cdn.example/out.jpg" {
		t.Errorf("status = %+v, want success with result URL", status)
	}
	wantObserved := []string{"pending", "pending", "success"}
	if strings.Join(observed, ",") != strings.Join(wantObserved, ",") {
		t.Errorf("observed statuses = %v, want %v", observed, wantObserved)
	}
	if got := polls.Load(); got != 3 {
		t.Errorf("poll count = %d, want 3", got)
	}
}

func TestPollTryOnFailed(t *testing.T) {
	client := newTestClient(t, func(w http.ResponseWriter, r *http.Request) {
		writeJSON(w, http.StatusOK, `{"id":"trn_123","status":"failed","resultUrl":null,"message":"That try-on did not finish. Your credit has been returned."}`)
	}, 2*time.Millisecond, 500*time.Millisecond)

	_, err := client.PollTryOn(context.Background(), "trn_123", nil)
	apiErr := asAPIError(t, err)
	if apiErr.Code != CodeTryOnFailed || apiErr.Status != http.StatusOK {
		t.Errorf("error = %+v, want %s with status 200", apiErr, CodeTryOnFailed)
	}
	if !strings.Contains(apiErr.Message, "credit has been returned") {
		t.Errorf("Message = %q, want upstream explanation", apiErr.Message)
	}
}

func TestPollTryOnFailedWithoutMessage(t *testing.T) {
	client := newTestClient(t, func(w http.ResponseWriter, r *http.Request) {
		writeJSON(w, http.StatusOK, `{"id":"trn_123","status":"failed","resultUrl":null}`)
	}, 2*time.Millisecond, 500*time.Millisecond)

	_, err := client.PollTryOn(context.Background(), "trn_123", nil)
	apiErr := asAPIError(t, err)
	if apiErr.Code != CodeTryOnFailed || apiErr.Message == "" {
		t.Errorf("error = %+v, want %s with a default message", apiErr, CodeTryOnFailed)
	}
}

func TestPollTryOnTimeout(t *testing.T) {
	var polls atomic.Int32
	client := newTestClient(t, func(w http.ResponseWriter, r *http.Request) {
		polls.Add(1)
		writeJSON(w, http.StatusOK, `{"id":"trn_123","status":"pending","resultUrl":null}`)
	}, 5*time.Millisecond, 35*time.Millisecond)

	started := time.Now()
	_, err := client.PollTryOn(context.Background(), "trn_123", nil)
	apiErr := asAPIError(t, err)
	if apiErr.Code != CodeTryOnTimeout || apiErr.Status != http.StatusGatewayTimeout {
		t.Errorf("error = %+v, want %s with status 504", apiErr, CodeTryOnTimeout)
	}
	if !strings.Contains(apiErr.Message, "35ms") {
		t.Errorf("Message = %q, want it to mention the timeout", apiErr.Message)
	}
	if elapsed := time.Since(started); elapsed > 2*time.Second {
		t.Errorf("PollTryOn took %s, timeout should stop promptly", elapsed)
	}
	if polls.Load() < 2 {
		t.Errorf("polls = %d, want at least 2 before timeout", polls.Load())
	}
}

func TestPollTryOnRespectsParentCancellation(t *testing.T) {
	client := newTestClient(t, func(w http.ResponseWriter, r *http.Request) {
		writeJSON(w, http.StatusOK, `{"id":"trn_123","status":"pending","resultUrl":null}`)
	}, 10*time.Millisecond, 5*time.Second)

	ctx, cancel := context.WithCancel(context.Background())
	go func() {
		time.Sleep(25 * time.Millisecond)
		cancel()
	}()

	_, err := client.PollTryOn(ctx, "trn_123", nil)
	if !errors.Is(err, context.Canceled) {
		t.Fatalf("error = %v, want context.Canceled", err)
	}
}

func TestPollTryOnRejectsUnsafeOrMissingResultURL(t *testing.T) {
	tests := []struct {
		name string
		body string
	}{
		{name: "null resultUrl", body: `{"id":"trn_1","status":"success","resultUrl":null}`},
		{name: "missing resultUrl", body: `{"id":"trn_1","status":"success"}`},
		{name: "empty resultUrl", body: `{"id":"trn_1","status":"success","resultUrl":"  "}`},
		{name: "javascript scheme", body: `{"id":"trn_1","status":"success","resultUrl":"javascript:alert(1)"}`},
		{name: "data scheme", body: `{"id":"trn_1","status":"success","resultUrl":"data:image/png;base64,AAAA"}`},
		{name: "relative url", body: `{"id":"trn_1","status":"success","resultUrl":"/results/1.jpg"}`},
	}
	for _, tt := range tests {
		t.Run(tt.name, func(t *testing.T) {
			client := newTestClient(t, func(w http.ResponseWriter, r *http.Request) {
				writeJSON(w, http.StatusOK, tt.body)
			}, time.Millisecond, 500*time.Millisecond)

			_, err := client.PollTryOn(context.Background(), "trn_1", nil)
			apiErr := asAPIError(t, err)
			if apiErr.Code != CodeUpstreamBadResponse {
				t.Errorf("Code = %q, want %q", apiErr.Code, CodeUpstreamBadResponse)
			}
		})
	}
}

func TestPollTryOnUnexpectedStatusAndUpstreamError(t *testing.T) {
	t.Run("unknown status", func(t *testing.T) {
		client := newTestClient(t, func(w http.ResponseWriter, r *http.Request) {
			writeJSON(w, http.StatusOK, `{"id":"trn_1","status":"exploded","resultUrl":null}`)
		}, time.Millisecond, 500*time.Millisecond)

		_, err := client.PollTryOn(context.Background(), "trn_1", nil)
		if apiErr := asAPIError(t, err); apiErr.Code != CodeUpstreamBadResponse {
			t.Errorf("Code = %q, want %q", apiErr.Code, CodeUpstreamBadResponse)
		}
	})

	t.Run("poll returns 503", func(t *testing.T) {
		client := newTestClient(t, func(w http.ResponseWriter, r *http.Request) {
			writeJSON(w, http.StatusServiceUnavailable, `{"error":"Try-on is briefly unavailable.","code":"UNAVAILABLE"}`)
		}, time.Millisecond, 500*time.Millisecond)

		_, err := client.PollTryOn(context.Background(), "trn_1", nil)
		apiErr := asAPIError(t, err)
		if apiErr.Code != "UNAVAILABLE" || apiErr.Status != http.StatusServiceUnavailable {
			t.Errorf("error = %+v, want UNAVAILABLE 503", apiErr)
		}
	})
}

func TestSanitizeBoundsAndStripsControlCharacters(t *testing.T) {
	client := New(Options{APIKey: "super-secret-key"})

	got := client.sanitize("  line1\nline2\t\x00\x1b[31m super-secret-key  ")
	if got != "line1 line2 [31m [redacted]" {
		t.Errorf("sanitize() = %q, want control characters stripped and key redacted", got)
	}

	long := client.sanitize(strings.Repeat("a", 400))
	if len([]rune(long)) != maxErrorRunes+3 || !strings.HasSuffix(long, "...") {
		t.Errorf("sanitize(long) length = %d runes, want %d with ellipsis", len([]rune(long)), maxErrorRunes+3)
	}

	if got := client.sanitize("   \n\t "); got != "" {
		t.Errorf("sanitize(whitespace) = %q, want empty", got)
	}
}

func TestNormalizeCode(t *testing.T) {
	tests := map[string]string{
		"INVALID_API_KEY":       "INVALID_API_KEY",
		" RATE_LIMITED ":        "RATE_LIMITED",
		"":                      CodeUpstreamError,
		"lowercase":             CodeUpstreamError,
		"bad code":              CodeUpstreamError,
		"CODE<script>":          CodeUpstreamError,
		strings.Repeat("A", 65): CodeUpstreamError,
	}
	for input, want := range tests {
		if got := normalizeCode(input); got != want {
			t.Errorf("normalizeCode(%q) = %q, want %q", input, got, want)
		}
	}
}

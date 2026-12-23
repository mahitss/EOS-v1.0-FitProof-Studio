package main

import (
	"encoding/json"
	"fmt"
	"io"
	"net/http"
	"net/http/httptest"
	"regexp"
	"strings"
	"sync"
	"testing"
)

var idempotencyKeyPattern = regexp.MustCompile(`^[A-Za-z0-9_-]{8,128}$`)

// mockCloths is a scripted fake of the Clothsy REST API used by live-mode
// pipeline tests. It implements the documented endpoints:
//
//	POST /api/v1/images        (multipart field "file") -> 201 {"id": ...}
//	POST /api/v1/tryons        (JSON + Idempotency-Key) -> 202 {"id","status","pollUrl"}
//	GET  /api/v1/tryons/{id}   -> 200 {"id","status","resultUrl"}
type mockCloths struct {
	t *testing.T

	mu          sync.Mutex
	uploadCount int
	createCount int
	pollCount   int

	uploadedFiles    []string
	idempotencyKeys  []string
	createReqBodies  []map[string]any
	authFailureCount int

	// polling behaviour: the first pollsBeforeSuccess polls return pending.
	pollsBeforeSuccess int
	resultURL          string

	// When gate is non-nil, the first upload closes entered (if non-nil) and
	// then blocks until gate is closed. Lets tests force overlap.
	gate    chan struct{}
	entered chan struct{}

	baseURL    string
	httpClient *http.Client
}

func newMockCloths(t *testing.T) *mockCloths {
	t.Helper()
	mock := &mockCloths{
		t:                  t,
		pollsBeforeSuccess: 1,
		resultURL:          "https://cdn.example/results/out.jpg",
	}
	server := httptest.NewServer(mock)
	t.Cleanup(server.Close)
	mock.baseURL = server.URL + "/api/v1"
	mock.httpClient = server.Client()
	return mock
}

func (m *mockCloths) ServeHTTP(w http.ResponseWriter, r *http.Request) {
	if got := r.Header.Get("Authorization"); got != "Bearer "+testClothsKey {
		m.mu.Lock()
		m.authFailureCount++
		m.mu.Unlock()
		m.t.Errorf("Clothsy request %s %s carried Authorization %q, want Bearer test key", r.Method, r.URL.Path, got)
		writeTestJSON(w, http.StatusUnauthorized, `{"error":"Invalid API key.","code":"INVALID_API_KEY"}`)
		return
	}

	switch {
	case r.Method == http.MethodPost && r.URL.Path == "/api/v1/images":
		m.handleUpload(w, r)
	case r.Method == http.MethodPost && r.URL.Path == "/api/v1/tryons":
		m.handleCreate(w, r)
	case r.Method == http.MethodGet && strings.HasPrefix(r.URL.Path, "/api/v1/tryons/"):
		m.handlePoll(w, r)
	default:
		m.t.Errorf("unexpected Clothsy request %s %s", r.Method, r.URL.Path)
		writeTestJSON(w, http.StatusNotFound, `{"error":"Not found.","code":"NOT_FOUND"}`)
	}
}

func (m *mockCloths) handleUpload(w http.ResponseWriter, r *http.Request) {
	file, header, err := r.FormFile("file")
	if err != nil {
		m.t.Errorf("Clothsy upload missing \"file\" part: %v", err)
		writeTestJSON(w, http.StatusBadRequest, `{"error":"missing file","code":"UNSUPPORTED_IMAGE"}`)
		return
	}
	defer file.Close()
	data, err := io.ReadAll(file)
	if err != nil {
		m.t.Errorf("read uploaded file: %v", err)
		writeTestJSON(w, http.StatusInternalServerError, `{"error":"read failed","code":"INTERNAL_ERROR"}`)
		return
	}

	var (
		id          string
		wantType    string
		wantPayload []byte
	)
	switch {
	case strings.HasPrefix(header.Filename, "person"):
		id, wantType, wantPayload = "img_person_1", "image/jpeg", personJPEG
	case strings.HasPrefix(header.Filename, "garment"):
		id, wantType, wantPayload = "img_garment_1", "image/png", garmentPNG
	default:
		m.t.Errorf("uploaded filename = %q, want person.* or garment.*", header.Filename)
		writeTestJSON(w, http.StatusBadRequest, `{"error":"unexpected file","code":"UNSUPPORTED_IMAGE"}`)
		return
	}
	if got := header.Header.Get("Content-Type"); got != wantType {
		m.t.Errorf("uploaded Content-Type for %s = %q, want %q", header.Filename, got, wantType)
	}
	if string(data) != string(wantPayload) {
		m.t.Errorf("uploaded bytes for %s differ from the validated request bytes", header.Filename)
	}

	m.mu.Lock()
	m.uploadCount++
	index := m.uploadCount
	m.uploadedFiles = append(m.uploadedFiles, header.Filename)
	gate, entered := m.gate, m.entered
	m.mu.Unlock()

	if index == 1 && gate != nil {
		if entered != nil {
			close(entered)
		}
		<-gate
	}

	writeTestJSON(w, http.StatusCreated, fmt.Sprintf(`{"id":%q,"expiresAt":"2026-12-24T00:00:00.000Z"}`, id))
}

func (m *mockCloths) handleCreate(w http.ResponseWriter, r *http.Request) {
	if got := r.Header.Get("Content-Type"); got != "application/json" {
		m.t.Errorf("Clothsy POST /tryons Content-Type = %q, want application/json", got)
	}
	key := r.Header.Get("Idempotency-Key")
	if !idempotencyKeyPattern.MatchString(key) {
		m.t.Errorf("Idempotency-Key = %q, want 8-128 chars of [A-Za-z0-9_-]", key)
		writeTestJSON(w, http.StatusBadRequest, `{"error":"Idempotency-Key required.","code":"MISSING_IDEMPOTENCY_KEY"}`)
		return
	}

	raw, err := io.ReadAll(r.Body)
	if err != nil {
		m.t.Errorf("read try-on create body: %v", err)
	}
	var body map[string]any
	if err := json.Unmarshal(raw, &body); err != nil {
		m.t.Errorf("Clothsy POST /tryons body is not JSON: %v (%q)", err, raw)
		writeTestJSON(w, http.StatusBadRequest, `{"error":"bad json","code":"INVALID_REQUEST"}`)
		return
	}

	m.mu.Lock()
	m.createCount++
	m.idempotencyKeys = append(m.idempotencyKeys, key)
	m.createReqBodies = append(m.createReqBodies, body)
	m.mu.Unlock()

	if len(body) != 4 {
		m.t.Errorf("POST /tryons body has %d fields (%v), want exactly 4", len(body), body)
	}
	if body["personImageId"] != "img_person_1" || body["garmentImageId"] != "img_garment_1" {
		m.t.Errorf("POST /tryons image ids = (%v, %v), want (img_person_1, img_garment_1)", body["personImageId"], body["garmentImageId"])
	}
	if body["title"] != validTitle {
		m.t.Errorf("POST /tryons title = %v, want %q", body["title"], validTitle)
	}
	if consent, ok := body["consent"].(bool); !ok || !consent {
		m.t.Errorf("POST /tryons consent = %v, want boolean true", body["consent"])
	}

	writeTestJSON(w, http.StatusAccepted, `{"id":"trn_job_1","status":"pending","pollUrl":"/api/v1/tryons/trn_job_1"}`)
}

func (m *mockCloths) handlePoll(w http.ResponseWriter, r *http.Request) {
	if r.URL.Path != "/api/v1/tryons/trn_job_1" {
		m.t.Errorf("poll path = %q, want /api/v1/tryons/trn_job_1", r.URL.Path)
		writeTestJSON(w, http.StatusNotFound, `{"error":"No try-on with that id.","code":"NOT_FOUND"}`)
		return
	}

	m.mu.Lock()
	m.pollCount++
	pollIndex := m.pollCount
	threshold := m.pollsBeforeSuccess
	resultURL := m.resultURL
	m.mu.Unlock()

	if pollIndex <= threshold {
		writeTestJSON(w, http.StatusOK, `{"id":"trn_job_1","status":"pending","resultUrl":null}`)
		return
	}
	payload, _ := json.Marshal(map[string]any{
		"id":        "trn_job_1",
		"status":    "success",
		"resultUrl": resultURL,
	})
	w.Header().Set("Content-Type", "application/json")
	w.WriteHeader(http.StatusOK)
	_, _ = w.Write(payload)
}

func (m *mockCloths) counts() (uploads, creates, polls int) {
	m.mu.Lock()
	defer m.mu.Unlock()
	return m.uploadCount, m.createCount, m.pollCount
}

func (m *mockCloths) keysIssued() []string {
	m.mu.Lock()
	defer m.mu.Unlock()
	return append([]string(nil), m.idempotencyKeys...)
}

// Package clothsy implements the server-side REST client for the Clothsy AI
// try-on API (https://clothsyai.fabricvton.com/docs/api).
//
// Security rules for this package:
//   - The API key is only ever sent in the Authorization header.
//   - The API key is never logged, included in errors, or attached to metrics.
//   - Upstream error messages are sanitized: control characters are stripped,
//     the API key is redacted if upstream echoes it, and length is bounded.
package clothsy

import (
	"bytes"
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"mime/multipart"
	"net/http"
	"net/textproto"
	"net/url"
	"strings"
	"time"
)

const (
	// DefaultPollInterval is how long PollTryOn waits between status checks.
	DefaultPollInterval = 2 * time.Second
	// DefaultPollTimeout is the total time PollTryOn waits for a try-on to finish.
	DefaultPollTimeout = 60 * time.Second

	defaultHTTPTimeout  = 30 * time.Second
	maxResponseBytes    = 1 << 20 // 1 MB cap for JSON responses
	maxErrorRunes       = 300
	authorizationScheme = "Bearer "
)

// Client-side error codes. Upstream HTTP error responses keep Clothsy's own
// stable code (for example INVALID_API_KEY, RATE_LIMITED, INSUFFICIENT_CREDITS).
const (
	CodeUpstreamUnreachable = "UPSTREAM_UNREACHABLE"
	CodeUpstreamTimeout     = "UPSTREAM_TIMEOUT"
	CodeUpstreamBadResponse = "UPSTREAM_BAD_RESPONSE"
	CodeUpstreamError       = "UPSTREAM_ERROR"
	CodeTryOnFailed         = "TRYON_FAILED"
	CodeTryOnTimeout        = "TRYON_TIMEOUT"
)

// APIError is a typed failure returned by the Clothsy client. Status is the
// upstream HTTP status, or 0 when no HTTP response was received. Message is
// always safe to show to a client and never contains the API key.
type APIError struct {
	Status  int
	Code    string
	Message string
}

// Error implements error without ever exposing request credentials.
func (e *APIError) Error() string {
	if e.Status > 0 {
		return fmt.Sprintf("clothsy: %s (HTTP %d): %s", e.Code, e.Status, e.Message)
	}
	return fmt.Sprintf("clothsy: %s: %s", e.Code, e.Message)
}

// Options configures a Client. Zero values select production defaults.
type Options struct {
	BaseURL      string
	APIKey       string
	HTTPClient   *http.Client
	PollInterval time.Duration
	PollTimeout  time.Duration
}

// Client talks to the Clothsy AI REST API. It is safe for concurrent use.
type Client struct {
	baseURL      string
	apiKey       string
	httpClient   *http.Client
	pollInterval time.Duration
	pollTimeout  time.Duration
}

// New returns a Client. BaseURL is expected to be an absolute http(s) URL such
// as https://api.clothsyai.fabricvton.com/api/v1 (already validated by config).
func New(opts Options) *Client {
	client := &Client{
		baseURL:      strings.TrimRight(strings.TrimSpace(opts.BaseURL), "/"),
		apiKey:       opts.APIKey,
		httpClient:   opts.HTTPClient,
		pollInterval: opts.PollInterval,
		pollTimeout:  opts.PollTimeout,
	}
	if client.httpClient == nil {
		client.httpClient = &http.Client{Timeout: defaultHTTPTimeout}
	}
	if client.pollInterval <= 0 {
		client.pollInterval = DefaultPollInterval
	}
	if client.pollTimeout <= 0 {
		client.pollTimeout = DefaultPollTimeout
	}
	return client
}

// PollInterval reports the configured delay between status polls.
func (c *Client) PollInterval() time.Duration { return c.pollInterval }

// PollTimeout reports the total time allowed for a try-on to finish.
func (c *Client) PollTimeout() time.Duration { return c.pollTimeout }

// CreateTryOnRequest is the payload for POST /tryons. Consent is always sent
// as true; the API rejects anything else.
type CreateTryOnRequest struct {
	PersonImageID  string
	GarmentImageID string
	Title          string
	IdempotencyKey string
}

// TryOnJob is the response to POST /tryons.
type TryOnJob struct {
	ID      string `json:"id"`
	Status  string `json:"status"`
	PollURL string `json:"pollUrl"`
}

// TryOnStatus is the response to GET /tryons/{id}.
type TryOnStatus struct {
	ID        string  `json:"id"`
	Status    string  `json:"status"`
	ResultURL *string `json:"resultUrl"`
	Message   string  `json:"message,omitempty"`
}

// UploadImage uploads one JPEG/PNG image with POST /images and returns the
// Clothsy image id. filename and contentType are derived from server-side
// sniffing, never from the client-supplied filename or MIME header.
func (c *Client) UploadImage(ctx context.Context, filename, contentType string, data []byte) (string, error) {
	var body bytes.Buffer
	writer := multipart.NewWriter(&body)

	header := make(textproto.MIMEHeader)
	header.Set("Content-Disposition", fmt.Sprintf(`form-data; name="file"; filename="%s"`, escapeQuotes(filename)))
	header.Set("Content-Type", contentType)
	part, err := writer.CreatePart(header)
	if err != nil {
		return "", &APIError{Code: CodeUpstreamError, Message: "Could not encode the image upload."}
	}
	if _, err := part.Write(data); err != nil {
		return "", &APIError{Code: CodeUpstreamError, Message: "Could not encode the image upload."}
	}
	if err := writer.Close(); err != nil {
		return "", &APIError{Code: CodeUpstreamError, Message: "Could not encode the image upload."}
	}

	status, responseBody, err := c.do(ctx, http.MethodPost, "/images", body.Bytes(), writer.FormDataContentType(), nil)
	if err != nil {
		return "", err
	}
	if status != http.StatusCreated && status != http.StatusOK {
		return "", c.upstreamError(status, responseBody)
	}

	var parsed struct {
		ID string `json:"id"`
	}
	if err := json.Unmarshal(responseBody, &parsed); err != nil || strings.TrimSpace(parsed.ID) == "" {
		return "", &APIError{Status: status, Code: CodeUpstreamBadResponse, Message: "Clothsy returned an unexpected image upload response."}
	}
	return parsed.ID, nil
}

// CreateTryOn starts a try-on with POST /tryons and returns the queued job.
// idempotencyKey must be 8-128 characters of letters, digits, "_" or "-".
func (c *Client) CreateTryOn(ctx context.Context, in CreateTryOnRequest) (TryOnJob, error) {
	payload := struct {
		PersonImageID  string `json:"personImageId"`
		GarmentImageID string `json:"garmentImageId"`
		Title          string `json:"title"`
		Consent        bool   `json:"consent"`
	}{
		PersonImageID:  in.PersonImageID,
		GarmentImageID: in.GarmentImageID,
		Title:          in.Title,
		Consent:        true,
	}
	encoded, err := json.Marshal(payload)
	if err != nil {
		return TryOnJob{}, &APIError{Code: CodeUpstreamError, Message: "Could not encode the try-on request."}
	}

	headers := http.Header{}
	headers.Set("Idempotency-Key", in.IdempotencyKey)

	status, responseBody, err := c.do(ctx, http.MethodPost, "/tryons", encoded, "application/json", headers)
	if err != nil {
		return TryOnJob{}, err
	}
	switch status {
	case http.StatusAccepted, http.StatusCreated, http.StatusOK:
	default:
		return TryOnJob{}, c.upstreamError(status, responseBody)
	}

	var job TryOnJob
	if err := json.Unmarshal(responseBody, &job); err != nil || strings.TrimSpace(job.ID) == "" {
		return TryOnJob{}, &APIError{Status: status, Code: CodeUpstreamBadResponse, Message: "Clothsy returned an unexpected try-on creation response."}
	}
	return job, nil
}

// GetTryOn reads the current state of a try-on with GET /tryons/{id}.
func (c *Client) GetTryOn(ctx context.Context, id string) (TryOnStatus, error) {
	status, responseBody, err := c.do(ctx, http.MethodGet, "/tryons/"+url.PathEscape(id), nil, "", nil)
	if err != nil {
		return TryOnStatus{}, err
	}
	if status != http.StatusOK {
		return TryOnStatus{}, c.upstreamError(status, responseBody)
	}

	var parsed TryOnStatus
	if err := json.Unmarshal(responseBody, &parsed); err != nil {
		return TryOnStatus{}, &APIError{Status: status, Code: CodeUpstreamBadResponse, Message: "Clothsy returned an unreadable try-on status."}
	}
	parsed.Message = c.sanitize(parsed.Message)
	return parsed, nil
}

// PollTryOn polls GET /tryons/{id} every pollInterval until the try-on reaches
// "success" (returns the status with a validated resultUrl), "failed"
// (returns TRYON_FAILED), or pollTimeout elapses (returns TRYON_TIMEOUT).
// onUpdate, when non-nil, is called after every completed poll.
func (c *Client) PollTryOn(ctx context.Context, id string, onUpdate func(TryOnStatus)) (TryOnStatus, error) {
	pollCtx, cancel := context.WithTimeout(ctx, c.pollTimeout)
	defer cancel()

	for {
		if err := sleepCtx(pollCtx, c.pollInterval); err != nil {
			if ctx.Err() != nil {
				return TryOnStatus{}, ctx.Err()
			}
			return TryOnStatus{}, c.tryOnTimeout()
		}

		status, err := c.GetTryOn(pollCtx, id)
		if err != nil {
			switch {
			case ctx.Err() != nil:
				return TryOnStatus{}, ctx.Err()
			case pollCtx.Err() != nil:
				return TryOnStatus{}, c.tryOnTimeout()
			default:
				return TryOnStatus{}, err
			}
		}

		if onUpdate != nil {
			onUpdate(status)
		}

		switch strings.ToLower(strings.TrimSpace(status.Status)) {
		case "success", "succeeded", "completed":
			if status.ResultURL == nil || !isSafeResultURL(*status.ResultURL) {
				return TryOnStatus{}, &APIError{Status: http.StatusOK, Code: CodeUpstreamBadResponse, Message: "Clothsy reported success without a usable result URL."}
			}
			return status, nil
		case "failed", "error":
			message := status.Message
			if message == "" {
				message = "Clothsy reported that the try-on failed."
			}
			return TryOnStatus{}, &APIError{Status: http.StatusOK, Code: CodeTryOnFailed, Message: message}
		case "pending", "queued", "processing", "running":
			continue
		default:
			return TryOnStatus{}, &APIError{Status: http.StatusOK, Code: CodeUpstreamBadResponse, Message: "Clothsy returned an unknown try-on status."}
		}
	}
}

func (c *Client) tryOnTimeout() *APIError {
	return &APIError{
		Status:  http.StatusGatewayTimeout,
		Code:    CodeTryOnTimeout,
		Message: fmt.Sprintf("Try-on did not finish within %s.", c.pollTimeout),
	}
}

// do sends one authenticated request and returns the status code and a bounded
// copy of the response body. Errors returned as context.Canceled or
// context.DeadlineExceeded come from the caller's own context; all other
// transport failures are mapped to *APIError.
func (c *Client) do(ctx context.Context, method, path string, body []byte, contentType string, headers http.Header) (int, []byte, error) {
	var reader io.Reader
	if body != nil {
		reader = bytes.NewReader(body)
	}

	req, err := http.NewRequestWithContext(ctx, method, c.baseURL+path, reader)
	if err != nil {
		return 0, nil, &APIError{Code: CodeUpstreamError, Message: "Could not build the request to Clothsy."}
	}
	req.Header.Set("Authorization", authorizationScheme+c.apiKey)
	req.Header.Set("Accept", "application/json")
	if contentType != "" {
		req.Header.Set("Content-Type", contentType)
	}
	for name, values := range headers {
		for _, value := range values {
			req.Header.Set(name, value)
		}
	}

	resp, err := c.httpClient.Do(req)
	if err != nil {
		if ctxErr := ctx.Err(); ctxErr != nil {
			return 0, nil, ctxErr
		}
		if errors.Is(err, context.DeadlineExceeded) {
			return 0, nil, &APIError{Status: http.StatusGatewayTimeout, Code: CodeUpstreamTimeout, Message: "Clothsy did not respond in time."}
		}
		return 0, nil, &APIError{Code: CodeUpstreamUnreachable, Message: "Could not reach Clothsy."}
	}
	defer resp.Body.Close()

	responseBody, err := io.ReadAll(io.LimitReader(resp.Body, maxResponseBytes+1))
	if err != nil {
		if ctxErr := ctx.Err(); ctxErr != nil {
			return 0, nil, ctxErr
		}
		if errors.Is(err, context.DeadlineExceeded) {
			return 0, nil, &APIError{Status: http.StatusGatewayTimeout, Code: CodeUpstreamTimeout, Message: "Clothsy did not respond in time."}
		}
		return 0, nil, &APIError{Code: CodeUpstreamUnreachable, Message: "The connection to Clothsy was interrupted."}
	}
	if len(responseBody) > maxResponseBytes {
		return 0, nil, &APIError{Code: CodeUpstreamBadResponse, Message: "Clothsy returned an unexpectedly large response."}
	}

	return resp.StatusCode, responseBody, nil
}

// upstreamError converts a non-2xx Clothsy response into a sanitized APIError.
// The response is expected to be {"error": "...", "code": "..."}.
func (c *Client) upstreamError(status int, body []byte) *APIError {
	var parsed struct {
		Error string `json:"error"`
		Code  string `json:"code"`
	}
	_ = json.Unmarshal(body, &parsed)

	code := normalizeCode(parsed.Code)
	message := c.sanitize(parsed.Error)
	if message == "" {
		message = fmt.Sprintf("Clothsy returned HTTP %d.", status)
	}
	return &APIError{Status: status, Code: code, Message: message}
}

// normalizeCode keeps stable upstream codes (A-Z, 0-9, "_") and falls back to
// UPSTREAM_ERROR for anything unexpected.
func normalizeCode(raw string) string {
	code := strings.TrimSpace(raw)
	if len(code) == 0 || len(code) > 64 {
		return CodeUpstreamError
	}
	for _, r := range code {
		isUpper := r >= 'A' && r <= 'Z'
		isDigit := r >= '0' && r <= '9'
		if !isUpper && !isDigit && r != '_' {
			return CodeUpstreamError
		}
	}
	return code
}

// sanitize makes untrusted upstream text safe for SSE events and logs: it
// redacts the API key, removes control characters, collapses whitespace, and
// bounds the length.
func (c *Client) sanitize(raw string) string {
	text := strings.TrimSpace(raw)
	if text == "" {
		return ""
	}
	if c.apiKey != "" {
		text = strings.ReplaceAll(text, c.apiKey, "[redacted]")
	}
	text = strings.Map(func(r rune) rune {
		switch {
		case r == '\n' || r == '\r' || r == '\t':
			return ' '
		case r < 0x20 || r == 0x7f:
			return -1
		default:
			return r
		}
	}, text)
	text = strings.Join(strings.Fields(text), " ")
	runes := []rune(text)
	if len(runes) > maxErrorRunes {
		text = string(runes[:maxErrorRunes]) + "..."
	}
	return text
}

// isSafeResultURL accepts only absolute http(s) URLs with a host, so SSE
// payloads can never carry javascript:, data:, or relative URLs.
func isSafeResultURL(raw string) bool {
	parsed, err := url.Parse(strings.TrimSpace(raw))
	if err != nil {
		return false
	}
	if parsed.Scheme != "https" && parsed.Scheme != "http" {
		return false
	}
	return parsed.Host != ""
}

func escapeQuotes(value string) string {
	return strings.NewReplacer("\\", "\\\\", `"`, `\"`).Replace(value)
}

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

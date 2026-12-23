package main

import (
	"encoding/json"
	"net/http"
)

// Stable error codes used in typed JSON 4xx responses and SSE error events.
const (
	codeUnsupportedMediaType = "UNSUPPORTED_MEDIA_TYPE"
	codeInvalidMultipart     = "INVALID_MULTIPART"
	codeMissingField         = "MISSING_FIELD"
	codeUnknownField         = "UNKNOWN_FIELD"
	codeDuplicateField       = "DUPLICATE_FIELD"
	codeFieldTooLarge        = "FIELD_TOO_LARGE"
	codeInvalidTitle         = "INVALID_TITLE"
	codeConsentRequired      = "CONSENT_REQUIRED"
	codeInvalidPreflight     = "INVALID_PREFLIGHT"
	codeInvalidImage         = "INVALID_IMAGE"
	codeImageTooLarge        = "IMAGE_TOO_LARGE"
	codePayloadTooLarge      = "PAYLOAD_TOO_LARGE"
	codeUnsupportedImageType = "UNSUPPORTED_IMAGE_TYPE"

	codeCreditBudgetExhausted = "CREDIT_BUDGET_EXHAUSTED"
	codeInternalError         = "INTERNAL_ERROR"
	codeRequestCancelled      = "REQUEST_CANCELLED"
)

// apiError is the JSON body returned for request failures that happen before
// the SSE stream begins: {"error": "...", "code": "..."}.
type apiError struct {
	Status  int    `json:"-"`
	Message string `json:"error"`
	Code    string `json:"code"`
}

func (e *apiError) Error() string {
	return e.Code + ": " + e.Message
}

func writeAPIError(w http.ResponseWriter, e *apiError) {
	w.Header().Set("Content-Type", "application/json; charset=utf-8")
	w.Header().Set("Cache-Control", "no-store")
	w.WriteHeader(e.Status)
	_ = json.NewEncoder(w).Encode(e)
}

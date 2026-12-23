package main

import (
	"errors"
	"fmt"
	"io"
	"mime"
	"mime/multipart"
	"net/http"
	"strconv"
	"strings"
	"unicode/utf8"
)

const (
	maxTotalBodyBytes = 10 << 20 // 10 MB total request body
	maxImageBytes     = 4 << 20  // 4 MB per image, matching Clothsy's limit
	maxFormFieldBytes = 8 << 10  // 8 KB per text field
	minTitleRunes     = 3
	maxTitleRunes     = 120
)

// tryonInput is the validated, server-trusted form of POST /api/tryons/stream.
type tryonInput struct {
	PersonImage        []byte
	GarmentImage       []byte
	PersonContentType  string // sniffed: image/jpeg or image/png
	GarmentContentType string // sniffed: image/jpeg or image/png
	Title              string // trimmed, 3-120 runes
	ClientPreflightMs  *int64 // optional telemetry value
}

// parseTryonRequest streams the multipart body with hard size bounds, sniffs
// image magic bytes server-side, and enforces every field rule. Any returned
// *apiError is safe to send as a typed JSON 4xx response before SSE begins.
func parseTryonRequest(w http.ResponseWriter, r *http.Request) (tryonInput, *apiError) {
	mediaType, _, err := mime.ParseMediaType(r.Header.Get("Content-Type"))
	if err != nil || mediaType != "multipart/form-data" {
		return tryonInput{}, &apiError{
			Status:  http.StatusUnsupportedMediaType,
			Code:    codeUnsupportedMediaType,
			Message: "Content-Type must be multipart/form-data.",
		}
	}

	// Hard cap on the whole body. Every part is additionally read through its
	// own io.LimitReader, so nothing larger than the per-part limit is buffered.
	r.Body = http.MaxBytesReader(w, r.Body, maxTotalBodyBytes)
	reader, err := r.MultipartReader()
	if err != nil {
		return tryonInput{}, &apiError{
			Status:  http.StatusBadRequest,
			Code:    codeInvalidMultipart,
			Message: "Malformed multipart/form-data body.",
		}
	}

	var (
		input         tryonInput
		seenPerson    bool
		seenGarment   bool
		seenTitle     bool
		seenConsent   bool
		seenPreflight bool
		consentIsTrue bool
		titleRaw      string
	)

	seenAnyPart := false
	for {
		part, err := reader.NextPart()
		if errors.Is(err, io.EOF) {
			break
		}
		if err != nil {
			return tryonInput{}, mapBodyReadError(err)
		}
		seenAnyPart = true

		name := part.FormName()
		switch name {
		case "person_image":
			if seenPerson {
				_ = part.Close()
				return tryonInput{}, duplicateFieldError("person_image")
			}
			seenPerson = true
			data, contentType, apiErr := readImagePart(part, "person_image")
			_ = part.Close()
			if apiErr != nil {
				return tryonInput{}, apiErr
			}
			input.PersonImage = data
			input.PersonContentType = contentType

		case "garment_image":
			if seenGarment {
				_ = part.Close()
				return tryonInput{}, duplicateFieldError("garment_image")
			}
			seenGarment = true
			data, contentType, apiErr := readImagePart(part, "garment_image")
			_ = part.Close()
			if apiErr != nil {
				return tryonInput{}, apiErr
			}
			input.GarmentImage = data
			input.GarmentContentType = contentType

		case "garment_title":
			if seenTitle {
				_ = part.Close()
				return tryonInput{}, duplicateFieldError("garment_title")
			}
			seenTitle = true
			value, apiErr := readFieldPart(part, "garment_title")
			_ = part.Close()
			if apiErr != nil {
				return tryonInput{}, apiErr
			}
			titleRaw = value

		case "consent":
			if seenConsent {
				_ = part.Close()
				return tryonInput{}, duplicateFieldError("consent")
			}
			seenConsent = true
			value, apiErr := readFieldPart(part, "consent")
			_ = part.Close()
			if apiErr != nil {
				return tryonInput{}, apiErr
			}
			consentIsTrue = value == "true"

		case "client_preflight_ms":
			if seenPreflight {
				_ = part.Close()
				return tryonInput{}, duplicateFieldError("client_preflight_ms")
			}
			seenPreflight = true
			value, apiErr := readFieldPart(part, "client_preflight_ms")
			_ = part.Close()
			if apiErr != nil {
				return tryonInput{}, apiErr
			}
			ms, ok := parseNonNegativeInt(value)
			if !ok {
				return tryonInput{}, &apiError{
					Status:  http.StatusBadRequest,
					Code:    codeInvalidPreflight,
					Message: "client_preflight_ms must be a non-negative integer.",
				}
			}
			input.ClientPreflightMs = &ms

		default:
			_ = part.Close()
			return tryonInput{}, &apiError{
				Status:  http.StatusBadRequest,
				Code:    codeUnknownField,
				Message: fmt.Sprintf("Unexpected form field %q.", truncateForMessage(name, 40)),
			}
		}
	}

	// A body that ends without a single part either had no multipart boundary
	// at all or was an empty body; both are malformed uploads, not a missing
	// individual field.
	if !seenAnyPart {
		return tryonInput{}, &apiError{
			Status:  http.StatusBadRequest,
			Code:    codeInvalidMultipart,
			Message: "Multipart body contains no parts.",
		}
	}

	if !seenPerson {
		return tryonInput{}, missingFieldError("person_image")
	}
	if !seenGarment {
		return tryonInput{}, missingFieldError("garment_image")
	}
	if !seenTitle {
		return tryonInput{}, missingFieldError("garment_title")
	}

	title := strings.TrimSpace(titleRaw)
	if !utf8.ValidString(title) || hasControlRunes(title) {
		return tryonInput{}, &apiError{
			Status:  http.StatusBadRequest,
			Code:    codeInvalidTitle,
			Message: "garment_title must be plain text.",
		}
	}
	if n := utf8.RuneCountInString(title); n < minTitleRunes || n > maxTitleRunes {
		return tryonInput{}, &apiError{
			Status:  http.StatusBadRequest,
			Code:    codeInvalidTitle,
			Message: fmt.Sprintf("garment_title must be between %d and %d characters after trimming.", minTitleRunes, maxTitleRunes),
		}
	}
	input.Title = title

	if !seenConsent || !consentIsTrue {
		return tryonInput{}, &apiError{
			Status:  http.StatusBadRequest,
			Code:    codeConsentRequired,
			Message: `consent must be "true": confirm the person is an adult who agreed to this try-on.`,
		}
	}

	return input, nil
}

// readImagePart reads at most maxImageBytes+1 bytes from the part. The client
// supplied filename and Content-Type are ignored; the accepted type comes only
// from http.DetectContentType on the actual bytes.
func readImagePart(part *multipart.Part, field string) ([]byte, string, *apiError) {
	if part.FileName() == "" {
		return nil, "", &apiError{
			Status:  http.StatusBadRequest,
			Code:    codeInvalidImage,
			Message: fmt.Sprintf("%s must be an uploaded image file.", field),
		}
	}

	data, err := io.ReadAll(io.LimitReader(part, maxImageBytes+1))
	if err != nil {
		return nil, "", mapBodyReadError(err)
	}
	if len(data) == 0 {
		return nil, "", &apiError{
			Status:  http.StatusBadRequest,
			Code:    codeInvalidImage,
			Message: fmt.Sprintf("%s is empty.", field),
		}
	}
	if len(data) > maxImageBytes {
		return nil, "", &apiError{
			Status:  http.StatusRequestEntityTooLarge,
			Code:    codeImageTooLarge,
			Message: fmt.Sprintf("%s exceeds the 4 MB limit.", field),
		}
	}

	contentType := http.DetectContentType(data)
	if contentType != "image/jpeg" && contentType != "image/png" {
		return nil, "", &apiError{
			Status:  http.StatusUnsupportedMediaType,
			Code:    codeUnsupportedImageType,
			Message: fmt.Sprintf("%s must be a JPEG or PNG image (detected %q).", field, contentType),
		}
	}

	return data, contentType, nil
}

// readFieldPart reads a bounded text field value.
func readFieldPart(part *multipart.Part, field string) (string, *apiError) {
	raw, err := io.ReadAll(io.LimitReader(part, maxFormFieldBytes+1))
	if err != nil {
		return "", mapBodyReadError(err)
	}
	if len(raw) > maxFormFieldBytes {
		return "", &apiError{
			Status:  http.StatusBadRequest,
			Code:    codeFieldTooLarge,
			Message: fmt.Sprintf("%s exceeds the %d byte field limit.", field, maxFormFieldBytes),
		}
	}
	return string(raw), nil
}

// mapBodyReadError maps errors raised while reading the multipart body.
func mapBodyReadError(err error) *apiError {
	var maxErr *http.MaxBytesError
	if errors.As(err, &maxErr) || errors.Is(err, multipart.ErrMessageTooLarge) {
		return &apiError{
			Status:  http.StatusRequestEntityTooLarge,
			Code:    codePayloadTooLarge,
			Message: "Request body exceeds the 10 MB limit.",
		}
	}
	return &apiError{
		Status:  http.StatusBadRequest,
		Code:    codeInvalidMultipart,
		Message: "Malformed multipart/form-data body.",
	}
}

func missingFieldError(field string) *apiError {
	return &apiError{
		Status:  http.StatusBadRequest,
		Code:    codeMissingField,
		Message: fmt.Sprintf("%s is required.", field),
	}
}

func duplicateFieldError(field string) *apiError {
	return &apiError{
		Status:  http.StatusBadRequest,
		Code:    codeDuplicateField,
		Message: fmt.Sprintf("%s must be sent exactly once.", field),
	}
}

// parseNonNegativeInt accepts plain decimal digits only (no sign, spaces, or
// fraction) and rejects overflow.
func parseNonNegativeInt(raw string) (int64, bool) {
	if raw == "" {
		return 0, false
	}
	for _, r := range raw {
		if r < '0' || r > '9' {
			return 0, false
		}
	}
	value, err := strconv.ParseInt(raw, 10, 64)
	if err != nil || value < 0 {
		return 0, false
	}
	return value, true
}

func hasControlRunes(s string) bool {
	for _, r := range s {
		if r < 0x20 || r == 0x7f {
			return true
		}
	}
	return false
}

func truncateForMessage(s string, max int) string {
	runes := []rune(s)
	if len(runes) <= max {
		return s
	}
	return string(runes[:max]) + "..."
}

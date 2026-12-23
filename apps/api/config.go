package main

import (
	"fmt"
	"net/url"
	"os"
	"strconv"
	"strings"
)

const (
	defaultPort            = 8080
	defaultAllowedOrigin   = "http://localhost:3000"
	defaultClothsBaseURL   = "https://api.clothsyai.fabricvton.com/api/v1"
	defaultCreditBudgetCap = 100
)

// Config holds the runtime configuration for fitproof-api.
// It is populated exclusively from environment variables (see LoadConfig).
type Config struct {
	Port            int
	AllowedOrigin   string
	ClothsBaseURL   string
	ClothsAPIKey    string
	CreditBudgetCap int
}

// Mode reports whether the Clothsy integration is configured.
// It returns "live" only when a non-empty CLOTHSY_API_KEY is present.
func (c Config) Mode() string {
	if c.ClothsAPIKey != "" {
		return "live"
	}
	return "demo"
}

// Addr returns the TCP address the HTTP server listens on.
func (c Config) Addr() string {
	return ":" + strconv.Itoa(c.Port)
}

// LoadConfig reads and validates configuration from the process environment.
// It fails fast on any invalid value. Errors never include secret values.
func LoadConfig() (Config, error) {
	return loadConfig(os.Getenv)
}

func loadConfig(getenv func(string) string) (Config, error) {
	cfg := Config{
		Port:            defaultPort,
		AllowedOrigin:   defaultAllowedOrigin,
		ClothsBaseURL:   defaultClothsBaseURL,
		CreditBudgetCap: defaultCreditBudgetCap,
	}

	if raw := strings.TrimSpace(getenv("PORT")); raw != "" {
		port, err := strconv.Atoi(raw)
		if err != nil || port < 1 || port > 65535 {
			return Config{}, fmt.Errorf("PORT must be an integer between 1 and 65535")
		}
		cfg.Port = port
	}

	if raw := strings.TrimSpace(getenv("ALLOWED_ORIGIN")); raw != "" {
		origin, err := normalizeOrigin(raw)
		if err != nil {
			return Config{}, fmt.Errorf("ALLOWED_ORIGIN %w", err)
		}
		cfg.AllowedOrigin = origin
	}

	if raw := strings.TrimSpace(getenv("CLOTHSY_BASE_URL")); raw != "" {
		baseURL, err := normalizeBaseURL(raw)
		if err != nil {
			return Config{}, fmt.Errorf("CLOTHSY_BASE_URL %w", err)
		}
		cfg.ClothsBaseURL = baseURL
	}

	if raw := strings.TrimSpace(getenv("CREDIT_BUDGET_CAP")); raw != "" {
		cap, err := strconv.Atoi(raw)
		if err != nil || cap <= 0 {
			return Config{}, fmt.Errorf("CREDIT_BUDGET_CAP must be an integer greater than 0")
		}
		cfg.CreditBudgetCap = cap
	}

	// CLOTHSY_API_KEY is optional for M001.1: an empty value selects demo mode.
	// It is intentionally never logged, returned in errors, or sent to the browser.
	cfg.ClothsAPIKey = strings.TrimSpace(getenv("CLOTHSY_API_KEY"))

	return cfg, nil
}

// normalizeOrigin accepts a bare http(s) origin and returns it without a
// trailing slash. Wildcards, credentials, paths, queries, and fragments are
// rejected so CORS stays locked to exactly one origin.
func normalizeOrigin(raw string) (string, error) {
	if raw == "*" {
		return "", fmt.Errorf("must be a single explicit origin, not a wildcard")
	}
	u, err := url.Parse(raw)
	if err != nil {
		return "", fmt.Errorf("must be a valid origin (scheme://host[:port])")
	}
	if u.Scheme != "http" && u.Scheme != "https" {
		return "", fmt.Errorf("must use the http or https scheme")
	}
	if u.Host == "" || u.Hostname() == "" {
		return "", fmt.Errorf("must include a host")
	}
	if u.User != nil {
		return "", fmt.Errorf("must not include credentials")
	}
	if u.Path != "" && u.Path != "/" {
		return "", fmt.Errorf("must not include a path")
	}
	if u.RawQuery != "" || u.Fragment != "" {
		return "", fmt.Errorf("must not include a query or fragment")
	}
	return u.Scheme + "://" + u.Host, nil
}

// normalizeBaseURL validates an absolute http(s) URL and strips trailing
// slashes so handlers can join paths predictably.
func normalizeBaseURL(raw string) (string, error) {
	u, err := url.Parse(raw)
	if err != nil {
		return "", fmt.Errorf("must be a valid absolute URL")
	}
	if u.Scheme != "http" && u.Scheme != "https" {
		return "", fmt.Errorf("must use the http or https scheme")
	}
	if u.Host == "" || u.Hostname() == "" {
		return "", fmt.Errorf("must include a host")
	}
	u.Path = strings.TrimRight(u.Path, "/")
	return u.String(), nil
}

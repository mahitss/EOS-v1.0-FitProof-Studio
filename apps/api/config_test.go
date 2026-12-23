package main

import (
	"strings"
	"testing"
)

func envLookup(values map[string]string) func(string) string {
	return func(key string) string {
		return values[key]
	}
}

func TestLoadConfigDefaults(t *testing.T) {
	cfg, err := loadConfig(envLookup(nil))
	if err != nil {
		t.Fatalf("loadConfig() error = %v, want nil", err)
	}

	if cfg.Port != 8080 {
		t.Errorf("Port = %d, want 8080", cfg.Port)
	}
	if cfg.AllowedOrigin != "http://localhost:3000" {
		t.Errorf("AllowedOrigin = %q, want %q", cfg.AllowedOrigin, "http://localhost:3000")
	}
	if cfg.ClothsBaseURL != "https://api.clothsyai.fabricvton.com/api/v1" {
		t.Errorf("ClothsBaseURL = %q, want %q", cfg.ClothsBaseURL, "https://api.clothsyai.fabricvton.com/api/v1")
	}
	if cfg.ClothsAPIKey != "" {
		t.Errorf("ClothsAPIKey = %q, want empty", cfg.ClothsAPIKey)
	}
	if cfg.CreditBudgetCap != 100 {
		t.Errorf("CreditBudgetCap = %d, want 100", cfg.CreditBudgetCap)
	}
	if cfg.Mode() != "demo" {
		t.Errorf("Mode() = %q, want %q", cfg.Mode(), "demo")
	}
	if cfg.Addr() != ":8080" {
		t.Errorf("Addr() = %q, want %q", cfg.Addr(), ":8080")
	}
}

func TestLoadConfigCustom(t *testing.T) {
	cfg, err := loadConfig(envLookup(map[string]string{
		"PORT":              " 9090 ",
		"ALLOWED_ORIGIN":    "https://fitproof.vercel.app/",
		"CLOTHSY_BASE_URL":  "https://api.example.com/api/v1/",
		"CLOTHSY_API_KEY":   "  test-only-not-a-real-key  ",
		"CREDIT_BUDGET_CAP": "250",
	}))
	if err != nil {
		t.Fatalf("loadConfig() error = %v, want nil", err)
	}

	if cfg.Port != 9090 {
		t.Errorf("Port = %d, want 9090", cfg.Port)
	}
	if cfg.AllowedOrigin != "https://fitproof.vercel.app" {
		t.Errorf("AllowedOrigin = %q, want trailing slash removed", cfg.AllowedOrigin)
	}
	if cfg.ClothsBaseURL != "https://api.example.com/api/v1" {
		t.Errorf("ClothsBaseURL = %q, want trailing slash removed", cfg.ClothsBaseURL)
	}
	if cfg.ClothsAPIKey != "test-only-not-a-real-key" {
		t.Errorf("ClothsAPIKey = %q, want trimmed value", cfg.ClothsAPIKey)
	}
	if cfg.CreditBudgetCap != 250 {
		t.Errorf("CreditBudgetCap = %d, want 250", cfg.CreditBudgetCap)
	}
	if cfg.Mode() != "live" {
		t.Errorf("Mode() = %q, want %q", cfg.Mode(), "live")
	}
	if cfg.Addr() != ":9090" {
		t.Errorf("Addr() = %q, want %q", cfg.Addr(), ":9090")
	}
}

func TestLoadConfigWhitespaceAPIKeyIsDemo(t *testing.T) {
	cfg, err := loadConfig(envLookup(map[string]string{
		"CLOTHSY_API_KEY": "   \t ",
	}))
	if err != nil {
		t.Fatalf("loadConfig() error = %v, want nil", err)
	}
	if cfg.Mode() != "demo" {
		t.Errorf("Mode() = %q, want %q for whitespace-only key", cfg.Mode(), "demo")
	}
}

func TestLoadConfigInvalid(t *testing.T) {
	tests := []struct {
		name    string
		env     map[string]string
		wantErr string
	}{
		{name: "port zero", env: map[string]string{"PORT": "0"}, wantErr: "PORT"},
		{name: "port too large", env: map[string]string{"PORT": "65536"}, wantErr: "PORT"},
		{name: "port non-numeric", env: map[string]string{"PORT": "abc"}, wantErr: "PORT"},
		{name: "origin wildcard", env: map[string]string{"ALLOWED_ORIGIN": "*"}, wantErr: "ALLOWED_ORIGIN"},
		{name: "origin bad scheme", env: map[string]string{"ALLOWED_ORIGIN": "ftp://example.com"}, wantErr: "ALLOWED_ORIGIN"},
		{name: "origin with path", env: map[string]string{"ALLOWED_ORIGIN": "https://example.com/app"}, wantErr: "ALLOWED_ORIGIN"},
		{name: "origin with credentials", env: map[string]string{"ALLOWED_ORIGIN": "https://user:pass@example.com"}, wantErr: "ALLOWED_ORIGIN"},
		{name: "origin missing host", env: map[string]string{"ALLOWED_ORIGIN": "https://"}, wantErr: "ALLOWED_ORIGIN"},
		{name: "base url not absolute", env: map[string]string{"CLOTHSY_BASE_URL": "/api/v1"}, wantErr: "CLOTHSY_BASE_URL"},
		{name: "base url bad scheme", env: map[string]string{"CLOTHSY_BASE_URL": "ftp://example.com"}, wantErr: "CLOTHSY_BASE_URL"},
		{name: "cap zero", env: map[string]string{"CREDIT_BUDGET_CAP": "0"}, wantErr: "CREDIT_BUDGET_CAP"},
		{name: "cap negative", env: map[string]string{"CREDIT_BUDGET_CAP": "-10"}, wantErr: "CREDIT_BUDGET_CAP"},
		{name: "cap non-integer", env: map[string]string{"CREDIT_BUDGET_CAP": "1.5"}, wantErr: "CREDIT_BUDGET_CAP"},
	}

	for _, tt := range tests {
		t.Run(tt.name, func(t *testing.T) {
			_, err := loadConfig(envLookup(tt.env))
			if err == nil {
				t.Fatalf("loadConfig() error = nil, want error containing %q", tt.wantErr)
			}
			if !strings.Contains(err.Error(), tt.wantErr) {
				t.Errorf("error = %q, want it to mention %q", err.Error(), tt.wantErr)
			}
		})
	}
}

func TestLoadConfigErrorsNeverLeakAPIKey(t *testing.T) {
	const sentinel = "sentinel-secret-value-must-not-leak"

	invalidEnvs := []map[string]string{
		{"CLOTHSY_API_KEY": sentinel, "PORT": "not-a-port"},
		{"CLOTHSY_API_KEY": sentinel, "ALLOWED_ORIGIN": "*"},
		{"CLOTHSY_API_KEY": sentinel, "CLOTHSY_BASE_URL": "not-a-url"},
		{"CLOTHSY_API_KEY": sentinel, "CREDIT_BUDGET_CAP": "0"},
	}

	for _, env := range invalidEnvs {
		_, err := loadConfig(envLookup(env))
		if err == nil {
			t.Fatalf("loadConfig(%v) error = nil, want error", env)
		}
		if strings.Contains(err.Error(), sentinel) {
			t.Errorf("error leaked CLOTHSY_API_KEY: %q", err.Error())
		}
	}
}

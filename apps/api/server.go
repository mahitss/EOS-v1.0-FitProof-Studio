package main

import (
	"encoding/json"
	"net/http"

	"github.com/go-chi/chi/v5"
	"github.com/go-chi/chi/v5/middleware"
	"github.com/go-chi/cors"
)

const serviceName = "fitproof-api"

// healthResponse is the JSON body returned by GET /healthz.
type healthResponse struct {
	Status  string `json:"status"`
	Service string `json:"service"`
	Mode    string `json:"mode"`
}

// newRouter wires the HTTP routes and middleware for fitproof-api with the
// production try-on service.
func newRouter(cfg Config) http.Handler {
	return newRouterWithService(cfg, newTryonService(cfg, tryonServiceOptions{}))
}

// newRouterWithService is newRouter with an injected try-on service, letting
// tests shorten demo delays and point the Clothsy client at a mock server.
// CORS is locked to the single configured ALLOWED_ORIGIN.
func newRouterWithService(cfg Config, svc *tryonService) http.Handler {
	r := chi.NewRouter()
	r.Use(middleware.Recoverer)
	r.Use(cors.Handler(cors.Options{
		AllowedOrigins:   []string{cfg.AllowedOrigin},
		AllowedMethods:   []string{http.MethodGet, http.MethodPost, http.MethodOptions},
		AllowedHeaders:   []string{"Accept", "Authorization", "Content-Type"},
		AllowCredentials: false,
		MaxAge:           300,
	}))

	r.Get("/healthz", healthHandler(cfg))
	r.Post("/api/tryons/stream", svc.handleStream)
	r.Get("/api/stats", svc.handleStats)

	return r
}

func healthHandler(cfg Config) http.HandlerFunc {
	body := healthResponse{
		Status:  "ok",
		Service: serviceName,
		Mode:    cfg.Mode(),
	}

	return func(w http.ResponseWriter, r *http.Request) {
		w.Header().Set("Content-Type", "application/json; charset=utf-8")
		w.Header().Set("Cache-Control", "no-store")
		w.WriteHeader(http.StatusOK)
		_ = json.NewEncoder(w).Encode(body)
	}
}

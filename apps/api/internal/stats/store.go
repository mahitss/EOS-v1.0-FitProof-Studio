// Package stats keeps real in-memory aggregates for the try-on pipeline.
package stats

import (
	"math"
	"sync"
)

// Record describes one validated POST /api/tryons/stream request (validation
// failures and malformed requests are not recorded).
//
//   - TotalRequests counts every record.
//   - CacheHits counts requests answered from the result cache.
//   - LiveRuns/DemoRuns count successful non-cached executions (one per run,
//     not per coalesced caller).
//   - averages only include the samples opted into via the Sample* fields.
type Record struct {
	Mode              string
	CacheHit          bool
	RanExecution      bool
	Succeeded         bool
	TotalMs           int64
	UploadMs          int64
	GenerationMs      int64
	SampleUpload      bool
	SampleGeneration  bool
	ClientPreflightMs *int64
}

// Store is a concurrency-safe accumulator of pipeline aggregates.
type Store struct {
	mu sync.Mutex

	totalRequests int64
	cacheHits     int64
	liveRuns      int64
	demoRuns      int64

	totalMsSum      float64
	totalMsCount    int64
	uploadMsSum     float64
	uploadMsCount   int64
	generationMsSum float64
	generationCount int64
	preflightMsSum  float64
	preflightCount  int64
}

// New returns an empty Store.
func New() *Store {
	return &Store{}
}

// Record folds one finished request into the aggregates.
func (s *Store) Record(r Record) {
	s.mu.Lock()
	defer s.mu.Unlock()

	s.totalRequests++
	s.totalMsSum += float64(r.TotalMs)
	s.totalMsCount++

	if r.CacheHit {
		s.cacheHits++
	}

	if r.RanExecution && r.Succeeded {
		switch r.Mode {
		case "live":
			s.liveRuns++
		case "demo":
			s.demoRuns++
		}
	}

	if r.SampleUpload {
		s.uploadMsSum += float64(r.UploadMs)
		s.uploadMsCount++
	}
	if r.SampleGeneration {
		s.generationMsSum += float64(r.GenerationMs)
		s.generationCount++
	}
	if r.ClientPreflightMs != nil {
		s.preflightMsSum += float64(*r.ClientPreflightMs)
		s.preflightCount++
	}
}

// Totals is a point-in-time copy of the counters and averages.
type Totals struct {
	TotalRequests        int64
	CacheHits            int64
	LiveRuns             int64
	DemoRuns             int64
	AvgTotalMs           float64
	AvgUploadMs          float64
	AvgGenerationMs      float64
	AvgClientPreflightMs float64
}

// Snapshot returns a consistent copy of the current aggregates. Averages are
// rounded to one decimal and are 0 when no samples exist.
func (s *Store) Snapshot() Totals {
	s.mu.Lock()
	defer s.mu.Unlock()

	return Totals{
		TotalRequests:        s.totalRequests,
		CacheHits:            s.cacheHits,
		LiveRuns:             s.liveRuns,
		DemoRuns:             s.demoRuns,
		AvgTotalMs:           average(s.totalMsSum, s.totalMsCount),
		AvgUploadMs:          average(s.uploadMsSum, s.uploadMsCount),
		AvgGenerationMs:      average(s.generationMsSum, s.generationCount),
		AvgClientPreflightMs: average(s.preflightMsSum, s.preflightCount),
	}
}

func average(sum float64, count int64) float64 {
	if count == 0 {
		return 0
	}
	return math.Round(sum/float64(count)*10) / 10
}

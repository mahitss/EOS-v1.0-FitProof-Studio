package stats

import (
	"sync"
	"testing"
)

func int64Ptr(v int64) *int64 { return &v }

func TestStoreEmptySnapshot(t *testing.T) {
	snapshot := New().Snapshot()
	if snapshot != (Totals{}) {
		t.Fatalf("empty Snapshot() = %+v, want zero Totals", snapshot)
	}
}

func TestStoreRecordAggregates(t *testing.T) {
	store := New()

	// 1. Cache hit: counts toward total requests, cache hits, and total latency.
	store.Record(Record{
		Mode:              "live",
		CacheHit:          true,
		TotalMs:           10,
		ClientPreflightMs: int64Ptr(100),
	})
	// 2. Successful live execution: counts toward live runs, upload, generation.
	store.Record(Record{
		Mode:              "live",
		RanExecution:      true,
		Succeeded:         true,
		TotalMs:           1000,
		UploadMs:          400,
		GenerationMs:      550,
		SampleUpload:      true,
		SampleGeneration:  true,
		ClientPreflightMs: int64Ptr(200),
	})
	// 3. Coalesced live follower: only total requests and total latency.
	store.Record(Record{
		Mode:      "live",
		TotalMs:   900,
		Succeeded: true,
	})
	// 4. Failed live run: total only; callers do not opt failed phases in.
	store.Record(Record{
		Mode:         "live",
		RanExecution: true,
		Succeeded:    false,
		TotalMs:      300,
		UploadMs:     50,
	})
	// 5. Successful demo execution.
	store.Record(Record{
		Mode:             "demo",
		RanExecution:     true,
		Succeeded:        true,
		TotalMs:          600,
		UploadMs:         180,
		GenerationMs:     470,
		SampleUpload:     false,
		SampleGeneration: true,
	})

	got := store.Snapshot()

	if got.TotalRequests != 5 {
		t.Errorf("TotalRequests = %d, want 5", got.TotalRequests)
	}
	if got.CacheHits != 1 {
		t.Errorf("CacheHits = %d, want 1", got.CacheHits)
	}
	if got.LiveRuns != 1 {
		t.Errorf("LiveRuns = %d, want 1", got.LiveRuns)
	}
	if got.DemoRuns != 1 {
		t.Errorf("DemoRuns = %d, want 1", got.DemoRuns)
	}
	// (10 + 1000 + 900 + 300 + 600) / 5 = 562
	if got.AvgTotalMs != 562 {
		t.Errorf("AvgTotalMs = %v, want 562", got.AvgTotalMs)
	}
	// Upload samples: 400 (successful live only; failed run and demo excluded).
	if got.AvgUploadMs != 400 {
		t.Errorf("AvgUploadMs = %v, want 400", got.AvgUploadMs)
	}
	// Generation samples: 550 (live) and 470 (demo) => 510.
	if got.AvgGenerationMs != 510 {
		t.Errorf("AvgGenerationMs = %v, want 510", got.AvgGenerationMs)
	}
	// Preflight samples: 100 and 200 => 150.
	if got.AvgClientPreflightMs != 150 {
		t.Errorf("AvgClientPreflightMs = %v, want 150", got.AvgClientPreflightMs)
	}
}

func TestStoreAveragesRoundToOneDecimal(t *testing.T) {
	store := New()
	store.Record(Record{Mode: "demo", TotalMs: 1})
	store.Record(Record{Mode: "demo", TotalMs: 2})
	store.Record(Record{Mode: "demo", TotalMs: 2})

	if got := store.Snapshot().AvgTotalMs; got != 1.7 {
		t.Errorf("AvgTotalMs = %v, want 1.7 (1.666... rounded)", got)
	}
}

func TestStoreConcurrentRecordAndSnapshot(t *testing.T) {
	store := New()
	var wg sync.WaitGroup
	for i := 0; i < 50; i++ {
		wg.Add(1)
		go func() {
			defer wg.Done()
			for j := 0; j < 40; j++ {
				store.Record(Record{Mode: "demo", RanExecution: true, Succeeded: true, TotalMs: 10, GenerationMs: 5, SampleGeneration: true})
				store.Snapshot()
			}
		}()
	}
	wg.Wait()

	got := store.Snapshot()
	if got.TotalRequests != 2000 || got.DemoRuns != 2000 {
		t.Errorf("TotalRequests/DemoRuns = %d/%d, want 2000/2000", got.TotalRequests, got.DemoRuns)
	}
	if got.AvgTotalMs != 10 || got.AvgGenerationMs != 5 {
		t.Errorf("averages = %v/%v, want 10/5", got.AvgTotalMs, got.AvgGenerationMs)
	}
}

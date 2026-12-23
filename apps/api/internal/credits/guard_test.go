package credits

import (
	"sync"
	"sync/atomic"
	"testing"
)

func TestGuardReserveRefundAndSnapshot(t *testing.T) {
	guard := NewGuard(2)

	if got := guard.Cap(); got != 2 {
		t.Fatalf("Cap() = %d, want 2", got)
	}
	if guard.Used() != 0 || guard.Remaining() != 2 {
		t.Fatalf("initial used/remaining = %d/%d, want 0/2", guard.Used(), guard.Remaining())
	}

	if !guard.Reserve() || !guard.Reserve() {
		t.Fatalf("first two reservations should succeed")
	}
	if guard.Reserve() {
		t.Fatalf("third reservation should be rejected at cap 2")
	}

	used, remaining, cap := guard.Snapshot()
	if used != 2 || remaining != 0 || cap != 2 {
		t.Fatalf("Snapshot() = (%d, %d, %d), want (2, 0, 2)", used, remaining, cap)
	}

	guard.Refund()
	used, remaining, _ = guard.Snapshot()
	if used != 1 || remaining != 1 {
		t.Fatalf("after Refund() used/remaining = %d/%d, want 1/1", used, remaining)
	}
	if !guard.Reserve() {
		t.Fatalf("Reserve() after Refund() should succeed")
	}

	// Extra refunds must never push usage below zero.
	guard.Refund()
	guard.Refund()
	guard.Refund()
	if guard.Used() != 0 || guard.Remaining() != 2 {
		t.Fatalf("after excess Refund() used/remaining = %d/%d, want 0/2", guard.Used(), guard.Remaining())
	}
}

func TestGuardConcurrentReservations(t *testing.T) {
	const (
		budget     = 10
		contenders = 200
	)
	guard := NewGuard(budget)

	var (
		wg      sync.WaitGroup
		granted atomic.Int64
	)
	for i := 0; i < contenders; i++ {
		wg.Add(1)
		go func() {
			defer wg.Done()
			if guard.Reserve() {
				granted.Add(1)
			}
		}()
	}
	wg.Wait()

	if got := granted.Load(); got != budget {
		t.Fatalf("granted reservations = %d, want %d", got, budget)
	}
	if used, remaining, _ := guard.Snapshot(); used != budget || remaining != 0 {
		t.Fatalf("Snapshot() used/remaining = %d/%d, want %d/0", used, remaining, budget)
	}
}

func TestGuardRefundRaceWithReserve(t *testing.T) {
	guard := NewGuard(4)
	if !guard.Reserve() {
		t.Fatal("initial Reserve() failed")
	}

	var wg sync.WaitGroup
	for i := 0; i < 50; i++ {
		wg.Add(2)
		go func() {
			defer wg.Done()
			guard.Reserve()
		}()
		go func() {
			defer wg.Done()
			guard.Refund()
		}()
	}
	wg.Wait()

	used, remaining, cap := guard.Snapshot()
	if used < 0 || used > cap || used+remaining != cap {
		t.Fatalf("inconsistent snapshot after race: used=%d remaining=%d cap=%d", used, remaining, cap)
	}
}

func TestGuardNonPositiveCapIsClamped(t *testing.T) {
	for _, cap := range []int{0, -5} {
		guard := NewGuard(cap)
		if got := guard.Cap(); got != 1 {
			t.Errorf("NewGuard(%d).Cap() = %d, want 1", cap, got)
		}
	}
}

// Package credits provides a thread-safe, in-memory credit budget guard.
package credits

import "sync"

// Guard reserves and refunds credits against a fixed cap. It is safe for
// concurrent use. For M002.1 the Guard is process-local; a multi-instance
// deployment would swap it for a shared counter without changing callers.
type Guard struct {
	mu   sync.Mutex
	cap  int
	used int
}

// NewGuard returns a Guard that allows at most cap reservations at once.
// A non-positive cap is clamped to 1 so misconfiguration cannot disable the guard.
func NewGuard(cap int) *Guard {
	if cap <= 0 {
		cap = 1
	}
	return &Guard{cap: cap}
}

// Reserve atomically claims one credit when available. It reports whether the
// reservation succeeded; a failed reservation never changes usage.
func (g *Guard) Reserve() bool {
	g.mu.Lock()
	defer g.mu.Unlock()

	if g.used >= g.cap {
		return false
	}
	g.used++
	return true
}

// Refund releases one previously reserved credit. It never drops usage below zero.
func (g *Guard) Refund() {
	g.mu.Lock()
	defer g.mu.Unlock()

	if g.used > 0 {
		g.used--
	}
}

// Snapshot returns used, remaining, and the configured cap atomically.
func (g *Guard) Snapshot() (used, remaining, cap int) {
	g.mu.Lock()
	defer g.mu.Unlock()

	return g.used, g.cap - g.used, g.cap
}

// Used returns the number of credits currently held.
func (g *Guard) Used() int {
	used, _, _ := g.Snapshot()
	return used
}

// Remaining returns how many credits can still be reserved.
func (g *Guard) Remaining() int {
	_, remaining, _ := g.Snapshot()
	return remaining
}

// Cap returns the configured budget cap.
func (g *Guard) Cap() int {
	_, _, cap := g.Snapshot()
	return cap
}

// Package cache defines the result-cache abstraction used for SHA-256
// try-on deduplication. Handlers depend only on the Cache interface, so the
// in-memory implementation can be swapped for Redis later without changes.
package cache

import (
	"crypto/sha256"
	"encoding/hex"
	"strings"
	"sync"
	"time"
)

// Entry is a cached try-on result. Image bytes are never stored in the cache.
type Entry struct {
	ResultURL string
	IsDemo    bool
	StoredAt  time.Time
}

// Cache is the minimal contract the try-on pipeline depends on.
type Cache interface {
	Get(key string) (Entry, bool)
	Set(key string, entry Entry)
}

// Key returns the lowercase hex SHA-256 digest of
// personBytes + "|" + garmentBytes + "|" + strings.ToLower(title).
func Key(personBytes, garmentBytes []byte, title string) string {
	h := sha256.New()
	h.Write(personBytes)
	h.Write([]byte("|"))
	h.Write(garmentBytes)
	h.Write([]byte("|"))
	h.Write([]byte(strings.ToLower(title)))
	return hex.EncodeToString(h.Sum(nil))
}

// Memory is a concurrency-safe, bounded, TTL-aware in-memory Cache.
type Memory struct {
	mu         sync.RWMutex
	entries    map[string]Entry
	ttl        time.Duration
	maxEntries int
}

// NewMemory returns an in-memory cache. A ttl <= 0 disables expiry and a
// maxEntries <= 0 disables the size bound. Expired entries are rejected on
// read and swept on write.
func NewMemory(ttl time.Duration, maxEntries int) *Memory {
	return &Memory{
		entries:    make(map[string]Entry),
		ttl:        ttl,
		maxEntries: maxEntries,
	}
}

// Get returns the cached entry for key when present and not expired.
func (m *Memory) Get(key string) (Entry, bool) {
	m.mu.RLock()
	entry, ok := m.entries[key]
	m.mu.RUnlock()
	if !ok {
		return Entry{}, false
	}

	if m.ttl > 0 && time.Since(entry.StoredAt) > m.ttl {
		m.mu.Lock()
		// Delete only when the entry was not replaced in the meantime.
		if current, exists := m.entries[key]; exists && current.StoredAt.Equal(entry.StoredAt) {
			delete(m.entries, key)
		}
		m.mu.Unlock()
		return Entry{}, false
	}

	return entry, true
}

// Set stores entry under key, stamping StoredAt when it is zero. When the cache
// is full, expired entries are swept first and then the oldest entry is evicted.
func (m *Memory) Set(key string, entry Entry) {
	if entry.StoredAt.IsZero() {
		entry.StoredAt = time.Now()
	}

	m.mu.Lock()
	defer m.mu.Unlock()

	if _, exists := m.entries[key]; !exists && m.maxEntries > 0 && len(m.entries) >= m.maxEntries {
		m.evictLocked()
	}
	m.entries[key] = entry
}

// Len returns the number of entries currently stored, including expired ones
// that have not been swept yet.
func (m *Memory) Len() int {
	m.mu.RLock()
	defer m.mu.RUnlock()
	return len(m.entries)
}

func (m *Memory) evictLocked() {
	now := time.Now()
	if m.ttl > 0 {
		for k, e := range m.entries {
			if now.Sub(e.StoredAt) > m.ttl {
				delete(m.entries, k)
			}
		}
	}
	if m.maxEntries <= 0 || len(m.entries) < m.maxEntries {
		return
	}

	var oldestKey string
	var oldestAt time.Time
	for k, e := range m.entries {
		if oldestKey == "" || e.StoredAt.Before(oldestAt) {
			oldestKey, oldestAt = k, e.StoredAt
		}
	}
	if oldestKey != "" {
		delete(m.entries, oldestKey)
	}
}

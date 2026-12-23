package cache

import (
	"crypto/sha256"
	"encoding/hex"
	"strings"
	"sync"
	"testing"
	"time"
)

var _ Cache = (*Memory)(nil)

func TestKeyMatchesDocumentedFormula(t *testing.T) {
	person := []byte("person-image-bytes")
	garment := []byte("garment-image-bytes")
	title := "Linen Summer Dress"

	wantSum := sha256.Sum256(append(append(append(append([]byte{}, person...), '|'), garment...), []byte("|"+strings.ToLower(title))...))
	want := hex.EncodeToString(wantSum[:])

	if got := Key(person, garment, title); got != want {
		t.Fatalf("Key() = %q, want %q", got, want)
	}
	if got := Key(person, garment, "linen summer dress"); got != want {
		t.Fatalf("Key() with lowercase title = %q, want %q (title must be case-insensitive)", got, want)
	}
	if got := Key(person, garment, "Linen Summer Dress "); got == want {
		t.Fatal("Key() must be sensitive to title whitespace; callers trim titles first")
	}
	if got := Key([]byte("other-person"), garment, title); got == want {
		t.Fatal("Key() must change when person bytes change")
	}
	if got := Key(person, []byte("other-garment"), title); got == want {
		t.Fatal("Key() must change when garment bytes change")
	}
	if got := Key(person, garment, "Other title"); got == want {
		t.Fatal("Key() must change when title changes")
	}
}

func TestMemoryGetSetMiss(t *testing.T) {
	mem := NewMemory(time.Minute, 10)

	if _, ok := mem.Get("missing"); ok {
		t.Fatal("Get() on empty cache returned a hit")
	}

	mem.Set("k1", Entry{ResultURL: "https://cdn.example/out.jpg"})
	entry, ok := mem.Get("k1")
	if !ok {
		t.Fatal("Get() after Set() missed")
	}
	if entry.ResultURL != "https://cdn.example/out.jpg" {
		t.Errorf("ResultURL = %q, want stored value", entry.ResultURL)
	}
	if entry.StoredAt.IsZero() {
		t.Error("Set() should stamp StoredAt when it is zero")
	}
	if entry.IsDemo {
		t.Error("IsDemo = true, want false")
	}
}

func TestMemoryTTLExpiry(t *testing.T) {
	mem := NewMemory(25*time.Millisecond, 10)
	mem.Set("k1", Entry{ResultURL: "https://cdn.example/out.jpg"})

	if _, ok := mem.Get("k1"); !ok {
		t.Fatal("Get() immediately after Set() missed")
	}

	time.Sleep(45 * time.Millisecond)

	if _, ok := mem.Get("k1"); ok {
		t.Fatal("Get() after TTL returned an expired entry")
	}
	if got := mem.Len(); got != 0 {
		t.Errorf("Len() after expired Get() = %d, want 0", got)
	}
}

func TestMemoryEvictsOldestAtMaxEntries(t *testing.T) {
	mem := NewMemory(0, 2)
	now := time.Now()
	mem.Set("oldest", Entry{ResultURL: "a", StoredAt: now.Add(-3 * time.Second)})
	mem.Set("middle", Entry{ResultURL: "b", StoredAt: now.Add(-2 * time.Second)})
	mem.Set("newest", Entry{ResultURL: "c", StoredAt: now})

	if _, ok := mem.Get("oldest"); ok {
		t.Error("oldest entry should have been evicted")
	}
	if _, ok := mem.Get("middle"); !ok {
		t.Error("middle entry should still be cached")
	}
	if _, ok := mem.Get("newest"); !ok {
		t.Error("newest entry should still be cached")
	}
	if got := mem.Len(); got != 2 {
		t.Errorf("Len() = %d, want 2", got)
	}

	// Overwriting an existing key must not trigger eviction.
	mem.Set("newest", Entry{ResultURL: "c2", StoredAt: now.Add(time.Second)})
	if got := mem.Len(); got != 2 {
		t.Errorf("Len() after overwrite = %d, want 2", got)
	}
}

func TestMemorySweepsExpiredBeforeEvicting(t *testing.T) {
	mem := NewMemory(50*time.Millisecond, 2)
	old := time.Now().Add(-time.Minute)
	mem.Set("expired-1", Entry{ResultURL: "a", StoredAt: old})
	mem.Set("expired-2", Entry{ResultURL: "b", StoredAt: old})
	mem.Set("fresh", Entry{ResultURL: "c"})

	if got := mem.Len(); got != 1 {
		t.Errorf("Len() = %d, want 1 (expired entries swept)", got)
	}
	if _, ok := mem.Get("fresh"); !ok {
		t.Error("fresh entry missing after sweep")
	}
}

func TestMemoryUnboundedWhenMaxEntriesDisabled(t *testing.T) {
	mem := NewMemory(0, 0)
	for i := 0; i < 20; i++ {
		mem.Set(string(rune('a'+i)), Entry{ResultURL: "x"})
	}
	if got := mem.Len(); got != 20 {
		t.Errorf("Len() = %d, want 20", got)
	}
}

func TestMemoryConcurrentAccess(t *testing.T) {
	mem := NewMemory(time.Minute, 64)

	var wg sync.WaitGroup
	for i := 0; i < 32; i++ {
		wg.Add(1)
		go func(i int) {
			defer wg.Done()
			key := string(rune('a' + i%16))
			for j := 0; j < 100; j++ {
				mem.Set(key, Entry{ResultURL: "https://cdn.example/out.jpg"})
				mem.Get(key)
				mem.Len()
			}
		}(i)
	}
	wg.Wait()

	if got := mem.Len(); got == 0 || got > 64 {
		t.Errorf("Len() = %d, want between 1 and 64", got)
	}
}

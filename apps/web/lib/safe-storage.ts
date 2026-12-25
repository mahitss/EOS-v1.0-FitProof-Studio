/**
 * Safe localStorage wrapper.
 *
 * Private browsing, disabled cookies/storage and QuotaExceededError can all
 * make `window.localStorage` throw — either when the property itself is read
 * or when getItem/setItem/removeItem is called. Every storage access in the
 * app goes through these helpers so the studio keeps working for the current
 * tab via an in-memory fallback instead of crashing walkthrough, history or
 * preset state.
 */

const memoryFallback = new Map<string, string>();

function getLocalStorage(): Storage | null {
  if (typeof window === "undefined") {
    return null;
  }
  try {
    return window.localStorage;
  } catch {
    // Reading the property itself can throw SecurityError when storage is
    // disabled or blocked by browser privacy settings.
    return null;
  }
}

/**
 * Reads a key. Values written while localStorage was failing live in the
 * in-memory fallback and take precedence; otherwise localStorage is read.
 * Returns null when the key is absent or storage is unavailable.
 */
export function safeStorageGetItem(key: string): string | null {
  if (memoryFallback.has(key)) {
    return memoryFallback.get(key) ?? null;
  }
  const storage = getLocalStorage();
  if (storage === null) {
    return null;
  }
  try {
    return storage.getItem(key);
  } catch {
    return null;
  }
}

/**
 * Writes a key to localStorage. On QuotaExceededError, SecurityError or any
 * other storage failure the value is kept in memory for this tab so reads
 * still see it for the rest of the session.
 */
export function safeStorageSetItem(key: string, value: string): void {
  const storage = getLocalStorage();
  if (storage !== null) {
    try {
      storage.setItem(key, value);
      // Storage accepted the write; drop any stale in-memory copy.
      memoryFallback.delete(key);
      return;
    } catch {
      // Storage is full or blocked; degrade to the in-memory fallback.
    }
  }
  memoryFallback.set(key, value);
}

/**
 * Removes a key from both the in-memory fallback and localStorage. Never
 * throws, even when storage removal is blocked.
 */
export function safeStorageRemoveItem(key: string): void {
  memoryFallback.delete(key);
  const storage = getLocalStorage();
  if (storage === null) {
    return;
  }
  try {
    storage.removeItem(key);
  } catch {
    // Storage is blocked; there is nothing else to clear.
  }
}

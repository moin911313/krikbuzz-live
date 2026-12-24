// Allows "limit" actions per key in any "windowMs" period.
// It remembers the time of each recent action, in this server's memory.
export function createRateLimiter(limit: number, windowMs: number, now = Date.now) {
  const history = new Map<string, number[]>();
  const recent = (key: string) =>
    (history.get(key) ?? []).filter((time) => time > now() - windowMs);

  return {
    // Returns false when the limit is already used up.
    tryUse(key: string): boolean {
      const times = recent(key);
      if (times.length >= limit) return false;
      history.set(key, [...times, now()]);
      if (history.size > 10_000) {
        // Forget keys with nothing recent, so memory cannot grow forever.
        for (const oldKey of history.keys()) {
          if (recent(oldKey).length === 0) history.delete(oldKey);
        }
      }
      return true;
    },
    reset(key: string): void {
      history.delete(key);
    },
  };
}

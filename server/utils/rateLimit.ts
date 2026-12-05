// A sliding-window limit on attempts, kept in memory: enough for one server
// instance. With several instances, or after a restart, the counts start again;
// a shared store would be needed to avoid that.

const MAX_KEYS = 10000;

export function createLimiter(
  max: number,
  windowMs: number,
  now: () => number = () => Date.now(),
) {
  const hits = new Map<string, number[]>();

  const recent = (key: string) => {
    const list = (hits.get(key) ?? []).filter((at) => now() - at < windowMs);
    if (list.length) hits.set(key, list);
    else hits.delete(key);
    return list;
  };

  return {
    // Counts an attempt and returns 0, or returns the seconds left to wait.
    // Counting before the password is checked stops a burst of parallel tries.
    take(key: string): number {
      const list = recent(key);
      if (list.length >= max) {
        return Math.max(1, Math.ceil((list[0]! + windowMs - now()) / 1000));
      }
      list.push(now());
      hits.set(key, list);
      if (hits.size > MAX_KEYS) hits.delete(hits.keys().next().value!);
      return 0;
    },
    // Gives back the last attempt (it turned out to be a good one).
    release(key: string) {
      const list = hits.get(key);
      list?.pop();
      if (list && !list.length) hits.delete(key);
    },
    reset(key: string) {
      hits.delete(key);
    },
  };
}

const FIFTEEN_MINUTES = 15 * 60 * 1000;

// Five failed tries for one email from one address, and fifty from an address
// for any email.
export const loginByAccount = createLimiter(5, FIFTEEN_MINUTES);
export const loginByAddress = createLimiter(50, FIFTEEN_MINUTES);

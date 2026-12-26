import type { Member } from './api.ts';

/** A care reading taken before the latest call no longer says whether to call now. */
export function hasFreshUrgency(m: Member): boolean {
  return (
    m.care != null &&
    typeof m.care.callNowProb === 'number' &&
    (m.lastCalledAt === null || m.care.updatedAt >= m.lastCalledAt)
  );
}

/** Prism-scored members first (highest first), then longest since a call; never-called counts as longest. */
export function sortByUrgency(members: Member[]): Member[] {
  return [...members].sort((a, b) => {
    const aFresh = hasFreshUrgency(a);
    const bFresh = hasFreshUrgency(b);
    if (aFresh !== bFresh) return aFresh ? -1 : 1;
    if (aFresh && bFresh) {
      const diff = (b.care?.callNowProb ?? 0) - (a.care?.callNowProb ?? 0);
      if (diff !== 0) return diff;
    }
    const aDays = a.daysSinceLastCall ?? Number.MAX_SAFE_INTEGER;
    const bDays = b.daysSinceLastCall ?? Number.MAX_SAFE_INTEGER;
    return bDays - aDays;
  });
}

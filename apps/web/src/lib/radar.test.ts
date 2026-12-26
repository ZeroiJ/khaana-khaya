import assert from 'node:assert/strict';
import test from 'node:test';
import type { Member } from './api.ts';
import { hasFreshUrgency, sortByUrgency } from './radar.ts';

function member(id: string, days: number | null, prob?: number | null, careAt = 1000): Member {
  return {
    id,
    circleId: 'default',
    name: id,
    relation: '',
    phoneNumber: '',
    preferredLanguage: 'hi-IN',
    lastCalledAt: days === null ? null : 500,
    daysSinceLastCall: days,
    hasWhisper: false,
    whisperText: null,
    whisperUpdatedAt: null,
    care:
      prob === undefined
        ? null
        : {
            quotedHealthRaw: null,
            quotedHealthEnglish: null,
            pendingPromises: [],
            urgencyChoice: null,
            callNowProb: prob,
            updatedAt: careAt,
          },
  };
}

const ids = (list: Member[]) => sortByUrgency(list).map((m) => m.id);

test('without Prism data, sorts by days since last call with never-called first', () => {
  assert.deepEqual(ids([member('a', 2), member('b', null), member('c', 8)]), ['b', 'c', 'a']);
});

test('Prism-scored members come first, highest probability on top', () => {
  assert.deepEqual(ids([member('a', 20), member('b', 1, 0.3), member('c', 2, 0.9)]), ['c', 'b', 'a']);
});

test('a score older than the last call, or a null score, is ignored', () => {
  assert.equal(hasFreshUrgency(member('a', 0, 0.9, 400)), false);
  assert.equal(hasFreshUrgency(member('a', 0, null)), false);
  assert.deepEqual(ids([member('called', 0, 0.9, 400), member('b', 3)]), ['b', 'called']);
});

test('does not mutate its input', () => {
  const list = [member('a', 1), member('b', 5)];
  sortByUrgency(list);
  assert.equal(list[0].id, 'a');
});

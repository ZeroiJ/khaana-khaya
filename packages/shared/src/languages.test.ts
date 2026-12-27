import test from 'node:test';
import assert from 'node:assert/strict';
import {
  daysSinceLastCall,
  getLanguageCode,
  hasFreshCareState,
  isSupportedLanguageCode,
  SARVAM_LANGUAGES,
  sortMembersByUrgency,
} from './languages.ts';

test('SARVAM_LANGUAGES contains all 11 supported languages', () => {
  assert.equal(SARVAM_LANGUAGES.length, 11);
  for (const lang of ['hi-IN', 'bn-IN', 'gu-IN', 'kn-IN', 'ml-IN', 'mr-IN', 'od-IN', 'pa-IN', 'ta-IN', 'te-IN', 'en-IN']) {
    assert.equal(isSupportedLanguageCode(lang), true, `Expected ${lang} to be supported`);
  }
});

test('getLanguageCode maps Odia between or-IN and od-IN per Sarvam API', () => {
  assert.equal(getLanguageCode('od-IN', 'dictate'), 'or-IN');
  assert.equal(getLanguageCode('od-IN', 'realtime_stt'), 'or-IN');
  assert.equal(getLanguageCode('od-IN', 'stt_rest'), 'od-IN');
  assert.equal(getLanguageCode('od-IN', 'tts'), 'od-IN');
  assert.equal(getLanguageCode('od-IN', 'translate'), 'od-IN');
  assert.equal(getLanguageCode('od-IN', 'cloning'), 'od-IN');

  assert.equal(getLanguageCode('or-IN', 'tts'), 'od-IN');
  assert.equal(getLanguageCode('or-IN', 'dictate'), 'or-IN');
  assert.equal(getLanguageCode('hi-IN', 'dictate'), 'hi-IN');
  assert.equal(getLanguageCode('en-IN', 'tts'), 'en-IN');
});

test('daysSinceLastCall calculates whole elapsed days safely', () => {
  const now = 1_700_000_000_000;
  const day = 86_400_000;

  assert.equal(daysSinceLastCall(null, now), null);
  assert.equal(daysSinceLastCall(undefined, now), null);
  assert.equal(daysSinceLastCall(now - 30 * 60 * 1000, now), 0);
  assert.equal(daysSinceLastCall(now - 5 * day - 1000, now), 5);
  assert.equal(daysSinceLastCall(now + 10_000, now), 0);
});

test('sortMembersByUrgency ranks today > this_week > can_wait > unscored with tie-breakers', () => {
  const input = [
    { id: 'unscored', daysSinceLastCall: 10, careState: null },
    { id: 'wait', daysSinceLastCall: 1, careState: { urgencyChoice: 'can_wait' as const, callNowProb: 0.2 } },
    { id: 'week', daysSinceLastCall: 4, careState: { urgencyChoice: 'this_week' as const, callNowProb: 0.7 } },
    { id: 'today-low', daysSinceLastCall: 8, careState: { urgencyChoice: 'today' as const, callNowProb: 0.68 } },
    { id: 'today-high', daysSinceLastCall: 6, careState: { urgencyChoice: 'today' as const, callNowProb: 0.91 } },
  ];

  const sorted = sortMembersByUrgency(input);
  assert.deepEqual(
    sorted.map((m) => m.id),
    ['today-high', 'today-low', 'week', 'wait', 'unscored'],
  );
});

test('hasFreshCareState ignores stale pre-call Prism urgency after a call is logged', () => {
  const staleMember = {
    id: 'called-recently',
    lastCalledAt: 2_000,
    daysSinceLastCall: 0,
    careState: { urgencyChoice: 'today' as const, callNowProb: 0.95, updatedAt: 1_000 },
  };
  const freshMember = {
    id: 'fresh-week',
    lastCalledAt: 1_000,
    daysSinceLastCall: 4,
    careState: { urgencyChoice: 'this_week' as const, callNowProb: 0.7, updatedAt: 2_500 },
  };

  assert.equal(hasFreshCareState(staleMember), false);
  assert.equal(hasFreshCareState(freshMember), true);
  assert.equal(hasFreshCareState({ lastCalledAt: null, careState: null }), false);

  const ranked = sortMembersByUrgency([staleMember, freshMember]);
  assert.deepEqual(
    ranked.map((m) => m.id),
    ['fresh-week', 'called-recently'],
  );
});

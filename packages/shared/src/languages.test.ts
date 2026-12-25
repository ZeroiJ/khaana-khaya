import test from 'node:test';
import assert from 'node:assert/strict';
import {
  daysSinceLastCall,
  getLanguageCode,
  isSupportedLanguageCode,
  SARVAM_LANGUAGES,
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

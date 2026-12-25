import test from 'node:test';
import assert from 'node:assert/strict';
import {
  checkRateLimit,
  MAX_AUDIO_BYTES,
  parseByteRange,
  type RateBucketEntry,
  validateAudioUpload,
  validateMemberInput,
  validateSourceLang,
} from './lib/validation.ts';

test('validateMemberInput enforces required fields and normalizes Odia', () => {
  const bad = validateMemberInput({ name: '', relation: 'Mother', phoneNumber: '12345', preferredLanguage: 'hi-IN' });
  assert.equal(bad.ok, false);

  const badLang = validateMemberInput({ name: 'Maa', relation: 'Mother', phoneNumber: '12345', preferredLanguage: 'xx-XX' });
  assert.equal(badLang.ok, false);

  const ok = validateMemberInput({
    name: ' Mausi ',
    relation: ' Aunt ',
    phoneNumber: ' +919800000000 ',
    preferredLanguage: 'or-IN',
  });
  assert.equal(ok.ok, true);
  if (ok.ok) {
    assert.equal(ok.data.name, 'Mausi');
    assert.equal(ok.data.preferredLanguage, 'od-IN');
  }
});

test('validateSourceLang accepts auto and supported language codes', () => {
  assert.equal(validateSourceLang(null), 'auto');
  assert.equal(validateSourceLang('auto'), 'auto');
  assert.equal(validateSourceLang('or-IN'), 'od-IN');
  assert.equal(validateSourceLang('hi-IN'), 'hi-IN');
  assert.equal(validateSourceLang('fr-FR'), null);
});

test('validateAudioUpload validates emptiness, size limit, and Safari/Chrome filenames', () => {
  assert.equal(validateAudioUpload(null).ok, false);
  assert.equal(validateAudioUpload(new Blob([], { type: 'audio/mp4' })).ok, false);

  const oversized = new Blob([new Uint8Array(MAX_AUDIO_BYTES + 1)], { type: 'audio/webm' });
  assert.equal(validateAudioUpload(oversized).ok, false);

  const safariClip = new Blob([new Uint8Array([1, 2, 3])], { type: 'audio/mp4' });
  const resSafari = validateAudioUpload(safariClip);
  assert.equal(resSafari.ok, true);
  if (resSafari.ok) assert.equal(resSafari.filename, 'clip.mp4');

  const chromeClip = new Blob([new Uint8Array([1, 2, 3])], { type: 'audio/webm;codecs=opus' });
  const resChrome = validateAudioUpload(chromeClip);
  assert.equal(resChrome.ok, true);
  if (resChrome.ok) assert.equal(resChrome.filename, 'clip.webm');
});

test('parseByteRange handles Safari audio Range probes', () => {
  assert.deepEqual(parseByteRange('bytes=0-1', 1024), { start: 0, end: 1 });
  assert.deepEqual(parseByteRange('bytes=100-', 1024), { start: 100, end: 1023 });
  assert.deepEqual(parseByteRange('bytes=-10', 100), { start: 90, end: 99 });
  assert.equal(parseByteRange('bytes=2000-2005', 1024), null);
});

test('checkRateLimit enforces fixed-window limits and resets after window', () => {
  const buckets = new Map<string, RateBucketEntry>();
  const t0 = 1_000_000;

  assert.equal(checkRateLimit(buckets, '1.2.3.4', 2, 60_000, t0).allowed, true);
  assert.equal(checkRateLimit(buckets, '1.2.3.4', 2, 60_000, t0 + 1000).allowed, true);
  const blocked = checkRateLimit(buckets, '1.2.3.4', 2, 60_000, t0 + 2000);
  assert.equal(blocked.allowed, false);
  assert.ok(blocked.retryAfterSec >= 57);

  assert.equal(checkRateLimit(buckets, '1.2.3.4', 2, 60_000, t0 + 60_001).allowed, true);
});

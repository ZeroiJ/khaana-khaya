import test from 'node:test';
import assert from 'node:assert/strict';
import {
  checkRateLimit,
  hashTokenSha256,
  isValidSparkToken,
  MAX_AUDIO_BYTES,
  MAX_CONTACTS_PER_CIRCLE,
  MAX_CUES_PER_MEMBER,
  MAX_GROUP_MEMBERS,
  MAX_GROUPS_PER_CIRCLE,
  parseByteRange,
  parseJsonSafely,
  parseSegmentIndex,
  type RateBucketEntry,
  sanitizeCallTranscript,
  validateAddaGenerateInput,
  validateAudioUpload,
  validateCallDropSession,
  validateCallStartInput,
  validateCircleCreateInput,
  validateCircleLoginInput,
  validateCoveredCueIds,
  validateCueReplaceInput,
  validateGroupJoinInput,
  validateMemberInput,
  validateResolvePromiseInput,
  validateSourceLang,
  validateSparkCreateInput,
  verifyQuotedHealthRaw,
} from './lib/validation.ts';
import {
  buildSparkPrompts,
  buildWhisperPrompts,
  dictateOrTranscribe,
  getCalmSpeaker,
  summarizeCallToSingleCue,
} from './lib/sarvam.ts';
import { SARVAM_LANGUAGES } from '@khaana/shared';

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

test('validateSparkCreateInput validates memberId and customQuestion bounds', () => {
  assert.equal(validateSparkCreateInput({}).ok, false);
  assert.equal(validateSparkCreateInput({ memberId: '   ' }).ok, false);

  const tooLong = 'x'.repeat(281);
  assert.equal(validateSparkCreateInput({ memberId: 'member-maa', customQuestion: tooLong }).ok, false);

  const blankCustom = validateSparkCreateInput({ memberId: 'member-maa', customQuestion: '   ' });
  assert.equal(blankCustom.ok, true);
  if (blankCustom.ok) assert.equal(blankCustom.data.customQuestion, undefined);

  const valid = validateSparkCreateInput({
    memberId: ' member-dadi ',
    customQuestion: ' How is your knee feeling today? ',
  });
  assert.equal(valid.ok, true);
  if (valid.ok) {
    assert.equal(valid.data.memberId, 'member-dadi');
    assert.equal(valid.data.customQuestion, 'How is your knee feeling today?');
  }
});

test('isValidSparkToken enforces URL-safe high-entropy tokens', () => {
  assert.equal(isValidSparkToken(undefined), false);
  assert.equal(isValidSparkToken('short'), false);
  assert.equal(isValidSparkToken('bad/token/with/slashes'), false);
  assert.equal(isValidSparkToken(crypto.randomUUID()), true);
});

test('validateCallStartInput and validateCallDropSession enforce registered-call capture guards', () => {
  assert.equal(validateCallStartInput({}).ok, false);
  assert.equal(validateCallStartInput({ memberId: '   ' }).ok, false);
  assert.deepEqual(validateCallStartInput({ memberId: ' member-maa ' }), {
    ok: true,
    memberId: 'member-maa',
  });

  // Regular notes do not require a call session.
  assert.equal(validateCallDropSession({ kind: 'note', aboutMemberId: 'member-maa' }).ok, true);

  // Call capture requires an active call_sessions row matching aboutMemberId.
  const missingSession = validateCallDropSession({
    kind: 'call_capture',
    callSessionId: '',
    aboutMemberId: 'member-maa',
  });
  assert.equal(missingSession.ok, false);
  if (!missingSession.ok) assert.equal(missingSession.status, 400);

  const endedSession = validateCallDropSession({
    kind: 'call_capture',
    callSessionId: 'call-123',
    session: { member_id: 'member-maa', status: 'ended' },
    aboutMemberId: 'member-maa',
  });
  assert.equal(endedSession.ok, false);
  if (!endedSession.ok) assert.equal(endedSession.status, 403);

  const mismatchedMember = validateCallDropSession({
    kind: 'call_capture',
    callSessionId: 'call-123',
    session: { member_id: 'member-dadi', status: 'active' },
    aboutMemberId: 'member-maa',
  });
  assert.equal(mismatchedMember.ok, false);
  if (!mismatchedMember.ok) assert.equal(mismatchedMember.status, 403);

  const validActive = validateCallDropSession({
    kind: 'call_capture',
    callSessionId: 'call-123',
    session: { member_id: 'member-maa', status: 'active' },
    aboutMemberId: 'member-maa',
  });
  assert.equal(validActive.ok, true);
});

test('parseJsonSafely strips think tags and markdown code fences', () => {
  const raw = '<think>reasoning here</think>\n```json\n{"healthQuoteRaw": null, "pendingPromises": ["Call Papa"]}\n```';
  const parsed = parseJsonSafely<{ healthQuoteRaw: string | null; pendingPromises: string[] }>(raw);
  assert.deepEqual(parsed, { healthQuoteRaw: null, pendingPromises: ['Call Papa'] });
  assert.equal(parseJsonSafely('not json at all'), null);
});

test('verifyQuotedHealthRaw grounds verbatim quotes and rejects hallucinations', () => {
  const transcripts = [
    'गुडघ्यात थोडं दुखतंय मंगळवारपासून, पण औषध घेतलंय.',
    'She mentioned mild backache after walking.',
  ];

  assert.equal(
    verifyQuotedHealthRaw('गुडघ्यात थोडं दुखतंय मंगळवारपासून', transcripts),
    'गुडघ्यात थोडं दुखतंय मंगळवारपासून',
  );
  assert.equal(
    verifyQuotedHealthRaw('MILD BACKACHE AFTER WALKING', transcripts),
    'MILD BACKACHE AFTER WALKING',
  );
  assert.equal(verifyQuotedHealthRaw('Needs immediate knee surgery', transcripts), null);
  assert.equal(verifyQuotedHealthRaw('ok', transcripts), null);
});

test('validateResolvePromiseInput, validateAddaGenerateInput, and parseSegmentIndex enforce bounds', () => {
  assert.deepEqual(validateResolvePromiseInput({ index: 0 }), { ok: true, index: 0 });
  assert.deepEqual(validateResolvePromiseInput({ promise: ' Book tickets ' }), {
    ok: true,
    promise: 'Book tickets',
  });
  assert.equal(validateResolvePromiseInput({ index: -1 }).ok, false);
  assert.equal(validateResolvePromiseInput({}).ok, false);

  assert.deepEqual(validateAddaGenerateInput(null), { ok: true, targetLang: 'hi-IN' });
  assert.deepEqual(validateAddaGenerateInput({ targetLang: 'or-IN' }), {
    ok: true,
    targetLang: 'od-IN',
  });
  assert.equal(validateAddaGenerateInput({ targetLang: 'xx-XX' }).ok, false);

  assert.equal(parseSegmentIndex('0', 4), 0);
  assert.equal(parseSegmentIndex('3', 4), 3);
  assert.equal(parseSegmentIndex('4', 4), null);
  assert.equal(parseSegmentIndex('-1', 4), null);
  assert.equal(parseSegmentIndex('1a', 4), null);
});

test('getCalmSpeaker maps all 11 Sarvam languages and or-IN to calm conversational voices', () => {
  for (const lang of SARVAM_LANGUAGES) {
    const speaker = getCalmSpeaker(lang.code);
    assert.ok(speaker.length > 0 && speaker !== 'shubh_enhi_ads', `Bad speaker for ${lang.code}`);
  }
  assert.equal(getCalmSpeaker('hi-IN'), 'shubh_enhi_companion');
  assert.equal(getCalmSpeaker('en-IN'), 'simran_en_conversation');
  assert.equal(getCalmSpeaker('mr-IN'), 'ishita_mr_conversational');
  assert.equal(getCalmSpeaker('or-IN'), 'rashmita_or_companion');
  assert.equal(getCalmSpeaker('od-IN'), 'rashmita_or_companion');
});

test('v0.5.0 quotas and circle/group/cue validators enforce bounds', async () => {
  assert.equal(MAX_CONTACTS_PER_CIRCLE, 5);
  assert.equal(MAX_GROUPS_PER_CIRCLE, 2);
  assert.equal(MAX_GROUP_MEMBERS, 12);
  assert.equal(MAX_CUES_PER_MEMBER, 5);

  assert.equal(validateCircleCreateInput({ ownerName: '' }).ok, false);
  assert.deepEqual(validateCircleCreateInput({ ownerName: ' Sujal ' }), {
    ok: true,
    ownerName: 'Sujal',
  });

  assert.equal(validateCircleLoginInput({ creatorKey: 'short' }).ok, false);
  assert.equal(
    validateCircleLoginInput({ creatorKey: 'khaya-1234567890abcdef' }).ok,
    true,
  );

  assert.equal(validateGroupJoinInput({ displayName: '', preferredLanguage: 'hi-IN' }).ok, false);
  assert.equal(
    validateGroupJoinInput({ displayName: 'Buaji', preferredLanguage: 'xx-XX' }).ok,
    false,
  );
  assert.deepEqual(
    validateGroupJoinInput({ displayName: ' Buaji ', preferredLanguage: 'or-IN' }),
    { ok: true, displayName: 'Buaji', preferredLanguage: 'od-IN' },
  );

  const h1 = await hashTokenSha256('khaya-test-secret');
  const h2 = await hashTokenSha256('khaya-test-secret');
  const h3 = await hashTokenSha256('khaya-other-secret');
  assert.equal(h1.length, 64);
  assert.equal(h1, h2);
  assert.notEqual(h1, h3);

  assert.deepEqual(
    validateCoveredCueIds(['cue-2', 'cue-999', 'cue-2', 'cue-1'], ['cue-1', 'cue-2']),
    ['cue-2', 'cue-1'],
  );
  assert.deepEqual(validateCoveredCueIds('bad', ['cue-1']), []);

  assert.equal(validateCueReplaceInput({ deleteDropId: '' }).ok, false);
  const replaceOk = validateCueReplaceInput({
    deleteDropId: ' drop-old ',
    draft: { cleanText: ' Asked about Maa medicine ', sourceLang: 'or-IN' },
  });
  assert.equal(replaceOk.ok, true);
  if (replaceOk.ok) {
    assert.equal(replaceOk.deleteDropId, 'drop-old');
    assert.equal(replaceOk.draft.sourceLang, 'od-IN');
    assert.equal(replaceOk.draft.englishCanonicalText, 'Asked about Maa medicine');
  }
});

test('buildWhisperPrompts speaks to the user using relation without memberName', () => {
  const { systemPrompt, userPrompt } = buildWhisperPrompts({
    relation: 'Grandmother',
    drops: [
      {
        cleanText: 'गुडघ्यात थोडं दुखतंय मंगळवारपासून, पण औषध घेतलंय.',
        englishCanonicalText: 'Knee has been aching a bit since Tuesday, though I took medicine.',
      },
    ],
  });

  assert.match(systemPrompt, /Speak TO THE USER, never to the relative/);
  assert.match(systemPrompt, /तुम्ही \/ त्यांना \/ त्यांचे/);
  assert.match(systemPrompt, /आप \/ उन्हें \/ उनके/);
  assert.match(userPrompt, /Relation: your grandmother/);
  assert.equal(userPrompt.includes('Dadi'), false);
});

test('buildSparkPrompts speaks to recipient in second person without memberName', () => {
  const { systemPrompt, userPrompt } = buildSparkPrompts({
    relation: 'Grandmother',
    memberName: 'Dadi',
    drops: [
      {
        cleanText: 'गुडघ्यात थोडं दुखतंय.',
        englishCanonicalText: 'Knee has been aching a bit.',
      },
    ],
  });

  assert.match(systemPrompt, /second person \("you"\)/);
  assert.match(systemPrompt, /तुम्ही \/ त्यांना \/ त्यांचे/);
  assert.match(systemPrompt, /आप \/ उन्हें \/ उनके/);
  assert.match(systemPrompt, /Never start with or use names/);
  assert.match(userPrompt, /Relation: Grandmother/);
  assert.equal(userPrompt.includes('Dadi'), false);
});

test('sanitizeCallTranscript trims, caps at 8000 chars, and rejects non-strings', () => {
  assert.equal(sanitizeCallTranscript('  hello  '), 'hello');
  assert.equal(sanitizeCallTranscript('x'.repeat(9000)).length, 8000);
  assert.equal(sanitizeCallTranscript(42), '');
  assert.equal(sanitizeCallTranscript(undefined), '');
});

test('dictateOrTranscribe does not call saaras:v4 for non-degraded empty silence', async () => {
  const originalFetch = globalThis.fetch;
  const calls: string[] = [];
  let dictatePayload: Record<string, unknown> = { transcript: '', text: '', language_code: null };

  globalThis.fetch = (async (url: string | URL | Request) => {
    const href = String(url);
    calls.push(href);
    if (href.includes('/v2/dictate')) {
      return new Response(JSON.stringify(dictatePayload), {
        status: 200,
        headers: { 'Content-Type': 'application/json' },
      });
    }
    return new Response(JSON.stringify({ transcript: 'fallback words', language_code: 'hi-IN' }), {
      status: 200,
      headers: { 'Content-Type': 'application/json' },
    });
  }) as typeof fetch;

  try {
    const silent = await dictateOrTranscribe(
      'test-key',
      new Blob(['fake-audio']),
      'clip.webm',
      'auto',
    );
    assert.equal(silent.cleanText, '');
    assert.equal(silent.usedFallback, false);
    assert.deepEqual(calls, ['https://api.sarvam.ai/v2/dictate']);

    // Degraded Dictate results still fall back to saaras:v4 exactly once.
    calls.length = 0;
    dictatePayload = { transcript: '', text: '', language_code: null, degraded: { reason: 'no_speech' } };
    const degraded = await dictateOrTranscribe(
      'test-key',
      new Blob(['fake-audio']),
      'clip.webm',
      'auto',
    );
    assert.equal(degraded.cleanText, 'fallback words');
    assert.equal(degraded.usedFallback, true);
    assert.equal(calls.length, 2);
    assert.match(calls[1], /speech-to-text/);
  } finally {
    globalThis.fetch = originalFetch;
  }
});

test('summarizeCallToSingleCue parses strict JSON and falls back to clipped text', async () => {
  const originalFetch = globalThis.fetch;
  let chatContent =
    '{"cueRaw":"Knee pain since Tuesday; medicine taken.","cueEnglish":"Knee has been aching since Tuesday, though medicine was taken.","detectedLang":"mr-IN"}';

  globalThis.fetch = (async (_url: string | URL | Request) => {
    return new Response(
      JSON.stringify({ choices: [{ message: { content: chatContent } }] }),
      { status: 200, headers: { 'Content-Type': 'application/json' } },
    );
  }) as typeof fetch;

  try {
    const summary = await summarizeCallToSingleCue(
      'test-key',
      'गुडघ्यात दुखतंय पण औषध घेतलंय.',
      'Grandmother',
    );
    assert.equal(summary.cueEnglish.includes('Knee has been aching'), true);
    assert.equal(summary.detectedLang, 'mr-IN');
    assert.ok(summary.cueRaw.length <= 220);
    assert.ok(summary.cueEnglish.length <= 220);

    chatContent = 'not json at all';
    const fallback = await summarizeCallToSingleCue('test-key', 'Exact spoken words here.', 'Mother');
    assert.equal(fallback.cueRaw, 'Exact spoken words here.');
    assert.equal(fallback.cueEnglish, 'Exact spoken words here.');
  } finally {
    globalThis.fetch = originalFetch;
  }
});

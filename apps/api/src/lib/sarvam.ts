import { getLanguageCode, normalizeLanguageCode, type UrgencyChoice } from '@khaana/shared';
import { MAX_WHISPER_MP3_BYTES, parseJsonSafely, validateCoveredCueIds, verifyQuotedHealthRaw } from './validation.ts';

const SARVAM_BASE = 'https://api.sarvam.ai';

export class SarvamApiError extends Error {
  readonly status: number;
  readonly endpoint: string;

  constructor(endpoint: string, status: number, detail: string) {
    super(`Sarvam ${endpoint} failed (${status}): ${detail.slice(0, 240)}`);
    this.status = status;
    this.endpoint = endpoint;
  }
}

function authHeaders(apiKey: string): Record<string, string> {
  if (!apiKey) {
    throw new Error('SARVAM_API_KEY is not configured');
  }
  return { 'api-subscription-key': apiKey };
}

interface DictateResponse {
  transcript?: string;
  text?: string;
  language_code?: string | null;
  degraded?: unknown;
}

export async function dictateClip(
  apiKey: string,
  file: Blob,
  filename: string,
  lang: string,
): Promise<DictateResponse> {
  const form = new FormData();
  form.append('file', file, filename);
  form.append('language_code', lang === 'auto' ? 'auto' : getLanguageCode(lang, 'dictate'));

  const res = await fetch(`${SARVAM_BASE}/v2/dictate`, {
    method: 'POST',
    headers: authHeaders(apiKey),
    body: form,
  });
  if (!res.ok) {
    throw new SarvamApiError('/v2/dictate', res.status, await res.text());
  }
  return (await res.json()) as DictateResponse;
}

interface SttRestResponse {
  transcript?: string;
  language_code?: string | null;
}

export async function transcribeClip(
  apiKey: string,
  file: Blob,
  filename: string,
  lang: string,
): Promise<SttRestResponse> {
  const form = new FormData();
  form.append('file', file, filename);
  form.append('model', 'saaras:v4');
  form.append('mode', 'codemix');
  form.append('language_code', lang === 'auto' ? 'unknown' : getLanguageCode(lang, 'stt_rest'));

  const res = await fetch(`${SARVAM_BASE}/speech-to-text`, {
    method: 'POST',
    headers: authHeaders(apiKey),
    body: form,
  });
  if (!res.ok) {
    throw new SarvamApiError('/speech-to-text', res.status, await res.text());
  }
  return (await res.json()) as SttRestResponse;
}

export interface SttResult {
  rawTranscript: string;
  cleanText: string;
  sourceLang: string;
  usedFallback: boolean;
}

export async function dictateOrTranscribe(
  apiKey: string,
  file: Blob,
  filename: string,
  requestedLang: string,
): Promise<SttResult> {
  const fallbackLang = requestedLang !== 'auto' ? normalizeLanguageCode(requestedLang) : 'hi-IN';

  try {
    const dictated = await dictateClip(apiKey, file, filename, requestedLang);
    const cleanText = (dictated.text ?? '').trim();
    const isDegraded = dictated.degraded != null && dictated.degraded !== false;

    // Non-degraded empty text is real silence — returning here avoids a second (saaras) credit.
    if (!isDegraded) {
      const detected = dictated.language_code && dictated.language_code !== 'unknown'
        ? normalizeLanguageCode(dictated.language_code)
        : fallbackLang;
      return {
        rawTranscript: (dictated.transcript ?? cleanText).trim() || cleanText,
        cleanText,
        sourceLang: detected,
        usedFallback: false,
      };
    }
  } catch (err) {
    console.warn('Dictate failed, falling back to Saaras v4:', err);
  }

  const stt = await transcribeClip(apiKey, file, filename, requestedLang);
  const transcript = (stt.transcript ?? '').trim();
  const detected = stt.language_code && stt.language_code !== 'unknown'
    ? normalizeLanguageCode(stt.language_code)
    : fallbackLang;

  return {
    rawTranscript: transcript,
    cleanText: transcript,
    sourceLang: detected,
    usedFallback: true,
  };
}

/** Single-credit STT only (no Dictate call beforehand). Empty transcript is a valid result. */
export async function transcribeSpeechOnly(
  apiKey: string,
  file: Blob,
  filename: string,
  requestedLang = 'auto',
): Promise<{ transcript: string; sourceLang: string }> {
  const stt = await transcribeClip(apiKey, file, filename, requestedLang);
  const transcript = (stt.transcript ?? '').trim();
  const sourceLang =
    stt.language_code && stt.language_code !== 'unknown'
      ? normalizeLanguageCode(stt.language_code)
      : requestedLang === 'auto'
        ? 'unknown'
        : normalizeLanguageCode(requestedLang);
  return { transcript, sourceLang };
}

export type MayuraMode =
  | 'modern-colloquial'
  | 'classic-colloquial'
  | 'formal'
  | 'code-mixed';

export async function translateText(
  apiKey: string,
  input: string,
  targetLang: string,
  mode: MayuraMode = 'modern-colloquial',
): Promise<string> {
  const clipped = input.trim().slice(0, 1000);
  if (!clipped) return '';

  const res = await fetch(`${SARVAM_BASE}/translate`, {
    method: 'POST',
    headers: {
      ...authHeaders(apiKey),
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({
      input: clipped,
      source_language_code: 'auto',
      target_language_code: getLanguageCode(targetLang, 'translate'),
      model: 'mayura:v1',
      mode,
    }),
  });
  if (!res.ok) {
    throw new SarvamApiError('/translate', res.status, await res.text());
  }
  const data = (await res.json()) as { translated_text?: string };
  return (data.translated_text ?? '').trim() || clipped;
}

export interface WhisperDropInput {
  cleanText: string;
  englishCanonicalText: string;
}

function cleanChatText(raw: string): string {
  return raw
    .replace(/<think>[\s\S]*?<\/think>/gi, '')
    .replace(/[*_`#"]/g, '')
    .replace(/\s+/g, ' ')
    .trim();
}

async function callSarvamChatRaw(
  apiKey: string,
  systemPrompt: string,
  userPrompt: string,
  opts: { maxTokens: number; temperature: number; emptyError: string },
): Promise<string> {
  const res = await fetch(`${SARVAM_BASE}/v2/chat/completions`, {
    method: 'POST',
    headers: {
      ...authHeaders(apiKey),
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({
      model: 'sarvam-105b-conversations',
      temperature: opts.temperature,
      max_tokens: opts.maxTokens,
      messages: [
        { role: 'system', content: systemPrompt },
        { role: 'user', content: userPrompt },
      ],
    }),
  });
  if (!res.ok) {
    throw new SarvamApiError('/v2/chat/completions', res.status, await res.text());
  }

  const data = (await res.json()) as {
    choices?: Array<{ message?: { content?: string } }>;
  };
  const content = (data.choices?.[0]?.message?.content ?? '').trim();
  if (!content) {
    throw new Error(opts.emptyError);
  }
  return content;
}

async function callSarvamChat(
  apiKey: string,
  systemPrompt: string,
  userPrompt: string,
  opts: { maxTokens: number; temperature: number; maxChars: number; emptyError: string },
): Promise<string> {
  const raw = await callSarvamChatRaw(apiKey, systemPrompt, userPrompt, opts);
  const cleaned = cleanChatText(raw);
  if (!cleaned) {
    throw new Error(opts.emptyError);
  }
  return cleaned.slice(0, opts.maxChars);
}

const RESPECTFUL_PRONOUN_RULE =
  'Use consistent respectful/plural elder pronouns in every sentence (Marathi: तुम्ही / त्यांना / त्यांचे, never mixing casual तू / तिला / तुझा; Hindi: आप / उन्हें / उनके, never तू / उसे). ';

export function buildWhisperPrompts(opts: {
  relation: string;
  drops: WhisperDropInput[];
}): { systemPrompt: string; userPrompt: string } {
  const notes = opts.drops
    .slice(0, 5)
    .map((d, idx) => `${idx + 1}. ${d.englishCanonicalText || d.cleanText}`)
    .join('\n');

  const relation = opts.relation.trim().toLowerCase() || 'relative';

  return {
    systemPrompt:
      'You remind the user what to ask before they call a relative. Speak TO THE USER, never to the relative. ' +
      "Call the relative 'your grandmother', 'your father', 'your mother', etc., never by name. " +
      'Example: Ask your grandmother how her knee is feeling, and whether the medicine helped. ' +
      RESPECTFUL_PRONOUN_RULE +
      'Output exactly 2 warm, natural spoken sentences (25 words max total), plain text only, no markdown or emojis. ' +
      'NEVER include relative time phrases like today, yesterday, last week, recently, or day counts because the audio is cached for future days.',
    userPrompt:
      `Relation: your ${relation}\n` +
      `Recent notes:\n${notes}\n\n` +
      'Write the timeless 2-sentence reminder speaking TO THE USER:',
  };
}

export async function generateWhisperScript(
  apiKey: string,
  opts: { relation: string; drops: WhisperDropInput[] },
): Promise<string> {
  const { systemPrompt, userPrompt } = buildWhisperPrompts(opts);

  return callSarvamChat(apiKey, systemPrompt, userPrompt, {
    maxTokens: 220,
    temperature: 0.4,
    maxChars: 400,
    emptyError: 'Sarvam 105B returned an empty whisper script.',
  });
}

export function buildSparkPrompts(opts: {
  relation: string;
  drops: WhisperDropInput[];
  // Ignored: names like "Dadi"/"Maa" get mistranslated (दादा / Ma'am) by Mayura.
  memberName?: string;
}): { systemPrompt: string; userPrompt: string } {
  const notes = opts.drops
    .slice(0, 5)
    .map((d, idx) => `${idx + 1}. ${d.englishCanonicalText || d.cleanText}`)
    .join('\n');

  return {
    systemPrompt:
      'You write a single warm family story prompt ("Chai Spark") sent directly to the recipient for a quick voice reply. ' +
      'Speak directly to the recipient in second person ("you"). Never start with or use names or English/Romanized kinship titles like "Dadi", "Nani", "Maa", "Papa", or "Dada". ' +
      RESPECTFUL_PRONOUN_RULE +
      'Output exactly 1 warm, conversational sentence (180 characters max), plain text only, no markdown, quotes, or emojis.',
    userPrompt: notes
      ? `Relation: ${opts.relation}\nRecent context:\n${notes}\n\nWrite 1 gentle question they would enjoy answering in a 20-second voice note, speaking directly to them as "you":`
      : `Relation: ${opts.relation}\nNo recent notes yet.\n\nWrite 1 warm everyday question about food, health, or a favorite memory they can answer in 20 seconds, speaking directly to them as "you":`,
  };
}

export async function generateSparkQuestion(
  apiKey: string,
  opts: { relation: string; drops: WhisperDropInput[]; memberName?: string },
): Promise<string> {
  const fallbackDefault = 'What is one small moment or good meal you enjoyed this week?';
  try {
    const { systemPrompt, userPrompt } = buildSparkPrompts(opts);
    const question = await callSarvamChat(apiKey, systemPrompt, userPrompt, {
      maxTokens: 140,
      temperature: 0.5,
      maxChars: 180,
      emptyError: 'Sarvam 105B returned an empty spark question.',
    });
    return question || fallbackDefault.slice(0, 180);
  } catch (err) {
    console.warn('Spark question generation failed, using fallback:', err);
    return fallbackDefault.slice(0, 180);
  }
}

const CALM_SPEAKER_BY_LANG: Record<string, string> = {
  'hi-IN': 'shubh_enhi_companion',
  'en-IN': 'simran_en_conversation',
  'mr-IN': 'ishita_mr_conversational',
  'bn-IN': 'roopa_bn_conversational',
  'gu-IN': 'pooja_gu_conversational',
  'kn-IN': 'chaitra_kn_conversation',
  'ml-IN': 'anagha_ml_companion',
  'od-IN': 'rashmita_or_companion',
  'pa-IN': 'anand_pa_conversation',
  'ta-IN': 'gokul_ta_narration',
  'te-IN': 'kavitha_te_conversation',
};

export function getCalmSpeaker(lang: string): string {
  const normalized = normalizeLanguageCode(lang);
  return CALM_SPEAKER_BY_LANG[normalized] ?? 'shubh_enhi_companion';
}

export async function synthesizeWhisperMp3(
  apiKey: string,
  text: string,
  lang: string,
): Promise<Uint8Array> {
  const ttsLang = getLanguageCode(lang, 'tts');
  const res = await fetch(`${SARVAM_BASE}/text-to-speech/stream`, {
    method: 'POST',
    headers: {
      ...authHeaders(apiKey),
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({
      text: text.trim().slice(0, 1000),
      language_code: ttsLang,
      speaker: getCalmSpeaker(ttsLang),
      model: 'bulbul:v4-flash',
      output_audio_codec: 'mp3',
      temperature: 0.25,
      pace: 0.98,
    }),
  });
  if (!res.ok) {
    throw new SarvamApiError('/text-to-speech/stream', res.status, await res.text());
  }

  const bytes = new Uint8Array(await res.arrayBuffer());
  if (bytes.byteLength === 0) {
    throw new Error('Bulbul TTS stream returned empty audio.');
  }
  if (bytes.byteLength > MAX_WHISPER_MP3_BYTES) {
    throw new Error(`Whisper MP3 exceeded 500 KB cache limit (${bytes.byteLength} bytes).`);
  }
  return bytes;
}

export interface CareDropInput {
  id: string;
  kind: string;
  rawTranscript: string;
  cleanText: string;
  englishCanonicalText: string;
}

export interface CareInsights {
  healthQuoteRaw: string | null;
  healthQuoteEnglish: string | null;
  pendingPromises: string[];
}

export async function extractCareInsights(
  apiKey: string,
  opts: { memberName: string; relation: string; drops: CareDropInput[] },
): Promise<CareInsights> {
  const recent = opts.drops.slice(0, 6);
  if (recent.length === 0) {
    return { healthQuoteRaw: null, healthQuoteEnglish: null, pendingPromises: [] };
  }

  const formattedDrops = recent
    .map(
      (d, idx) =>
        `${idx + 1}. [kind=${d.kind}] raw="${d.rawTranscript}" | clean="${d.cleanText}" | english="${d.englishCanonicalText}"`,
    )
    .join('\n');

  try {
    const raw = await callSarvamChatRaw(
      apiKey,
      'You extract care insights from family voice notes as STRICT JSON only (no markdown, no explanation). ' +
        'Return exactly: {"healthQuoteRaw": string | null, "healthQuoteEnglish": string | null, "pendingPromises": string[]}. ' +
        'Rules: (1) healthQuoteRaw MUST be copied verbatim from a raw or clean quote in the notes (never translated or paraphrased), or null if no health/pain/symptom cue exists; never diagnose. ' +
        '(2) healthQuoteEnglish is the plain English translation of that quote, or null if healthQuoteRaw is null. ' +
        '(3) pendingPromises is up to 3 concise unfulfilled action items (<=120 chars each); exclude any promise marked done in debrief notes.',
      `Family member: ${opts.memberName} (${opts.relation})\nLatest notes (newest first):\n${formattedDrops}`,
      { maxTokens: 320, temperature: 0.2, emptyError: 'Empty care insights response.' },
    );

    const parsed = parseJsonSafely<{
      healthQuoteRaw?: unknown;
      healthQuoteEnglish?: unknown;
      pendingPromises?: unknown;
    }>(raw);
    if (!parsed) {
      return { healthQuoteRaw: null, healthQuoteEnglish: null, pendingPromises: [] };
    }

    const transcripts = recent.flatMap((d) => [d.rawTranscript, d.cleanText]);
    const healthQuoteRaw = verifyQuotedHealthRaw(parsed.healthQuoteRaw, transcripts);
    const healthQuoteEnglish =
      healthQuoteRaw && typeof parsed.healthQuoteEnglish === 'string' && parsed.healthQuoteEnglish.trim()
        ? parsed.healthQuoteEnglish.trim().slice(0, 240)
        : null;

    const rawPromises = Array.isArray(parsed.pendingPromises) ? parsed.pendingPromises : [];
    const seen = new Set<string>();
    const pendingPromises: string[] = [];
    for (const item of rawPromises) {
      if (typeof item !== 'string') continue;
      const clean = item.trim().slice(0, 120);
      if (clean && !seen.has(clean.toLowerCase())) {
        seen.add(clean.toLowerCase());
        pendingPromises.push(clean);
        if (pendingPromises.length >= 3) break;
      }
    }

    return { healthQuoteRaw, healthQuoteEnglish, pendingPromises };
  } catch (err) {
    console.warn('extractCareInsights failed, using empty fallback:', err);
    return { healthQuoteRaw: null, healthQuoteEnglish: null, pendingPromises: [] };
  }
}

export interface CarePrismState {
  member: { name: string; relation: string };
  daysSinceLastCall: number | null;
  noteCount: number;
  recentNotesEnglish: string[];
  hasHealthMention: boolean;
  healthMentionEnglish: string | null;
  pendingPromises: string[];
}

export interface CarePrismScores {
  callNowProb: number;
  urgencyChoice: UrgencyChoice;
  emotionalTone: number;
}

export async function scoreCareRadarWithPrism(
  apiKey: string,
  state: CarePrismState,
): Promise<CarePrismScores> {
  const res = await fetch(`${SARVAM_BASE}/v2/systemone`, {
    method: 'POST',
    headers: {
      ...authHeaders(apiKey),
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({
      model: 'sarvam-prism',
      state: JSON.stringify(state),
      questions: {
        call_now: {
          type: 'noul',
          instructions:
            'Should the user call this family member right now based on days since last call, health mentions, and pending promises?',
        },
        urgency: {
          type: 'choice',
          instructions: 'How urgent is calling this family member?',
          criteria: {
            today:
              'Any health/pain mention, overdue promise, or long call gap makes calling today important.',
            this_week:
              'Pending promise or moderate gap calls for checking in within the next few days.',
            can_wait: 'Recently called with no urgent health mentions or overdue promises.',
          },
        },
        emotional_tone: {
          type: 'score',
          instructions: 'Rate the overall emotional tone of the recent family notes.',
          criteria: ['distressed', 'worried', 'neutral', 'warm', 'joyful'],
        },
      },
    }),
  });
  if (!res.ok) {
    throw new SarvamApiError('/v2/systemone', res.status, await res.text());
  }

  const data = (await res.json()) as {
    answers?: {
      call_now?: { noul?: number };
      urgency?: { choice?: string };
      emotional_tone?: { score?: number };
    };
  };

  const noul = data.answers?.call_now?.noul;
  const callNowProb =
    typeof noul === 'number' && Number.isFinite(noul)
      ? Math.round(Math.max(0, Math.min(1, noul)) * 100) / 100
      : 0.5;

  const rawUrgency = data.answers?.urgency?.choice;
  const urgencyChoice: UrgencyChoice =
    rawUrgency === 'today' || rawUrgency === 'this_week' || rawUrgency === 'can_wait'
      ? rawUrgency
      : 'this_week';

  const rawTone = data.answers?.emotional_tone?.score;
  const emotionalTone =
    typeof rawTone === 'number' && Number.isFinite(rawTone)
      ? Math.round(Math.max(0, Math.min(4, rawTone)) * 10) / 10
      : 2;

  return { callNowProb, urgencyChoice, emotionalTone };
}

export interface AddaSegmentDraft {
  speakerLabel: string;
  memberName: string;
  textEnglish: string;
}

export async function generateAddaEpisodeScript(
  apiKey: string,
  notes: Array<{ memberName: string; relation: string; englishCanonicalText: string; kind: string }>,
): Promise<{ title: string; segments: AddaSegmentDraft[] }> {
  const formatted = notes
    .slice(0, 12)
    .map(
      (n, idx) =>
        `${idx + 1}. ${n.memberName} (${n.relation}, ${n.kind}): ${n.englishCanonicalText}`,
    )
    .join('\n');

  const raw = await callSarvamChatRaw(
    apiKey,
    'You write a warm weekly family audio digest ("Sunday Adda") as STRICT JSON only (no markdown). ' +
      'Output: {"title": string, "segments": [{"speakerLabel": string, "memberName": string, "textEnglish": string}]}. ' +
      'Create 3 or 4 short radio-host spoken segments in plain conversational English (NO markdown, NO emojis). ' +
      'Every textEnglish MUST be <= 420 characters.',
    `Recent family circle updates:\n${formatted}`,
    { maxTokens: 600, temperature: 0.5, emptyError: 'Sarvam 105B returned an empty Adda script.' },
  );

  const parsed = parseJsonSafely<{
    title?: unknown;
    segments?: Array<{
      speakerLabel?: unknown;
      memberName?: unknown;
      textEnglish?: unknown;
    }>;
  }>(raw);

  const rawSegments = Array.isArray(parsed?.segments) ? parsed.segments : [];
  const segments: AddaSegmentDraft[] = [];
  for (const seg of rawSegments) {
    if (!seg || typeof seg.textEnglish !== 'string') continue;
    const textEnglish = cleanChatText(seg.textEnglish).slice(0, 420);
    if (!textEnglish) continue;
    segments.push({
      speakerLabel:
        typeof seg.speakerLabel === 'string' && seg.speakerLabel.trim()
          ? cleanChatText(seg.speakerLabel).slice(0, 40)
          : 'Sunday Adda',
      memberName:
        typeof seg.memberName === 'string' && seg.memberName.trim()
          ? cleanChatText(seg.memberName).slice(0, 40)
          : 'Family',
      textEnglish,
    });
    if (segments.length >= 4) break;
  }

  if (segments.length === 0) {
    throw new Error('Could not parse Sunday Adda episode segments. Please try again.');
  }

  const title =
    typeof parsed?.title === 'string' && parsed.title.trim()
      ? cleanChatText(parsed.title).slice(0, 80)
      : 'Sunday Family Adda';

  return { title, segments };
}

export async function matchCoveredCues(
  apiKey: string,
  priorCues: ReadonlyArray<{ id: string; rawTranscript: string; englishCanonicalText: string }>,
  spokenText: string,
): Promise<string[]> {
  if (priorCues.length === 0 || !spokenText.trim()) return [];

  const cueList = priorCues
    .map((c, idx) => `${idx + 1}. id="${c.id}" | note="${c.englishCanonicalText || c.rawTranscript}"`)
    .join('\n');

  try {
    const raw = await callSarvamChatRaw(
      apiKey,
      'You match which saved reminder cues were clearly covered or followed up on during a family phone call. ' +
        'Return STRICT JSON only: {"coveredIds": string[]}. ' +
        'Only include exact IDs from the cue list when the call notes/debrief clearly show that topic was asked about, answered, or completed. If unsure, return [].',
      `Saved cues before the call:\n${cueList}\n\nWhat was spoken/debriefed on the call:\n${spokenText.slice(0, 1500)}`,
      { maxTokens: 180, temperature: 0.1, emptyError: 'Empty cue match response.' },
    );

    const parsed = parseJsonSafely<{ coveredIds?: unknown }>(raw);
    return validateCoveredCueIds(
      parsed?.coveredIds,
      priorCues.map((c) => c.id),
    );
  } catch (err) {
    console.warn('matchCoveredCues failed, returning empty:', err);
    return [];
  }
}

export interface CallCueSummary {
  cueRaw: string;
  cueEnglish: string;
  detectedLang: string;
}

/** Distills a whole call transcript into 1 reminder cue; falls back to clipped source text. */
export async function summarizeCallToSingleCue(
  apiKey: string,
  transcriptsText: string,
  relation: string,
): Promise<CallCueSummary> {
  const source = transcriptsText.trim().slice(0, 8000);
  if (!source) return { cueRaw: '', cueEnglish: '', detectedLang: 'auto' };
  const fallback: CallCueSummary = {
    cueRaw: source.slice(0, 220),
    cueEnglish: source.slice(0, 220),
    detectedLang: 'auto',
  };

  try {
    const raw = await callSarvamChatRaw(
      apiKey,
      'You distill a multi-turn bilingual family phone-call transcript into ONE short reminder cue as STRICT JSON only (no markdown). ' +
        'Return exactly: {"cueRaw": string, "cueEnglish": string, "detectedLang": string}. ' +
        'cueRaw is a concise reminder in the dominant language spoken on the call (code-mixed Hindi/Marathi/English is fine); ' +
        'cueEnglish is the same reminder in plain English. Each must be <=220 characters and preserve the elder\'s key health, plan, or topic detail without fluff or greetings. ' +
        'detectedLang is a language code like "mr-IN", "hi-IN", or "en-IN".',
      `Relation: ${relation}\nCall transcript:\n${source}`,
      { maxTokens: 260, temperature: 0.3, emptyError: 'Empty call summary response.' },
    );

    const parsed = parseJsonSafely<{ cueRaw?: unknown; cueEnglish?: unknown; detectedLang?: unknown }>(raw);
    const cueRaw = typeof parsed?.cueRaw === 'string' ? cleanChatText(parsed.cueRaw).slice(0, 220) : '';
    const cueEnglish =
      typeof parsed?.cueEnglish === 'string' ? cleanChatText(parsed.cueEnglish).slice(0, 220) : '';
    if (!cueRaw || !cueEnglish) return fallback;
    const detectedLang =
      typeof parsed?.detectedLang === 'string' && parsed.detectedLang.trim()
        ? parsed.detectedLang.trim().slice(0, 20)
        : 'auto';
    return { cueRaw, cueEnglish, detectedLang };
  } catch (err) {
    console.warn('summarizeCallToSingleCue failed, using clipped fallback:', err);
    return fallback;
  }
}

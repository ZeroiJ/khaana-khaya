import { getLanguageCode, normalizeLanguageCode } from '@khaana/shared';
import { MAX_WHISPER_MP3_BYTES } from './validation.ts';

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

    if (!isDegraded && cleanText.length > 0) {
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

export async function translateText(
  apiKey: string,
  input: string,
  targetLang: string,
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
      mode: 'modern-colloquial',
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

async function callSarvamChat(
  apiKey: string,
  systemPrompt: string,
  userPrompt: string,
  opts: { maxTokens: number; temperature: number; maxChars: number; emptyError: string },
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
  const cleaned = cleanChatText(data.choices?.[0]?.message?.content ?? '');
  if (!cleaned) {
    throw new Error(opts.emptyError);
  }
  return cleaned.slice(0, opts.maxChars);
}

export async function generateWhisperScript(
  apiKey: string,
  opts: { memberName: string; relation: string; drops: WhisperDropInput[] },
): Promise<string> {
  const notes = opts.drops
    .slice(0, 5)
    .map((d, idx) => `${idx + 1}. ${d.englishCanonicalText || d.cleanText}`)
    .join('\n');

  return callSarvamChat(
    apiKey,
    'You write a 10-second pre-call voice whisper for a family member. ' +
      'Output exactly 2 warm, natural spoken sentences (25 words max total), plain text only, no markdown or emojis. ' +
      'NEVER include relative time phrases like today, yesterday, last week, recently, or day counts because the audio is cached for future days.',
    `Person: ${opts.memberName} (${opts.relation})\n` +
      `Recent notes about them:\n${notes}\n\n` +
      'Write the timeless 2-sentence spoken reminder:',
    {
      maxTokens: 220,
      temperature: 0.4,
      maxChars: 400,
      emptyError: 'Sarvam 105B returned an empty whisper script.',
    },
  );
}

export async function generateSparkQuestion(
  apiKey: string,
  opts: { memberName: string; relation: string; drops: WhisperDropInput[] },
): Promise<string> {
  const notes = opts.drops
    .slice(0, 5)
    .map((d, idx) => `${idx + 1}. ${d.englishCanonicalText || d.cleanText}`)
    .join('\n');

  const fallbackDefault = `What is one small moment or good meal you enjoyed this week, ${opts.memberName}?`;
  try {
    const question = await callSarvamChat(
      apiKey,
      'You write a single warm family story prompt ("Chai Spark") to send to an elder or loved one for a quick voice reply. ' +
        'Output exactly 1 warm, conversational sentence (180 characters max), plain text only, no markdown, quotes, or emojis.',
      notes
        ? `Person: ${opts.memberName} (${opts.relation})\nRecent context:\n${notes}\n\nWrite 1 gentle question they would enjoy answering in a 20-second voice note:`
        : `Person: ${opts.memberName} (${opts.relation})\nNo recent notes yet.\n\nWrite 1 warm everyday question about food, health, or a favorite memory they can answer in 20 seconds:`,
      {
        maxTokens: 140,
        temperature: 0.5,
        maxChars: 180,
        emptyError: 'Sarvam 105B returned an empty spark question.',
      },
    );
    return question || fallbackDefault.slice(0, 180);
  } catch (err) {
    console.warn('Spark question generation failed, using fallback:', err);
    return fallbackDefault.slice(0, 180);
  }
}

export async function synthesizeWhisperMp3(
  apiKey: string,
  text: string,
  lang: string,
): Promise<Uint8Array> {
  const res = await fetch(`${SARVAM_BASE}/text-to-speech/stream`, {
    method: 'POST',
    headers: {
      ...authHeaders(apiKey),
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({
      text: text.trim().slice(0, 1000),
      language_code: getLanguageCode(lang, 'tts'),
      model: 'bulbul:v4-flash',
      output_audio_codec: 'mp3',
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

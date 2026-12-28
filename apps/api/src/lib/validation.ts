import { isSupportedLanguageCode, normalizeLanguageCode } from '@khaana/shared';

export const MAX_AUDIO_BYTES = 5 * 1024 * 1024;
export const MAX_WHISPER_MP3_BYTES = 500_000;
export const MAX_CONTACTS_PER_CIRCLE = 5;
export const MAX_GROUPS_PER_CIRCLE = 2;
export const MAX_GROUP_MEMBERS = 12;
export const MAX_CUES_PER_MEMBER = 5;

export interface MemberInput {
  name: string;
  relation: string;
  phoneNumber: string;
  preferredLanguage: string;
}

export function validateMemberInput(
  raw: Record<string, unknown>,
): { ok: true; data: MemberInput } | { ok: false; error: string } {
  const name = typeof raw.name === 'string' ? raw.name.trim() : '';
  const relation = typeof raw.relation === 'string' ? raw.relation.trim() : '';
  const phoneNumber = typeof raw.phoneNumber === 'string' ? raw.phoneNumber.trim() : '';
  const langRaw = typeof raw.preferredLanguage === 'string' ? raw.preferredLanguage.trim() : '';

  if (name.length < 1 || name.length > 80) {
    return { ok: false, error: 'Name is required (1-80 characters).' };
  }
  if (relation.length < 1 || relation.length > 40) {
    return { ok: false, error: 'Relation is required (1-40 characters).' };
  }
  if (phoneNumber.length < 3 || phoneNumber.length > 30) {
    return { ok: false, error: 'Phone number is required (3-30 characters).' };
  }
  if (!isSupportedLanguageCode(langRaw)) {
    return { ok: false, error: 'Unsupported preferred language.' };
  }

  return {
    ok: true,
    data: {
      name,
      relation,
      phoneNumber,
      preferredLanguage: normalizeLanguageCode(langRaw),
    },
  };
}

export function validateSourceLang(raw: unknown): string | null {
  if (raw == null || raw === '') return 'auto';
  if (typeof raw !== 'string') return null;
  const trimmed = raw.trim();
  if (trimmed === 'auto') return 'auto';
  return isSupportedLanguageCode(trimmed) ? normalizeLanguageCode(trimmed) : null;
}

export function sanitizeCallTranscript(raw: unknown): string {
  return typeof raw === 'string' ? raw.trim().slice(0, 8000) : '';
}

export function inferAudioFilename(file: Blob): string {
  const maybeName = 'name' in file && typeof (file as File).name === 'string' ? (file as File).name : '';
  const type = (file.type || '').toLowerCase();

  if (type.includes('mp4') || type.includes('m4a') || /\.(mp4|m4a)$/i.test(maybeName)) {
    return 'clip.mp4';
  }
  if (type.includes('aac') || /\.aac$/i.test(maybeName)) {
    return 'clip.aac';
  }
  if (type.includes('ogg') || /\.ogg$/i.test(maybeName)) {
    return 'clip.ogg';
  }
  if (type.includes('wav') || /\.wav$/i.test(maybeName)) {
    return 'clip.wav';
  }
  return 'clip.webm';
}

export function validateAudioUpload(
  value: unknown,
): { ok: true; file: Blob; filename: string } | { ok: false; error: string } {
  if (!(value instanceof Blob)) {
    return { ok: false, error: 'Missing audio file.' };
  }
  if (value.size <= 0) {
    return { ok: false, error: 'Audio recording is empty.' };
  }
  if (value.size > MAX_AUDIO_BYTES) {
    return { ok: false, error: 'Audio clip exceeds 5 MB limit.' };
  }
  return { ok: true, file: value, filename: inferAudioFilename(value) };
}

export function parseByteRange(
  rangeHeader: string | null | undefined,
  totalBytes: number,
): { start: number; end: number } | null {
  if (!rangeHeader || totalBytes <= 0) return null;
  const match = /^bytes=(\d*)-(\d*)$/i.exec(rangeHeader.trim());
  if (!match) return null;

  const [, startStr, endStr] = match;
  if (!startStr && !endStr) return null;

  let start: number;
  let end: number;
  if (!startStr) {
    const suffixLen = Number(endStr);
    if (!Number.isInteger(suffixLen) || suffixLen <= 0) return null;
    start = Math.max(0, totalBytes - suffixLen);
    end = totalBytes - 1;
  } else {
    start = Number(startStr);
    end = endStr ? Number(endStr) : totalBytes - 1;
    if (!Number.isInteger(start) || !Number.isInteger(end) || start < 0 || start >= totalBytes) {
      return null;
    }
    end = Math.min(end, totalBytes - 1);
    if (end < start) return null;
  }
  return { start, end };
}

export interface RateBucketEntry {
  count: number;
  resetAt: number;
}

export function checkRateLimit(
  buckets: Map<string, RateBucketEntry>,
  ip: string,
  limit: number,
  windowMs: number,
  nowMs: number = Date.now(),
): { allowed: boolean; retryAfterSec: number } {
  if (buckets.size > 500) {
    for (const [key, entry] of buckets) {
      if (entry.resetAt <= nowMs) buckets.delete(key);
    }
  }

  const current = buckets.get(ip);
  if (!current || current.resetAt <= nowMs) {
    buckets.set(ip, { count: 1, resetAt: nowMs + windowMs });
    return { allowed: true, retryAfterSec: 0 };
  }

  if (current.count >= limit) {
    return {
      allowed: false,
      retryAfterSec: Math.max(1, Math.ceil((current.resetAt - nowMs) / 1000)),
    };
  }

  current.count += 1;
  return { allowed: true, retryAfterSec: 0 };
}

export interface SparkCreateInput {
  memberId: string;
  customQuestion?: string;
}

export function validateSparkCreateInput(
  raw: Record<string, unknown>,
): { ok: true; data: SparkCreateInput } | { ok: false; error: string } {
  const memberId = typeof raw.memberId === 'string' ? raw.memberId.trim() : '';
  if (!memberId || memberId.length > 80) {
    return { ok: false, error: 'memberId is required.' };
  }

  if (raw.customQuestion !== undefined && raw.customQuestion !== null) {
    if (typeof raw.customQuestion !== 'string') {
      return { ok: false, error: 'customQuestion must be text.' };
    }
    const trimmed = raw.customQuestion.trim();
    if (trimmed.length > 280) {
      return { ok: false, error: 'customQuestion must be 280 characters or fewer.' };
    }
    return {
      ok: true,
      data: trimmed ? { memberId, customQuestion: trimmed } : { memberId },
    };
  }

  return { ok: true, data: { memberId } };
}

export function isValidSparkToken(token: string | undefined): boolean {
  return typeof token === 'string' && /^[A-Za-z0-9_-]{16,128}$/.test(token);
}

export function validateCallStartInput(
  raw: Record<string, unknown>,
): { ok: true; memberId: string } | { ok: false; error: string } {
  const memberId = typeof raw.memberId === 'string' ? raw.memberId.trim() : '';
  if (!memberId || memberId.length > 80) {
    return { ok: false, error: 'memberId is required.' };
  }
  return { ok: true, memberId };
}

export function validateCallDropSession(opts: {
  kind: string;
  callSessionId?: string | null;
  session?: { member_id: string; status: string } | null;
  aboutMemberId: string;
}): { ok: true } | { ok: false; status: 400 | 403; error: string } {
  if (opts.kind !== 'call_capture') return { ok: true };

  const sessionId = typeof opts.callSessionId === 'string' ? opts.callSessionId.trim() : '';
  if (!sessionId) {
    return { ok: false, status: 400, error: 'callSessionId is required for call_capture drops.' };
  }
  if (!opts.session || opts.session.status !== 'active' || opts.session.member_id !== opts.aboutMemberId) {
    return {
      ok: false,
      status: 403,
      error: 'Call capture requires an active call session for this registered contact.',
    };
  }
  return { ok: true };
}

export function parseJsonSafely<T>(raw: string): T | null {
  const withoutThink = raw.replace(/<think>[\s\S]*?<\/think>/gi, '').trim();
  const unfenced = withoutThink
    .replace(/^```(?:json)?\s*/i, '')
    .replace(/\s*```$/i, '')
    .trim();

  try {
    return JSON.parse(unfenced) as T;
  } catch {
    const start = unfenced.indexOf('{');
    const end = unfenced.lastIndexOf('}');
    if (start >= 0 && end > start) {
      try {
        return JSON.parse(unfenced.slice(start, end + 1)) as T;
      } catch {
        return null;
      }
    }
    return null;
  }
}

function normalizeForQuoteMatch(text: string): string {
  return text
    .replace(/[.,!?;:'"“”‘’।]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
    .toLowerCase();
}

export function verifyQuotedHealthRaw(
  quote: unknown,
  transcripts: readonly string[],
): string | null {
  if (typeof quote !== 'string') return null;
  const trimmed = quote.trim().replace(/^["'“”]+|["'“”]+$/g, '').trim();
  if (!trimmed || trimmed.toLowerCase() === 'null') return null;

  const normQuote = normalizeForQuoteMatch(trimmed);
  if (normQuote.length < 4) return null;
  const quoteWords = normQuote.split(' ').filter((w) => w.length >= 2);

  for (const t of transcripts) {
    if (!t) continue;
    const normTranscript = normalizeForQuoteMatch(t);
    if (normTranscript.includes(normQuote)) {
      return trimmed;
    }
    if (quoteWords.length >= 3) {
      const tWords = new Set(normTranscript.split(' '));
      const matched = quoteWords.filter((w) => tWords.has(w)).length;
      if (matched / quoteWords.length >= 0.8) {
        return trimmed;
      }
    }
  }
  return null;
}

export function validateResolvePromiseInput(
  raw: Record<string, unknown>,
): { ok: true; index?: number; promise?: string } | { ok: false; error: string } {
  if (typeof raw.index === 'number') {
    if (!Number.isInteger(raw.index) || raw.index < 0) {
      return { ok: false, error: 'index must be a non-negative integer.' };
    }
    return { ok: true, index: raw.index };
  }
  if (typeof raw.promise === 'string') {
    const trimmed = raw.promise.trim();
    if (!trimmed) return { ok: false, error: 'promise text cannot be empty.' };
    return { ok: true, promise: trimmed };
  }
  return { ok: false, error: 'Provide either index or promise to resolve.' };
}

export function validateAddaGenerateInput(
  raw: Record<string, unknown> | null,
): { ok: true; targetLang: string } | { ok: false; error: string } {
  const rawLang = raw?.targetLang;
  if (rawLang === undefined || rawLang === null || rawLang === '') {
    return { ok: true, targetLang: 'hi-IN' };
  }
  if (typeof rawLang !== 'string' || !isSupportedLanguageCode(rawLang.trim())) {
    return { ok: false, error: 'Unsupported targetLang.' };
  }
  return { ok: true, targetLang: normalizeLanguageCode(rawLang.trim()) };
}

export function parseSegmentIndex(rawIdx: string, totalSegments: number): number | null {
  if (!/^\d+$/.test(rawIdx)) return null;
  const idx = Number(rawIdx);
  if (!Number.isInteger(idx) || idx < 0 || idx >= totalSegments) return null;
  return idx;
}

export async function hashTokenSha256(token: string): Promise<string> {
  const bytes = new TextEncoder().encode(token);
  const digest = await crypto.subtle.digest('SHA-256', bytes);
  return Array.from(new Uint8Array(digest))
    .map((b) => b.toString(16).padStart(2, '0'))
    .join('');
}

export function validateCircleCreateInput(
  raw: Record<string, unknown>,
): { ok: true; ownerName: string } | { ok: false; error: string } {
  const ownerName = typeof raw.ownerName === 'string' ? raw.ownerName.trim() : '';
  if (ownerName.length < 1 || ownerName.length > 60) {
    return { ok: false, error: 'Your name is required (1-60 characters).' };
  }
  return { ok: true, ownerName };
}

export function validateCircleLoginInput(
  raw: Record<string, unknown>,
): { ok: true; creatorKey: string } | { ok: false; error: string } {
  const creatorKey = typeof raw.creatorKey === 'string' ? raw.creatorKey.trim() : '';
  if (creatorKey.length < 12 || creatorKey.length > 128) {
    return { ok: false, error: 'Enter a valid creator key.' };
  }
  return { ok: true, creatorKey };
}

export function validateGroupJoinInput(
  raw: Record<string, unknown>,
): { ok: true; displayName: string; preferredLanguage: string } | { ok: false; error: string } {
  const displayName = typeof raw.displayName === 'string' ? raw.displayName.trim() : '';
  const langRaw = typeof raw.preferredLanguage === 'string' ? raw.preferredLanguage.trim() : '';
  if (displayName.length < 1 || displayName.length > 60) {
    return { ok: false, error: 'Your name is required (1-60 characters).' };
  }
  if (!isSupportedLanguageCode(langRaw)) {
    return { ok: false, error: 'Unsupported language.' };
  }
  return { ok: true, displayName, preferredLanguage: normalizeLanguageCode(langRaw) };
}

export function validateCoveredCueIds(
  rawIds: unknown,
  priorCueIds: readonly string[],
): string[] {
  if (!Array.isArray(rawIds) || priorCueIds.length === 0) return [];
  const allowed = new Set(priorCueIds);
  const matched: string[] = [];
  const seen = new Set<string>();
  for (const id of rawIds) {
    if (typeof id !== 'string') continue;
    const trimmed = id.trim();
    if (allowed.has(trimmed) && !seen.has(trimmed)) {
      seen.add(trimmed);
      matched.push(trimmed);
    }
  }
  return matched;
}

export interface CueDraftInput {
  rawTranscript: string;
  cleanText: string;
  sourceLang: string;
  englishCanonicalText: string;
}

export function validateCueReplaceInput(
  raw: Record<string, unknown>,
): { ok: true; deleteDropId: string; draft: CueDraftInput } | { ok: false; error: string } {
  const deleteDropId = typeof raw.deleteDropId === 'string' ? raw.deleteDropId.trim() : '';
  if (!deleteDropId) {
    return { ok: false, error: 'deleteDropId is required.' };
  }
  const draftRaw = raw.draft as Record<string, unknown> | undefined;
  if (!draftRaw || typeof draftRaw !== 'object') {
    return { ok: false, error: 'draft note is required.' };
  }
  const cleanText = typeof draftRaw.cleanText === 'string' ? draftRaw.cleanText.trim() : '';
  if (!cleanText) {
    return { ok: false, error: 'draft.cleanText is required.' };
  }
  const rawTranscript =
    typeof draftRaw.rawTranscript === 'string' && draftRaw.rawTranscript.trim()
      ? draftRaw.rawTranscript.trim()
      : cleanText;
  const sourceLangRaw =
    typeof draftRaw.sourceLang === 'string' ? draftRaw.sourceLang.trim() : 'en-IN';
  const sourceLang = isSupportedLanguageCode(sourceLangRaw)
    ? normalizeLanguageCode(sourceLangRaw)
    : 'en-IN';
  const englishCanonicalText =
    typeof draftRaw.englishCanonicalText === 'string' && draftRaw.englishCanonicalText.trim()
      ? draftRaw.englishCanonicalText.trim()
      : cleanText;

  return {
    ok: true,
    deleteDropId,
    draft: { rawTranscript, cleanText, sourceLang, englishCanonicalText },
  };
}



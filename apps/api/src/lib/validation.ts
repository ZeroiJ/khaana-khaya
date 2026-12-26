import { isSupportedLanguageCode, normalizeLanguageCode } from '@khaana/shared';

export const MAX_AUDIO_BYTES = 5 * 1024 * 1024;
export const MAX_WHISPER_MP3_BYTES = 500_000;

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



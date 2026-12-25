export interface Member {
  id: string;
  circleId: string;
  name: string;
  relation: string;
  phoneNumber: string;
  preferredLanguage: string;
  lastCalledAt: number | null;
  daysSinceLastCall: number | null;
  hasWhisper: boolean;
  whisperText: string | null;
  whisperUpdatedAt: number | null;
}

export interface SavedDrop {
  id: string;
  aboutMemberId: string;
  rawTranscript: string;
  cleanText: string;
  sourceLang: string;
  englishCanonicalText: string;
  kind: string;
  createdAt: number;
  usedFallback?: boolean;
}

export class ApiError extends Error {
  readonly status: number;

  constructor(status: number, message: string) {
    super(message);
    this.status = status;
  }
}

const API_BASE = (import.meta.env.VITE_API_URL ?? '').trim().replace(/\/+$/, '');

function apiUrl(path: string): string {
  return `${API_BASE}${path}`;
}

async function parseJson<T>(res: Response): Promise<T> {
  const payload = (await res.json().catch(() => null)) as ({ error?: string } & T) | null;
  if (!res.ok) {
    throw new ApiError(res.status, payload?.error || `Request failed (${res.status})`);
  }
  return payload as T;
}

export async function fetchHealth(): Promise<{ ok: boolean; passcodeRequired: boolean }> {
  const res = await fetch(apiUrl('/api/health'));
  return parseJson(res);
}

export async function fetchMembers(): Promise<Member[]> {
  const res = await fetch(apiUrl('/api/members'));
  const data = await parseJson<{ members: Member[] }>(res);
  return data.members;
}

export async function createMember(
  input: { name: string; relation: string; phoneNumber: string; preferredLanguage: string },
  passcode: string,
): Promise<Member> {
  const headers: Record<string, string> = { 'Content-Type': 'application/json' };
  if (passcode) headers['X-App-Passcode'] = passcode;

  const res = await fetch(apiUrl('/api/members'), {
    method: 'POST',
    headers,
    body: JSON.stringify(input),
  });
  const data = await parseJson<{ member: Member }>(res);
  return data.member;
}

export async function uploadDrop(
  params: { audio: Blob; filename: string; aboutMemberId: string; sourceLang: string },
  passcode: string,
): Promise<SavedDrop> {
  const form = new FormData();
  form.append('audio', params.audio, params.filename);
  form.append('aboutMemberId', params.aboutMemberId);
  form.append('sourceLang', params.sourceLang);

  const headers: Record<string, string> = {};
  if (passcode) headers['X-App-Passcode'] = passcode;

  const res = await fetch(apiUrl('/api/drops'), {
    method: 'POST',
    headers,
    body: form,
  });
  const data = await parseJson<{ drop: SavedDrop }>(res);
  return data.drop;
}

export async function refreshWhisper(
  memberId: string,
  briefingLang: string | undefined,
  passcode: string,
): Promise<{ whisperText: string; languageCode: string; updatedAt: number }> {
  const headers: Record<string, string> = { 'Content-Type': 'application/json' };
  if (passcode) headers['X-App-Passcode'] = passcode;

  const res = await fetch(apiUrl(`/api/members/${encodeURIComponent(memberId)}/whisper/refresh`), {
    method: 'POST',
    headers,
    body: JSON.stringify(briefingLang ? { briefingLang } : {}),
  });
  return parseJson(res);
}

export function whisperAudioUrl(memberId: string, cacheKey: number): string {
  return apiUrl(`/api/members/${encodeURIComponent(memberId)}/whisper/audio?v=${cacheKey}`);
}

/** Sarvam Prism care reading, from `care_states`. */
export interface CareState {
  quotedHealthRaw: string | null;
  quotedHealthEnglish: string | null;
  pendingPromises: { text: string }[];
  urgencyChoice: 'call_now' | 'call_soon' | 'all_good' | null;
  callNowProb: number | null;
  updatedAt: number;
}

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
  /** Absent until the API serves radar data. */
  care?: CareState | null;
}

export interface SavedDrop {
  id: string;
  authorId?: string;
  aboutMemberId?: string;
  rawTranscript: string;
  cleanText: string;
  sourceLang: string;
  englishCanonicalText: string;
  kind: string;
  createdAt: number;
  usedFallback?: boolean;
}

export interface SparkDetails {
  memberName: string;
  language: string;
  questionNative: string;
  questionEnglish: string;
  status: 'pending' | 'answered' | string;
}

export interface CreatedSpark {
  ok: boolean;
  token: string;
  sparkPath: string;
  questionNative: string;
  questionEnglish: string;
}

export interface CallSession {
  id: string;
  memberId: string;
  status: 'active' | 'ended';
  startedAt: number;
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

async function postJson<T>(path: string, body: unknown, passcode: string): Promise<T> {
  const headers: Record<string, string> = { 'Content-Type': 'application/json' };
  if (passcode) headers['X-App-Passcode'] = passcode;

  const res = await fetch(apiUrl(path), {
    method: 'POST',
    headers,
    body: JSON.stringify(body),
  });
  return parseJson<T>(res);
}

async function postAudioForm<T>(
  path: string,
  audio: Blob,
  filename: string,
  extraFields: Record<string, string>,
  passcode?: string,
): Promise<T> {
  const form = new FormData();
  form.append('audio', audio, filename);
  for (const [key, value] of Object.entries(extraFields)) {
    form.append(key, value);
  }

  const headers: Record<string, string> = {};
  if (passcode) headers['X-App-Passcode'] = passcode;

  const res = await fetch(apiUrl(path), { method: 'POST', headers, body: form });
  return parseJson<T>(res);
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
  const data = await postJson<{ member: Member }>('/api/members', input, passcode);
  return data.member;
}

export async function seedDemoFamily(passcode: string): Promise<void> {
  await postJson<{ ok: boolean }>('/api/demo/seed', {}, passcode);
}

export async function fetchMemberDrops(memberId: string): Promise<SavedDrop[]> {
  const res = await fetch(apiUrl(`/api/members/${encodeURIComponent(memberId)}/drops`));
  const data = await parseJson<{ drops: SavedDrop[] }>(res);
  return data.drops;
}

export async function uploadDrop(
  params: {
    audio: Blob;
    filename: string;
    aboutMemberId: string;
    sourceLang: string;
    kind?: string;
    callSessionId?: string;
  },
  passcode: string,
): Promise<SavedDrop> {
  const fields: Record<string, string> = {
    aboutMemberId: params.aboutMemberId,
    sourceLang: params.sourceLang,
  };
  if (params.kind) fields.kind = params.kind;
  if (params.callSessionId) fields.callSessionId = params.callSessionId;

  const data = await postAudioForm<{ drop: SavedDrop }>(
    '/api/drops',
    params.audio,
    params.filename,
    fields,
    passcode,
  );
  return data.drop;
}

export async function startCallSession(memberId: string, passcode: string): Promise<CallSession> {
  const data = await postJson<{ session: CallSession }>('/api/calls/start', { memberId }, passcode);
  return data.session;
}

export async function endCallSession(
  sessionId: string,
  params: { audio?: Blob; filename?: string; sourceLang?: string; notes?: string },
  passcode: string,
): Promise<{ ok: boolean; memberId: string; lastCalledAt: number; drop?: SavedDrop }> {
  if (params.audio) {
    const fields: Record<string, string> = {};
    if (params.sourceLang) fields.sourceLang = params.sourceLang;
    if (params.notes) fields.notes = params.notes;
    return postAudioForm(
      `/api/calls/${encodeURIComponent(sessionId)}/end`,
      params.audio,
      params.filename || 'clip.webm',
      fields,
      passcode,
    );
  }
  return postJson(
    `/api/calls/${encodeURIComponent(sessionId)}/end`,
    params.notes ? { notes: params.notes } : {},
    passcode,
  );
}

export async function refreshWhisper(
  memberId: string,
  briefingLang: string | undefined,
  passcode: string,
): Promise<{ whisperText: string; languageCode: string; updatedAt: number }> {
  return postJson(
    `/api/members/${encodeURIComponent(memberId)}/whisper/refresh`,
    briefingLang ? { briefingLang } : {},
    passcode,
  );
}

export async function refreshRadar(memberId: string, passcode: string): Promise<CareState> {
  const data = await postJson<{ care: CareState }>(
    `/api/members/${encodeURIComponent(memberId)}/radar/refresh`,
    {},
    passcode,
  );
  return data.care;
}

export function whisperAudioUrl(memberId: string, cacheKey: number): string {
  return apiUrl(`/api/members/${encodeURIComponent(memberId)}/whisper/audio?v=${cacheKey}`);
}

export async function createSpark(
  params: { memberId: string; customQuestion?: string },
  passcode: string,
): Promise<CreatedSpark> {
  return postJson<CreatedSpark>('/api/sparks', params, passcode);
}

export async function fetchSpark(token: string): Promise<SparkDetails> {
  const res = await fetch(apiUrl(`/api/sparks/${encodeURIComponent(token)}`));
  return parseJson<SparkDetails>(res);
}

export function sparkAudioUrl(token: string): string {
  return apiUrl(`/api/sparks/${encodeURIComponent(token)}/audio`);
}

export async function submitSparkReply(
  token: string,
  params: { audio: Blob; filename: string },
): Promise<{ drop: SavedDrop }> {
  return postAudioForm<{ drop: SavedDrop }>(
    `/api/sparks/${encodeURIComponent(token)}/reply`,
    params.audio,
    params.filename,
    {},
  );
}

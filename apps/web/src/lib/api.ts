import type { CareStateSummary } from '@khaana/shared';

export type CareState = CareStateSummary;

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
  careState: CareStateSummary | null;
}

export interface AddaSegment {
  idx: number;
  speakerLabel: string;
  memberName: string;
  textEnglish: string;
  textNative: string | null;
  hasAudio: boolean;
}

export interface AddaEpisode {
  id: string;
  targetLang: string;
  title: string;
  createdAt: number;
  segments: AddaSegment[];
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

export interface AuthCredentials {
  passcode?: string;
  circleKey?: string;
}

export interface CircleAuthResult {
  ok: boolean;
  circleId: string;
  ownerName: string;
  creatorKey?: string;
}

export interface PendingDropDraft {
  rawTranscript: string;
  cleanText: string;
  sourceLang: string;
  englishCanonicalText: string;
}

export interface EndCallResult {
  ok: boolean;
  memberId: string;
  lastCalledAt: number;
  clearedCueIds?: string[];
  clearedCount?: number;
  cueLimitBlocked?: boolean;
  drop?: SavedDrop;
  pendingDropDraft?: PendingDropDraft;
}

export interface GroupMember {
  id: string;
  displayName: string;
  preferredLanguage: string;
  joinedAt: number;
}

export interface SparkGroup {
  id: string;
  groupType: string;
  name: string;
  joinToken: string;
  joinPath: string;
  memberCount: number;
  maxMembers: number;
  members: GroupMember[];
}

export interface JoinGroupDetails {
  groupId: string;
  groupName: string;
  groupType: string;
  ownerName: string;
  memberCount: number;
  maxMembers: number;
  members: GroupMember[];
  latestEpisode: AddaEpisode | null;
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

export function authHeaders(auth?: string | AuthCredentials): Record<string, string> {
  if (!auth) return {};
  if (typeof auth === 'string') {
    const clean = auth.trim();
    return clean ? { 'X-App-Passcode': clean } : {};
  }
  const headers: Record<string, string> = {};
  const passcode = auth.passcode?.trim();
  const circleKey = auth.circleKey?.trim();
  if (passcode) headers['X-App-Passcode'] = passcode;
  if (circleKey) headers['X-Circle-Key'] = circleKey;
  return headers;
}

async function parseJson<T>(res: Response): Promise<T> {
  const payload = (await res.json().catch(() => null)) as ({ error?: string } & T) | null;
  if (!res.ok) {
    throw new ApiError(res.status, payload?.error || `Request failed (${res.status})`);
  }
  return payload as T;
}

async function requestJson<T>(
  method: 'POST' | 'PATCH',
  path: string,
  body: unknown,
  auth?: string | AuthCredentials,
): Promise<T> {
  const res = await fetch(apiUrl(path), {
    method,
    headers: { 'Content-Type': 'application/json', ...authHeaders(auth) },
    body: JSON.stringify(body),
  });
  return parseJson<T>(res);
}

async function postJson<T>(
  path: string,
  body: unknown,
  auth?: string | AuthCredentials,
): Promise<T> {
  return requestJson<T>('POST', path, body, auth);
}

async function patchJson<T>(
  path: string,
  body: unknown,
  auth?: string | AuthCredentials,
): Promise<T> {
  return requestJson<T>('PATCH', path, body, auth);
}

async function deleteJson<T>(path: string, auth?: string | AuthCredentials): Promise<T> {
  const res = await fetch(apiUrl(path), {
    method: 'DELETE',
    headers: authHeaders(auth),
  });
  return parseJson<T>(res);
}

async function postAudioForm<T>(
  path: string,
  audio: Blob,
  filename: string,
  extraFields: Record<string, string>,
  auth?: string | AuthCredentials,
): Promise<T> {
  const form = new FormData();
  form.append('audio', audio, filename);
  for (const [key, value] of Object.entries(extraFields)) {
    form.append(key, value);
  }

  const res = await fetch(apiUrl(path), { method: 'POST', headers: authHeaders(auth), body: form });
  return parseJson<T>(res);
}

export async function fetchHealth(): Promise<{ ok: boolean; passcodeRequired: boolean }> {
  const res = await fetch(apiUrl('/api/health'));
  return parseJson(res);
}

export async function createCircleAccount(
  ownerName: string,
  passcode?: string,
): Promise<CircleAuthResult> {
  return postJson<CircleAuthResult>('/api/auth/create', { ownerName }, { passcode });
}

export async function loginCircleAccount(creatorKey: string): Promise<CircleAuthResult> {
  return postJson<CircleAuthResult>('/api/auth/login', { creatorKey });
}

export async function fetchMembers(
  auth?: string | AuthCredentials,
): Promise<{ circleId: string; ownerName: string; members: Member[] }> {
  const res = await fetch(apiUrl('/api/members'), { headers: authHeaders(auth) });
  return parseJson<{ circleId: string; ownerName: string; members: Member[] }>(res);
}

export async function createMember(
  input: { name: string; relation: string; phoneNumber: string; preferredLanguage: string },
  auth: string | AuthCredentials,
): Promise<Member> {
  const data = await postJson<{ member: Member }>('/api/members', input, auth);
  return data.member;
}

export async function updateMember(
  memberId: string,
  input: { name: string; relation: string; phoneNumber: string; preferredLanguage: string },
  auth: string | AuthCredentials,
): Promise<Member> {
  const data = await patchJson<{ ok: boolean; member: Member }>(
    `/api/members/${encodeURIComponent(memberId)}`,
    input,
    auth,
  );
  return data.member;
}

export async function deleteMember(
  memberId: string,
  auth: string | AuthCredentials,
): Promise<{ ok: boolean; deletedMemberId: string }> {
  return deleteJson(`/api/members/${encodeURIComponent(memberId)}`, auth);
}

export async function seedDemoFamily(auth: string | AuthCredentials): Promise<void> {
  await postJson<{ ok: boolean }>('/api/demo/seed', {}, auth);
}

export async function fetchMemberDrops(
  memberId: string,
  auth?: string | AuthCredentials,
): Promise<SavedDrop[]> {
  const res = await fetch(apiUrl(`/api/members/${encodeURIComponent(memberId)}/drops`), {
    headers: authHeaders(auth),
  });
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
  auth: string | AuthCredentials,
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
    auth,
  );
  return data.drop;
}

export async function deleteDrop(
  dropId: string,
  auth: string | AuthCredentials,
): Promise<{ ok: boolean; deletedId: string; memberId: string }> {
  return deleteJson(`/api/drops/${encodeURIComponent(dropId)}`, auth);
}

export async function speakDropAudio(
  dropId: string,
  auth: string | AuthCredentials,
): Promise<{ url: string; revoke: () => void }> {
  const res = await fetch(apiUrl(`/api/drops/${encodeURIComponent(dropId)}/speak`), {
    method: 'POST',
    headers: authHeaders(auth),
  });
  if (!res.ok) {
    const payload = (await res.json().catch(() => null)) as { error?: string } | null;
    throw new ApiError(res.status, payload?.error || `Cue speech failed (${res.status})`);
  }
  const blob = await res.blob();
  const objectUrl = URL.createObjectURL(blob);
  return {
    url: objectUrl,
    revoke: () => URL.revokeObjectURL(objectUrl),
  };
}

export async function replaceMemberCue(
  memberId: string,
  payload: { deleteDropId: string; draft: PendingDropDraft },
  auth: string | AuthCredentials,
): Promise<SavedDrop> {
  const data = await postJson<{ ok: boolean; drop: SavedDrop }>(
    `/api/members/${encodeURIComponent(memberId)}/cues/replace`,
    payload,
    auth,
  );
  return data.drop;
}

export async function startCallSession(
  memberId: string,
  auth: string | AuthCredentials,
): Promise<CallSession> {
  const data = await postJson<{ session: CallSession }>('/api/calls/start', { memberId }, auth);
  return data.session;
}

export async function transcribeCallChunk(
  sessionId: string,
  params: { audio: Blob; filename: string; sourceLang?: string },
  auth: string | AuthCredentials,
): Promise<{ ok: boolean; transcript: string; sourceLang: string }> {
  return postAudioForm<{ ok: boolean; transcript: string; sourceLang: string }>(
    `/api/calls/${encodeURIComponent(sessionId)}/transcribe`,
    params.audio,
    params.filename,
    { sourceLang: params.sourceLang ?? 'auto' },
    auth,
  );
}

export async function endCallSession(
  sessionId: string,
  params: {
    audio?: Blob;
    filename?: string;
    sourceLang?: string;
    notes?: string;
    callTranscript?: string;
  },
  auth: string | AuthCredentials,
): Promise<EndCallResult> {
  if (params.audio) {
    const fields: Record<string, string> = {};
    if (params.sourceLang) fields.sourceLang = params.sourceLang;
    if (params.notes) fields.notes = params.notes;
    if (params.callTranscript) fields.callTranscript = params.callTranscript;
    return postAudioForm<EndCallResult>(
      `/api/calls/${encodeURIComponent(sessionId)}/end`,
      params.audio,
      params.filename || 'clip.webm',
      fields,
      auth,
    );
  }
  const body: { notes?: string; callTranscript?: string } = {};
  if (params.notes) body.notes = params.notes;
  if (params.callTranscript) body.callTranscript = params.callTranscript;
  return postJson<EndCallResult>(`/api/calls/${encodeURIComponent(sessionId)}/end`, body, auth);
}

export async function refreshWhisper(
  memberId: string,
  briefingLang: string | undefined,
  auth: string | AuthCredentials,
): Promise<{ whisperText: string; languageCode: string; updatedAt: number }> {
  return postJson(
    `/api/members/${encodeURIComponent(memberId)}/whisper/refresh`,
    briefingLang ? { briefingLang } : {},
    auth,
  );
}

export function whisperAudioUrl(memberId: string, cacheKey: number): string {
  return apiUrl(`/api/members/${encodeURIComponent(memberId)}/whisper/audio?v=${cacheKey}`);
}

export async function createSpark(
  params: { memberId: string; customQuestion?: string },
  auth: string | AuthCredentials,
): Promise<CreatedSpark> {
  return postJson<CreatedSpark>('/api/sparks', params, auth);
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

export async function refreshMemberRadar(
  memberId: string,
  auth: string | AuthCredentials,
): Promise<CareStateSummary> {
  const data = await postJson<{ ok: boolean; careState: CareStateSummary }>(
    `/api/members/${encodeURIComponent(memberId)}/radar/refresh`,
    {},
    auth,
  );
  return data.careState;
}

export async function resolveMemberPromise(
  memberId: string,
  payload: { index?: number; promise?: string },
  auth: string | AuthCredentials,
): Promise<CareStateSummary> {
  const data = await postJson<{ ok: boolean; careState: CareStateSummary }>(
    `/api/members/${encodeURIComponent(memberId)}/promises/resolve`,
    payload,
    auth,
  );
  return data.careState;
}

export async function fetchGroups(auth: string | AuthCredentials): Promise<SparkGroup[]> {
  const res = await fetch(apiUrl('/api/groups'), { headers: authHeaders(auth) });
  const data = await parseJson<{ groups: SparkGroup[] }>(res);
  return data.groups;
}

export async function fetchJoinGroup(token: string): Promise<JoinGroupDetails> {
  const res = await fetch(apiUrl(`/api/join/${encodeURIComponent(token)}`));
  return parseJson<JoinGroupDetails>(res);
}

export async function joinGroup(
  token: string,
  input: { displayName: string; preferredLanguage: string },
): Promise<GroupMember> {
  const data = await postJson<{ ok: boolean; member: GroupMember }>(
    `/api/join/${encodeURIComponent(token)}`,
    input,
  );
  return data.member;
}

export async function submitGuestStory(
  token: string,
  params: { audio: Blob; filename: string; memberId: string },
): Promise<SavedDrop> {
  const data = await postAudioForm<{ ok: boolean; drop: SavedDrop }>(
    `/api/join/${encodeURIComponent(token)}/story`,
    params.audio,
    params.filename,
    { memberId: params.memberId },
  );
  return data.drop;
}

export async function prepareGuestAddaSegment(
  token: string,
  episodeId: string,
  idx: number,
): Promise<{ ok: boolean; idx: number; textNative: string; cached: boolean }> {
  return postJson(
    `/api/join/${encodeURIComponent(token)}/adda/${encodeURIComponent(episodeId)}/${idx}/prepare`,
    {},
  );
}

export function guestAddaAudioUrl(token: string, episodeId: string, idx: number): string {
  return apiUrl(
    `/api/join/${encodeURIComponent(token)}/adda/audio/${encodeURIComponent(episodeId)}/${idx}`,
  );
}

export async function fetchLatestAdda(
  auth?: string | AuthCredentials,
  groupId?: string | null,
): Promise<AddaEpisode | null> {
  const query = groupId ? `?groupId=${encodeURIComponent(groupId)}` : '';
  const res = await fetch(apiUrl(`/api/adda/latest${query}`), { headers: authHeaders(auth) });
  const data = await parseJson<{ episode: AddaEpisode | null }>(res);
  return data.episode;
}

export async function generateAddaEpisode(
  targetLang: string,
  auth: string | AuthCredentials,
  groupId?: string | null,
): Promise<AddaEpisode> {
  const data = await postJson<{ ok: boolean; episode: AddaEpisode }>(
    '/api/adda/generate',
    groupId ? { targetLang, groupId } : { targetLang },
    auth,
  );
  return data.episode;
}

export async function prepareAddaSegment(
  episodeId: string,
  idx: number,
  auth: string | AuthCredentials,
): Promise<{ ok: boolean; idx: number; textNative: string; cached: boolean }> {
  return postJson(
    `/api/adda/${encodeURIComponent(episodeId)}/segment/${idx}/prepare`,
    {},
    auth,
  );
}

export function addaSegmentAudioUrl(episodeId: string, idx: number): string {
  return apiUrl(`/api/adda/${encodeURIComponent(episodeId)}/segment/${idx}/audio`);
}

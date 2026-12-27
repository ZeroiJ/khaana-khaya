import { ApiError, authHeaders, type AuthCredentials } from './api';

const MIME_CANDIDATES: ReadonlyArray<{ mime: string; ext: string }> = [
  { mime: 'audio/webm;codecs=opus', ext: 'clip.webm' },
  { mime: 'audio/webm', ext: 'clip.webm' },
  { mime: 'audio/mp4', ext: 'clip.mp4' },
  { mime: 'audio/aac', ext: 'clip.aac' },
];

export function detectRecorderFormat(): { mimeType?: string; filename: string } {
  if (typeof MediaRecorder === 'undefined' || typeof MediaRecorder.isTypeSupported !== 'function') {
    return { filename: 'clip.webm' };
  }
  for (const candidate of MIME_CANDIDATES) {
    if (MediaRecorder.isTypeSupported(candidate.mime)) {
      return { mimeType: candidate.mime, filename: candidate.ext };
    }
  }
  return { filename: 'clip.mp4' };
}

export function filenameFromMime(mimeType: string, fallback: string): string {
  const lower = mimeType.toLowerCase();
  if (lower.includes('mp4') || lower.includes('m4a')) return 'clip.mp4';
  if (lower.includes('aac')) return 'clip.aac';
  if (lower.includes('webm')) return 'clip.webm';
  return fallback;
}

export function describeMicError(err: unknown): string {
  const name = err instanceof DOMException ? err.name : '';
  if (name === 'NotAllowedError' || name === 'PermissionDeniedError') {
    return 'Microphone permission denied. Allow mic access in browser settings and retry.';
  }
  if (name === 'NotFoundError' || name === 'DevicesNotFoundError') {
    return 'No microphone found on this device.';
  }
  if (name === 'NotReadableError' || name === 'TrackStartError') {
    return 'Microphone is busy in another app. Close it and try again.';
  }
  return err instanceof Error ? err.message : 'Could not start recording.';
}

/**
 * Loads MP3 audio with `X-Circle-Key` / `X-App-Passcode` headers into a revocable
 * Object URL so credentials never appear in `<audio src>` query strings.
 */
export async function loadProtectedAudioUrl(
  url: string,
  auth: string | AuthCredentials,
  signal?: AbortSignal,
): Promise<{ url: string; revoke: () => void }> {
  const headers = authHeaders(auth);
  if (Object.keys(headers).length === 0) {
    return { url, revoke: () => {} };
  }

  const res = await fetch(url, { headers, signal });
  if (!res.ok) {
    const payload = (await res.json().catch(() => null)) as { error?: string } | null;
    throw new ApiError(res.status, payload?.error || `Audio request failed (${res.status})`);
  }

  const blob = await res.blob();
  const objectUrl = URL.createObjectURL(blob);
  return {
    url: objectUrl,
    revoke: () => URL.revokeObjectURL(objectUrl),
  };
}

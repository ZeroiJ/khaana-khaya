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

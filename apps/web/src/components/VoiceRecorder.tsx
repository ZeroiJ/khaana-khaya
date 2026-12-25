import { useEffect, useRef, useState } from 'react';

const MAX_DURATION_MS = 25_000;

const MIME_CANDIDATES: ReadonlyArray<{ mime: string; ext: string }> = [
  { mime: 'audio/webm;codecs=opus', ext: 'clip.webm' },
  { mime: 'audio/webm', ext: 'clip.webm' },
  { mime: 'audio/mp4', ext: 'clip.mp4' },
  { mime: 'audio/aac', ext: 'clip.aac' },
];

function detectRecorderFormat(): { mimeType?: string; filename: string } {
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

function filenameFromMime(mimeType: string, fallback: string): string {
  const lower = mimeType.toLowerCase();
  if (lower.includes('mp4') || lower.includes('m4a')) return 'clip.mp4';
  if (lower.includes('aac')) return 'clip.aac';
  if (lower.includes('webm')) return 'clip.webm';
  return fallback;
}

function describeMicError(err: unknown): string {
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

export interface RecordedClip {
  blob: Blob;
  filename: string;
  durationSec: number;
}

interface VoiceRecorderProps {
  disabled?: boolean;
  isSaving?: boolean;
  onSave: (clip: RecordedClip) => Promise<boolean>;
}

export function VoiceRecorder({ disabled, isSaving, onSave }: VoiceRecorderProps) {
  const [status, setStatus] = useState<'idle' | 'recording' | 'recorded'>('idle');
  const [elapsedMs, setElapsedMs] = useState(0);
  const [error, setError] = useState<string | null>(null);
  const [clip, setClip] = useState<RecordedClip | null>(null);
  const [previewUrl, setPreviewUrl] = useState<string | null>(null);

  const recorderRef = useRef<MediaRecorder | null>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const timerRef = useRef<number | null>(null);
  const startTimeRef = useRef<number>(0);
  const chunksRef = useRef<Blob[]>([]);

  function stopMediaTracks() {
    if (timerRef.current !== null) {
      window.clearInterval(timerRef.current);
      timerRef.current = null;
    }
    streamRef.current?.getTracks().forEach((track) => track.stop());
    streamRef.current = null;
  }

  function clearPreview() {
    if (previewUrl) URL.revokeObjectURL(previewUrl);
    setPreviewUrl(null);
    setClip(null);
  }

  useEffect(() => {
    return () => {
      if (recorderRef.current?.state === 'recording') {
        recorderRef.current.stop();
      }
      stopMediaTracks();
      if (previewUrl) URL.revokeObjectURL(previewUrl);
    };
  }, [previewUrl]);

  async function startRecording() {
    setError(null);
    clearPreview();

    if (typeof MediaRecorder === 'undefined' || !navigator.mediaDevices?.getUserMedia) {
      setError('Voice recording is not supported here. Make sure you are on HTTPS in Safari or Chrome.');
      return;
    }

    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      streamRef.current = stream;
      chunksRef.current = [];

      const detected = detectRecorderFormat();
      const recorder = detected.mimeType
        ? new MediaRecorder(stream, { mimeType: detected.mimeType })
        : new MediaRecorder(stream);

      recorderRef.current = recorder;
      startTimeRef.current = Date.now();
      setElapsedMs(0);

      recorder.ondataavailable = (ev) => {
        if (ev.data && ev.data.size > 0) {
          chunksRef.current.push(ev.data);
        }
      };

      recorder.onerror = () => {
        stopMediaTracks();
        setStatus('idle');
        setError('Recording failed unexpectedly. Please try again.');
      };

      recorder.onstop = () => {
        const finalMs = Date.now() - startTimeRef.current;
        stopMediaTracks();

        const resolvedMime = recorder.mimeType || detected.mimeType || 'audio/mp4';
        const blob = new Blob(chunksRef.current, { type: resolvedMime });
        chunksRef.current = [];

        if (blob.size === 0 || finalMs < 350) {
          setStatus('idle');
          setError('Clip was too short. Hold and speak for at least 1 second.');
          return;
        }

        const filename = filenameFromMime(resolvedMime, detected.filename);
        const url = URL.createObjectURL(blob);
        setPreviewUrl(url);
        setClip({
          blob,
          filename,
          durationSec: Math.min(25, Math.round(finalMs / 100) / 10),
        });
        setStatus('recorded');
      };

      // Start without timeslice so iOS Safari emits a single valid MP4 container on stop.
      recorder.start();
      setStatus('recording');

      timerRef.current = window.setInterval(() => {
        const nowElapsed = Date.now() - startTimeRef.current;
        if (nowElapsed >= MAX_DURATION_MS) {
          setElapsedMs(MAX_DURATION_MS);
          if (recorder.state === 'recording') {
            recorder.stop();
          }
        } else {
          setElapsedMs(nowElapsed);
        }
      }, 100);
    } catch (err) {
      stopMediaTracks();
      setStatus('idle');
      setError(describeMicError(err));
    }
  }

  function stopRecording() {
    if (recorderRef.current?.state === 'recording') {
      recorderRef.current.stop();
    }
  }

  async function handleSave() {
    if (!clip || isSaving) return;
    setError(null);
    const saved = await onSave(clip);
    if (saved) {
      clearPreview();
      setElapsedMs(0);
      setStatus('idle');
    }
  }

  function handleRetake() {
    clearPreview();
    setElapsedMs(0);
    setError(null);
    setStatus('idle');
  }

  const remainingSec = Math.max(0, (MAX_DURATION_MS - elapsedMs) / 1000).toFixed(1);
  const progressPct = Math.min(100, (elapsedMs / MAX_DURATION_MS) * 100);

  return (
    <div className="space-y-3">
      {status === 'idle' && (
        <button
          type="button"
          disabled={disabled || isSaving}
          onClick={startRecording}
          className="w-full rounded-xl bg-[#B85D19] px-5 py-4 text-base font-semibold text-white shadow-sm transition active:scale-[0.99] disabled:opacity-50"
        >
          Tap to Record Voice Note (max 25s)
        </button>
      )}

      {status === 'recording' && (
        <div className="space-y-3 rounded-xl border border-[#C83E2B]/30 bg-[#FFF5F3] p-4">
          <div className="flex items-center justify-between text-sm font-medium text-[#9B291B]">
            <span className="flex items-center gap-2">
              <span className="inline-block h-2.5 w-2.5 animate-pulse rounded-full bg-[#C83E2B]" />
              Listening...
            </span>
            <span className="tabular-nums">{remainingSec}s left</span>
          </div>

          <div className="h-2 w-full overflow-hidden rounded-full bg-[#F3D5CF]">
            <div
              className="h-full bg-[#C83E2B] transition-[width] duration-100"
              style={{ width: `${progressPct}%` }}
            />
          </div>

          <button
            type="button"
            onClick={stopRecording}
            className="w-full rounded-xl bg-[#C83E2B] px-5 py-3.5 text-base font-semibold text-white transition active:scale-[0.99]"
          >
            Stop Recording
          </button>
        </div>
      )}

      {status === 'recorded' && clip && previewUrl && (
        <div className="space-y-3 rounded-xl border border-[#E8DEC8] bg-[#FAF6EE] p-4">
          <div className="flex items-center justify-between text-xs font-medium text-[#6B5E4C]">
            <span>Recorded {clip.durationSec.toFixed(1)}s clip</span>
            <span>{Math.max(1, Math.round(clip.blob.size / 1024))} KB</span>
          </div>

          <audio controls playsInline preload="metadata" src={previewUrl} className="w-full" />

          <div className="flex gap-2">
            <button
              type="button"
              disabled={isSaving}
              onClick={handleRetake}
              className="rounded-xl border border-[#D8CBB2] bg-white px-4 py-3 text-sm font-medium text-[#4A3F32] disabled:opacity-50"
            >
              Retake
            </button>
            <button
              type="button"
              disabled={isSaving}
              onClick={handleSave}
              className="flex-1 rounded-xl bg-[#2E6F40] px-4 py-3 text-sm font-semibold text-white transition active:scale-[0.99] disabled:opacity-60"
            >
              {isSaving ? 'Saving & Transcribing...' : 'Save Note'}
            </button>
          </div>
        </div>
      )}

      {error && (
        <p role="alert" className="rounded-lg border border-[#C83E2B]/30 bg-[#FFF5F3] px-3 py-2 text-xs text-[#9B291B]">
          {error}
        </p>
      )}
    </div>
  );
}

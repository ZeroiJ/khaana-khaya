import { useCallback, useEffect, useRef, useState } from 'react';
import {
  ApiError,
  type AuthCredentials,
  type CallSession,
  type EndCallResult,
  endCallSession,
  type Member,
  type SavedDrop,
  speakDropAudio,
  uploadDrop,
} from '../lib/api';
import { describeMicError, detectRecorderFormat, filenameFromMime } from '../lib/audio';
import { type RecordedClip, VoiceRecorder } from './VoiceRecorder';

const SEGMENT_MS = 20_000;
const MAX_ENTRIES = 15;
const MAX_PENDING_CHUNKS = 5;
const MAX_PENDING_CHUNK_BYTES = 350_000;
const MAX_CONSECUTIVE_422 = 2;
const QUIET_RMS_THRESHOLD = 0.015;
const SPEECH_INTERRUPT_RMS = 0.045;
const SILENCE_TRIGGER_MS = 2500;
const EARBUD_COOLDOWN_MS = 35_000;

export interface CallLogEntry {
  id: string;
  text: string;
  englishText?: string;
  sourceLang: string;
  synced: boolean;
  createdAt: number;
}

interface PendingAudioChunk {
  id: string;
  dataUrl: string;
  filename: string;
  sourceLang: string;
  callSessionId: string;
  createdAt: number;
}

export interface StoredCallBuffer {
  sessionId: string;
  startedAt: number;
  entries: CallLogEntry[];
  pendingChunks: PendingAudioChunk[];
}

function callStorageKey(memberId: string): string {
  return `khaya_call_log_${memberId}`;
}

export function readCallBuffer(memberId: string): StoredCallBuffer | null {
  try {
    const raw = localStorage.getItem(callStorageKey(memberId));
    if (!raw) return null;
    const parsed = JSON.parse(raw) as StoredCallBuffer;
    if (!parsed || typeof parsed.sessionId !== 'string') return null;
    return {
      sessionId: parsed.sessionId,
      startedAt: parsed.startedAt || Date.now(),
      entries: Array.isArray(parsed.entries) ? parsed.entries.slice(-MAX_ENTRIES) : [],
      pendingChunks: Array.isArray(parsed.pendingChunks)
        ? parsed.pendingChunks.slice(-MAX_PENDING_CHUNKS)
        : [],
    };
  } catch {
    return null;
  }
}

function writeCallBuffer(memberId: string, buffer: StoredCallBuffer): void {
  try {
    const capped: StoredCallBuffer = {
      sessionId: buffer.sessionId,
      startedAt: buffer.startedAt,
      entries: buffer.entries.slice(-MAX_ENTRIES),
      pendingChunks: buffer.pendingChunks.slice(-MAX_PENDING_CHUNKS),
    };
    localStorage.setItem(callStorageKey(memberId), JSON.stringify(capped));
  } catch {
    // Storage full — keep entries only so active session & log survive.
    try {
      localStorage.setItem(
        callStorageKey(memberId),
        JSON.stringify({
          sessionId: buffer.sessionId,
          startedAt: buffer.startedAt,
          entries: buffer.entries.slice(-MAX_ENTRIES),
          pendingChunks: [],
        }),
      );
    } catch {
      // Ignore quota errors cleanly.
    }
  }
}

export function clearCallBuffer(memberId: string): void {
  try {
    localStorage.removeItem(callStorageKey(memberId));
  } catch {
    // Ignore storage removal errors.
  }
}

function blobToDataUrl(blob: Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onloadend = () => {
      if (typeof reader.result === 'string') resolve(reader.result);
      else reject(new Error('Failed to serialize audio chunk.'));
    };
    reader.onerror = () => reject(reader.error ?? new Error('FileReader error'));
    reader.readAsDataURL(blob);
  });
}

async function dataUrlToBlob(dataUrl: string): Promise<Blob> {
  const res = await fetch(dataUrl);
  return res.blob();
}

interface CallSessionBarProps {
  member: Member;
  session: CallSession;
  stage: 'listening' | 'ready';
  speechLang: string;
  auth: AuthCredentials;
  cueDrops: SavedDrop[];
  hideDialButton?: boolean;
  initialShowDebrief?: boolean;
  onSkipWhisper: () => void;
  onCallEnded: (result: EndCallResult) => void;
  onCaptureSaved: (drop: SavedDrop) => void;
  onAuthError: (err: unknown) => void;
}

export function CallSessionBar({
  member,
  session,
  stage,
  speechLang,
  auth,
  cueDrops,
  hideDialButton = false,
  initialShowDebrief = false,
  onSkipWhisper,
  onCallEnded,
  onCaptureSaved,
  onAuthError,
}: CallSessionBarProps) {
  const [entries, setEntries] = useState<CallLogEntry[]>(() => {
    const stored = readCallBuffer(member.id);
    return stored && stored.sessionId === session.id ? stored.entries : [];
  });
  const [pendingChunks, setPendingChunks] = useState<PendingAudioChunk[]>(() => {
    const stored = readCallBuffer(member.id);
    return stored && stored.sessionId === session.id ? stored.pendingChunks : [];
  });

  const [isListening, setIsListening] = useState(false);
  const [activeStream, setActiveStream] = useState<MediaStream | null>(null);
  const [earbudWhisper, setEarbudWhisper] = useState(false);
  const [lastWhisperedCue, setLastWhisperedCue] = useState<string | null>(null);
  const [segmentElapsedMs, setSegmentElapsedMs] = useState(0);
  const [micNotice, setMicNotice] = useState<string | null>(null);
  const [syncError, setSyncError] = useState<string | null>(null);
  const [isSyncing, setIsSyncing] = useState(false);

  const [showDebrief, setShowDebrief] = useState(initialShowDebrief || !member.hasWhisper);
  const [debriefNotes, setDebriefNotes] = useState('');
  const [isEnding, setIsEnding] = useState(false);

  const streamRef = useRef<MediaStream | null>(null);
  const cueDropsRef = useRef(cueDrops);
  cueDropsRef.current = cueDrops;
  const authRef = useRef(auth);
  authRef.current = auth;
  const recorderRef = useRef<MediaRecorder | null>(null);
  const segmentTimerRef = useRef<number | null>(null);
  const progressTimerRef = useRef<number | null>(null);
  const wantContinueRef = useRef(false);
  const manualStopRef = useRef(false);
  const listeningRef = useRef(false);
  const dialedRef = useRef(initialShowDebrief);
  const consecutive422Ref = useRef(0);
  const stopWaiterRef = useRef<(() => void) | null>(null);

  const entriesRef = useRef(entries);
  entriesRef.current = entries;
  const pendingRef = useRef(pendingChunks);
  pendingRef.current = pendingChunks;

  useEffect(() => {
    if (initialShowDebrief) {
      dialedRef.current = true;
      setShowDebrief(true);
    }
  }, [initialShowDebrief]);

  const persistBuffer = useCallback(
    (nextEntries: CallLogEntry[], nextPending: PendingAudioChunk[]) => {
      entriesRef.current = nextEntries;
      pendingRef.current = nextPending;
      setEntries(nextEntries);
      setPendingChunks(nextPending);
      writeCallBuffer(member.id, {
        sessionId: session.id,
        startedAt: session.startedAt,
        entries: nextEntries,
        pendingChunks: nextPending,
      });
    },
    [member.id, session.id, session.startedAt],
  );

  // Ensure session is persisted immediately on open without starting mic.
  useEffect(() => {
    const existing = readCallBuffer(member.id);
    if (!existing || existing.sessionId !== session.id) {
      persistBuffer([], []);
    }
  }, [member.id, session.id, persistBuffer]);

  function clearSegmentTimers() {
    if (segmentTimerRef.current !== null) {
      window.clearTimeout(segmentTimerRef.current);
      segmentTimerRef.current = null;
    }
    if (progressTimerRef.current !== null) {
      window.clearInterval(progressTimerRef.current);
      progressTimerRef.current = null;
    }
  }

  function releaseStream() {
    clearSegmentTimers();
    streamRef.current?.getTracks().forEach((t) => {
      t.onended = null;
      t.stop();
    });
    streamRef.current = null;
    recorderRef.current = null;
    listeningRef.current = false;
    setActiveStream(null);
    setIsListening(false);
    setSegmentElapsedMs(0);
  }

  const stopListeningWithNotice = useCallback((notice: string) => {
    wantContinueRef.current = false;
    manualStopRef.current = true;
    clearSegmentTimers();
    if (recorderRef.current?.state === 'recording') {
      try {
        recorderRef.current.stop();
      } catch {
        // Ignore stop errors after track end.
      }
    }
    releaseStream();
    setShowDebrief(true);
    setMicNotice(notice);
  }, []);

  const handleMicStolen = useCallback(() => {
    if (!listeningRef.current || manualStopRef.current) return;
    stopListeningWithNotice('Phone dialer took the mic — use Quick Debrief when your call ends.');
  }, [stopListeningWithNotice]);

  useEffect(() => {
    return () => {
      manualStopRef.current = true;
      wantContinueRef.current = false;
      if (recorderRef.current?.state === 'recording') {
        try {
          recorderRef.current.stop();
        } catch {
          // Ignore unmount stop errors.
        }
      }
      releaseStream();
    };
  }, []);

  useEffect(() => {
    function onVisibilityChange() {
      if (document.visibilityState !== 'visible') return;
      if (dialedRef.current) {
        setShowDebrief(true);
      }
      if (
        listeningRef.current &&
        streamRef.current?.getTracks().some((t) => t.readyState === 'ended')
      ) {
        handleMicStolen();
      }
    }
    document.addEventListener('visibilitychange', onVisibilityChange);
    return () => document.removeEventListener('visibilitychange', onVisibilityChange);
  }, [handleMicStolen]);

  const queuePendingChunk = useCallback(
    async (chunkId: string, blob: Blob, filename: string, lang: string, createdAt: number) => {
      const pendingEntry: CallLogEntry = {
        id: chunkId,
        text: 'Audio segment saved locally — pending upload',
        sourceLang: lang,
        synced: false,
        createdAt,
      };
      const nextEntries = [...entriesRef.current.filter((e) => e.id !== chunkId), pendingEntry].slice(
        -MAX_ENTRIES,
      );

      let nextPending = pendingRef.current;
      if (blob.size <= MAX_PENDING_CHUNK_BYTES) {
        try {
          const dataUrl = await blobToDataUrl(blob);
          nextPending = [
            ...pendingRef.current.filter((c) => c.id !== chunkId),
            {
              id: chunkId,
              dataUrl,
              filename,
              sourceLang: lang,
              callSessionId: session.id,
              createdAt,
            },
          ].slice(-MAX_PENDING_CHUNKS);
        } catch {
          // Skip binary caching if serialization fails.
        }
      }
      persistBuffer(nextEntries, nextPending);
    },
    [persistBuffer, session.id],
  );

  const uploadSegmentBlob = useCallback(
    async (chunkId: string, blob: Blob, filename: string, lang: string, createdAt: number) => {
      setIsSyncing(true);
      setSyncError(null);
      try {
        const drop = await uploadDrop(
          {
            audio: blob,
            filename,
            aboutMemberId: member.id,
            sourceLang: lang,
            kind: 'call_capture',
            callSessionId: session.id,
          },
          authRef.current,
        );
        consecutive422Ref.current = 0;
        const syncedEntry: CallLogEntry = {
          id: chunkId,
          text: drop.rawTranscript || drop.cleanText,
          englishText:
            drop.sourceLang !== 'en-IN' && drop.englishCanonicalText !== drop.cleanText
              ? drop.englishCanonicalText
              : undefined,
          sourceLang: drop.sourceLang,
          synced: true,
          createdAt: drop.createdAt,
        };
        const nextEntries = [...entriesRef.current.filter((e) => e.id !== chunkId), syncedEntry].slice(
          -MAX_ENTRIES,
        );
        const nextPending = pendingRef.current.filter((p) => p.id !== chunkId);
        persistBuffer(nextEntries, nextPending);
        onCaptureSaved(drop);
      } catch (err) {
        if (err instanceof ApiError && err.status === 401) {
          onAuthError(err);
        }
        if (err instanceof ApiError && err.status === 422) {
          consecutive422Ref.current += 1;
          if (consecutive422Ref.current >= MAX_CONSECUTIVE_422 && listeningRef.current) {
            stopListeningWithNotice(
              "No audio reached the browser mic — single-phone cellular calls mute browser recording. Use 'How was the call?' Quick Debrief below after hanging up, or run Live Listen from a laptop on speakerphone.",
            );
          }
          return;
        }
        if (err instanceof ApiError && (err.status === 403 || err.status === 400)) {
          setSyncError(err.message);
          return;
        }
        setSyncError(err instanceof Error ? err.message : 'Offline — queued chunk locally.');
        await queuePendingChunk(chunkId, blob, filename, lang, createdAt);
      } finally {
        setIsSyncing(false);
      }
    },
    [
      member.id,
      onAuthError,
      onCaptureSaved,
      persistBuffer,
      queuePendingChunk,
      session.id,
      stopListeningWithNotice,
    ],
  );

  const flushPendingChunks = useCallback(async () => {
    const queued = [...pendingRef.current];
    if (queued.length === 0) return;

    for (const chunk of queued) {
      if (chunk.callSessionId !== session.id) continue;
      try {
        const blob = await dataUrlToBlob(chunk.dataUrl);
        await uploadSegmentBlob(chunk.id, blob, chunk.filename, chunk.sourceLang, chunk.createdAt);
      } catch {
        // Keep remaining items in queue.
      }
    }
  }, [session.id, uploadSegmentBlob]);

  useEffect(() => {
    const onOnline = () => {
      void flushPendingChunks();
    };
    window.addEventListener('online', onOnline);
    return () => window.removeEventListener('online', onOnline);
  }, [flushPendingChunks]);

  function startOneSegment(stream: MediaStream) {
    if (!stream.getTracks().some((t) => t.readyState === 'live')) {
      handleMicStolen();
      return;
    }

    const detected = detectRecorderFormat();
    const recorder = detected.mimeType
      ? new MediaRecorder(stream, { mimeType: detected.mimeType })
      : new MediaRecorder(stream);

    recorderRef.current = recorder;
    const chunks: Blob[] = [];
    const startedAt = Date.now();
    setSegmentElapsedMs(0);

    recorder.ondataavailable = (ev) => {
      if (ev.data && ev.data.size > 0) chunks.push(ev.data);
    };

    recorder.onerror = () => {
      if (!manualStopRef.current) handleMicStolen();
    };

    recorder.onstop = () => {
      clearSegmentTimers();
      const elapsed = Date.now() - startedAt;
      const resolvedMime = recorder.mimeType || detected.mimeType || 'audio/mp4';
      const blob = new Blob(chunks, { type: resolvedMime });
      const filename = filenameFromMime(resolvedMime, detected.filename);

      const canContinue =
        wantContinueRef.current &&
        !manualStopRef.current &&
        streamRef.current === stream &&
        stream.getTracks().every((t) => t.readyState === 'live');

      if (canContinue) {
        startOneSegment(stream);
      } else if (!manualStopRef.current && wantContinueRef.current) {
        handleMicStolen();
      } else {
        releaseStream();
      }

      if (stopWaiterRef.current) {
        stopWaiterRef.current();
        stopWaiterRef.current = null;
      }

      if (blob.size > 0 && elapsed >= 500) {
        const chunkId = `cap-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;
        void uploadSegmentBlob(chunkId, blob, filename, speechLang, startedAt);
      }
    };

    // Start without timeslice so every 20s segment has complete container headers.
    recorder.start();

    progressTimerRef.current = window.setInterval(() => {
      setSegmentElapsedMs(Math.min(SEGMENT_MS, Date.now() - startedAt));
    }, 200);

    segmentTimerRef.current = window.setTimeout(() => {
      if (recorder.state === 'recording') {
        recorder.stop();
      }
    }, SEGMENT_MS);
  }

  async function toggleLiveListen() {
    if (isListening) {
      manualStopRef.current = true;
      wantContinueRef.current = false;
      clearSegmentTimers();
      if (recorderRef.current?.state === 'recording') {
        recorderRef.current.stop();
      } else {
        releaseStream();
      }
      return;
    }

    setMicNotice(null);
    setSyncError(null);
    consecutive422Ref.current = 0;

    if (typeof MediaRecorder === 'undefined' || !navigator.mediaDevices?.getUserMedia) {
      setMicNotice('Live mic capture is unsupported here. Use Quick Debrief after your call.');
      return;
    }

    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      streamRef.current = stream;
      manualStopRef.current = false;
      wantContinueRef.current = true;
      listeningRef.current = true;
      setActiveStream(stream);
      setIsListening(true);

      stream.getTracks().forEach((track) => {
        track.onended = () => {
          handleMicStolen();
        };
      });

      startOneSegment(stream);
    } catch (err) {
      releaseStream();
      setMicNotice(describeMicError(err));
    }
  }

  useEffect(() => {
    if (!earbudWhisper || !isListening || !activeStream || cueDrops.length === 0) {
      setLastWhisperedCue(null);
      return;
    }

    const AudioCtx =
      window.AudioContext ||
      (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
    if (!AudioCtx) return;

    let closed = false;
    let quietStart: number | null = null;
    let lastTriggeredAt = 0;
    let lastCueId: string | null = null;
    let fetchingCue = false;
    let revokeCurrent = () => {};

    const cueAudio = new Audio();
    cueAudio.volume = 0.35;

    let ctx: AudioContext | null = null;
    let intervalId: number | null = null;

    try {
      ctx = new AudioCtx();
      const source = ctx.createMediaStreamSource(activeStream);
      const analyser = ctx.createAnalyser();
      analyser.fftSize = 1024;
      source.connect(analyser);
      if (ctx.state === 'suspended') {
        void ctx.resume().catch(() => {});
      }

      const samples = new Uint8Array(analyser.fftSize);
      intervalId = window.setInterval(() => {
        if (closed || !listeningRef.current) return;
        analyser.getByteTimeDomainData(samples);

        let sumSq = 0;
        for (let i = 0; i < samples.length; i++) {
          const centered = (samples[i] - 128) / 128;
          sumSq += centered * centered;
        }
        const rms = Math.sqrt(sumSq / samples.length);
        const now = Date.now();

        if (rms > SPEECH_INTERRUPT_RMS && !cueAudio.paused) {
          cueAudio.pause();
        }

        if (rms < QUIET_RMS_THRESHOLD) {
          if (quietStart === null) quietStart = now;
          const cues = cueDropsRef.current;
          const readyToWhisper =
            cues.length > 0 &&
            !fetchingCue &&
            cueAudio.paused &&
            now - quietStart >= SILENCE_TRIGGER_MS &&
            now - lastTriggeredAt >= EARBUD_COOLDOWN_MS;

          if (readyToWhisper) {
            const pool =
              cues.length > 1 && lastCueId ? cues.filter((c) => c.id !== lastCueId) : cues;
            const chosen = pool[Math.floor(Math.random() * pool.length)];
            if (chosen) {
              lastCueId = chosen.id;
              lastTriggeredAt = now;
              quietStart = null;
              fetchingCue = true;

              void speakDropAudio(chosen.id, authRef.current)
                .then((loaded) => {
                  if (closed || !listeningRef.current) {
                    loaded.revoke();
                    return;
                  }
                  revokeCurrent();
                  revokeCurrent = loaded.revoke;
                  cueAudio.src = loaded.url;
                  cueAudio.volume = 0.35;
                  setLastWhisperedCue(chosen.cleanText || chosen.rawTranscript);
                  void cueAudio.play().catch(() => {});
                })
                .catch(() => {})
                .finally(() => {
                  fetchingCue = false;
                });
            }
          }
        } else {
          quietStart = null;
        }
      }, 160);
    } catch {
      return;
    }

    return () => {
      closed = true;
      if (intervalId !== null) window.clearInterval(intervalId);
      cueAudio.pause();
      revokeCurrent();
      if (ctx) void ctx.close().catch(() => {});
    };
  }, [earbudWhisper, isListening, activeStream, cueDrops.length]);

  async function stopActiveCaptureBeforeEnd(): Promise<void> {
    if (!listeningRef.current && recorderRef.current?.state !== 'recording') {
      releaseStream();
      return;
    }
    manualStopRef.current = true;
    wantContinueRef.current = false;
    clearSegmentTimers();

    if (recorderRef.current?.state === 'recording') {
      await new Promise<void>((resolve) => {
        const timeout = window.setTimeout(resolve, 1200);
        stopWaiterRef.current = () => {
          window.clearTimeout(timeout);
          resolve();
        };
        try {
          recorderRef.current?.stop();
        } catch {
          window.clearTimeout(timeout);
          resolve();
        }
      });
    }
    releaseStream();
  }

  async function finalizeCall(debriefClip?: RecordedClip): Promise<boolean> {
    if (isEnding) return false;
    setIsEnding(true);
    setSyncError(null);

    try {
      await stopActiveCaptureBeforeEnd();
      await flushPendingChunks();

      const res = await endCallSession(
        session.id,
        {
          audio: debriefClip?.blob,
          filename: debriefClip?.filename,
          sourceLang: speechLang,
          notes: debriefNotes.trim() || undefined,
        },
        authRef.current,
      );

      clearCallBuffer(member.id);
      onCallEnded(res);
      return true;
    } catch (err) {
      if (err instanceof ApiError && err.status === 404) {
        clearCallBuffer(member.id);
        onCallEnded({ ok: true, memberId: member.id, lastCalledAt: member.lastCalledAt ?? Date.now() });
        return true;
      }
      if (err instanceof ApiError && err.status === 401) {
        onAuthError(err);
      }
      setSyncError(err instanceof Error ? err.message : 'Could not end call session.');
      return false;
    } finally {
      setIsEnding(false);
    }
  }

  if (stage === 'listening') {
    return (
      <div className="space-y-2.5 rounded-xl border border-[#2E6F40]/30 bg-[#F2F9F4] p-3.5">
        <div className="flex items-center justify-between gap-2">
          <span className="text-xs font-semibold text-[#2E6F40]">
            Listening to 10s whisper...
          </span>
          <button
            type="button"
            onClick={onSkipWhisper}
            className="text-xs font-semibold text-[#6B5E4C] underline"
          >
            Skip
          </button>
        </div>
      </div>
    );
  }

  const segLeftSec = Math.max(0, Math.ceil((SEGMENT_MS - segmentElapsedMs) / 1000));

  return (
    <div className="space-y-3 rounded-xl border border-[#2E6F40]/30 bg-[#F2F9F4] p-3.5">
      <div className="flex items-center justify-between gap-2">
        <span className="text-xs font-semibold text-[#2E6F40]">
          Active call session · {member.name}
        </span>
        <button
          type="button"
          onClick={() => setShowDebrief((v) => !v)}
          className="text-xs font-medium text-[#4A3F32] underline"
        >
          {showDebrief ? 'Hide Debrief' : 'Quick Debrief'}
        </button>
      </div>

      <div className="flex flex-col gap-2 sm:flex-row">
        {!hideDialButton && (
          <a
            href={`tel:${member.phoneNumber}`}
            onClick={() => {
              dialedRef.current = true;
              setShowDebrief(true);
            }}
            className="flex-1 rounded-xl bg-[#2E6F40] px-4 py-3 text-center text-sm font-semibold text-white"
          >
            📞 Dial {member.name}
          </a>
        )}
        <button
          type="button"
          disabled={isEnding}
          onClick={toggleLiveListen}
          className={`flex-1 rounded-xl border px-3 py-3 text-xs font-semibold transition ${
            isListening
              ? 'border-[#C83E2B] bg-[#C83E2B] text-white'
              : 'border-[#2E6F40]/40 bg-white text-[#1F1A14]'
          }`}
        >
          {isListening
            ? `Pause Listen (${segLeftSec}s chunk)`
            : '🎙️ Live Call Listen (Speakerphone)'}
        </button>
      </div>

      {showDebrief && (
        <div className="space-y-2.5 rounded-lg border border-[#E8DEC8] bg-white p-3">
          <p className="text-xs font-semibold text-[#1F1A14]">
            How was the call? (Quick Debrief — saved as text only)
          </p>
          <input
            value={debriefNotes}
            onChange={(e) => setDebriefNotes(e.target.value)}
            placeholder={`Quick note about ${member.name}'s call...`}
            maxLength={1000}
            className="w-full rounded-lg border border-[#E8DEC8] bg-[#FAF6EE] px-3 py-2 text-xs outline-none focus:border-[#B85D19]"
          />
          <VoiceRecorder
            disabled={isEnding}
            isSaving={isEnding}
            buttonLabel="Record 25s Quick Debrief"
            saveLabel="Save Debrief & End Call"
            onSave={(clip) => finalizeCall(clip)}
          />
        </div>
      )}

      {isListening && (
        <div className="space-y-2">
          <div className="flex items-center gap-2 rounded-lg border border-[#C83E2B]/30 bg-[#FFF5F3] px-3 py-2 text-xs font-medium text-[#9B291B]">
            <span className="inline-block h-2.5 w-2.5 shrink-0 animate-pulse rounded-full bg-[#C83E2B]" />
            <span>Recording call notes for {member.name} · Registered call</span>
          </div>

          {cueDrops.length > 0 && (
            <label className="flex cursor-pointer items-start gap-2 rounded-lg border border-[#E8DEC8] bg-white px-3 py-2">
              <input
                type="checkbox"
                checked={earbudWhisper}
                onChange={(e) => setEarbudWhisper(e.target.checked)}
                className="mt-0.5 accent-[#B85D19]"
              />
              <span className="text-xs leading-snug text-[#1F1A14]">
                <span className="font-semibold">🎧 Earbud Pause Whisper</span>
                <span className="block text-[11px] text-[#6B5E4C]">
                  Best on laptop/earbuds: gently speaks 1 random saved cue at low volume after
                  ~2.5s of silence
                </span>
                {lastWhisperedCue && earbudWhisper && (
                  <span className="mt-1 block text-[11px] font-medium text-[#B85D19]">
                    Last whispered: “{lastWhisperedCue}”
                  </span>
                )}
              </span>
            </label>
          )}
        </div>
      )}

      <p className="text-[11px] leading-snug text-[#557A5F]">
        Works while on speakerphone/desktop; on single-phone cellular calls, OS pauses browser
        mic—use Quick Debrief on return.
      </p>

      {micNotice && (
        <p role="status" className="rounded-lg bg-white px-3 py-2 text-xs font-medium text-[#9B291B]">
          {micNotice}
        </p>
      )}

      {syncError && (
        <p role="alert" className="rounded-lg bg-[#FFF5F3] px-3 py-2 text-xs text-[#9B291B]">
          {syncError}
        </p>
      )}

      {pendingChunks.length > 0 && (
        <div className="flex items-center justify-between rounded-lg border border-[#B85D19]/30 bg-[#FFF8EE] px-3 py-2 text-xs text-[#8E430D]">
          <span>{pendingChunks.length} queued segment(s) waiting to sync</span>
          <button
            type="button"
            disabled={isSyncing}
            onClick={() => void flushPendingChunks()}
            className="font-semibold underline disabled:opacity-50"
          >
            {isSyncing ? 'Syncing...' : 'Retry Sync'}
          </button>
        </div>
      )}

      {entries.length > 0 && (
        <div className="space-y-1.5 rounded-lg border border-[#E8DEC8] bg-white p-2.5">
          <div className="flex items-center justify-between text-[11px] font-semibold text-[#6B5E4C]">
            <span>Live Call Log</span>
            {isSyncing && <span className="text-[#B85D19]">Transcribing chunk...</span>}
          </div>
          <ul className="max-h-36 space-y-1.5 overflow-y-auto">
            {entries.map((entry) => (
              <li key={entry.id} className="rounded bg-[#FAF6EE] px-2.5 py-1.5 text-xs text-[#1F1A14]">
                <div className="flex items-center justify-between gap-2 text-[10px] text-[#6B5E4C]">
                  <span>{entry.sourceLang}</span>
                  <span>{entry.synced ? 'Synced' : 'Pending'}</span>
                </div>
                <p className="mt-0.5">{entry.text}</p>
                {entry.englishText && (
                  <p className="mt-0.5 text-[11px] text-[#557A5F]">(Translated) {entry.englishText}</p>
                )}
              </li>
            ))}
          </ul>
        </div>
      )}

      <button
        type="button"
        disabled={isEnding}
        onClick={() => void finalizeCall()}
        className="w-full rounded-xl bg-[#1F1A14] px-4 py-2.5 text-sm font-semibold text-white transition active:scale-[0.99] disabled:opacity-60"
      >
        {isEnding ? 'Saving Call...' : 'End Call & Save'}
      </button>
    </div>
  );
}

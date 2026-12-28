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
  transcribeCallChunk,
} from '../lib/api';
import { describeMicError, detectRecorderFormat, filenameFromMime } from '../lib/audio';
import { type RecordedClip, VoiceRecorder } from './VoiceRecorder';

const SEGMENT_MS = 24_000;
const MAX_ENTRIES = 15;
const MAX_PENDING_CHUNKS = 5;
const MAX_CAPTURED_CLIPS = 15;
const SILENT_PEAK_RMS = 0.012;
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

interface CapturedClip {
  blob: Blob;
  filename: string;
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
  /** Set once the user dials, so a page reload during the call still asks for the debrief. */
  called?: boolean;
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
      called: parsed.called === true,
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
      called: buffer.called,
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
          called: buffer.called,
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
  dialed?: boolean;
  autoStartCompanion?: boolean;
  onSkipWhisper: () => void;
  onCallEnded: (result: EndCallResult) => void;
  onCancel: () => void;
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
  dialed = false,
  autoStartCompanion = false,
  onSkipWhisper,
  onCallEnded,
  onCancel,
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
  const [earbudWhisper, setEarbudWhisper] = useState(
    () => Boolean(autoStartCompanion && cueDrops.length > 0),
  );
  const [lastWhisperedCue, setLastWhisperedCue] = useState<string | null>(null);
  const [cueAudioBlocked, setCueAudioBlocked] = useState(false);
  const [segmentElapsedMs, setSegmentElapsedMs] = useState(0);
  const [micNotice, setMicNotice] = useState<string | null>(null);
  const [syncError, setSyncError] = useState<string | null>(null);
  const [capturedClipCount, setCapturedClipCount] = useState(0);
  const [silentClipCount, setSilentClipCount] = useState(0);
  const [consecutiveSilent, setConsecutiveSilent] = useState(0);
  const [endingStatus, setEndingStatus] = useState<string | null>(null);

  const [called, setCalled] = useState(() => {
    const stored = readCallBuffer(member.id);
    return dialed || (stored?.sessionId === session.id && stored.called === true);
  });
  const [debriefNotes, setDebriefNotes] = useState('');
  const [isEnding, setIsEnding] = useState(false);

  const streamRef = useRef<MediaStream | null>(null);
  const cueAudioRef = useRef<HTMLAudioElement | null>(null);
  const companionTriggeredRef = useRef(false);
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
  const calledRef = useRef(called);
  const stopWaiterRef = useRef<(() => void) | null>(null);
  const capturedClipsRef = useRef<CapturedClip[]>([]);
  // Joined transcript cache so a failed End Call retry doesn't re-spend STT credits.
  const finalTranscriptCacheRef = useRef<{ count: number; text: string } | null>(null);
  const segmentPeakRmsRef = useRef(0);
  const liveRmsRef = useRef(0);
  const rmsActiveRef = useRef(false);
  const audioCtxRef = useRef<AudioContext | null>(null);
  const analyserRef = useRef<AnalyserNode | null>(null);
  const rmsIntervalRef = useRef<number | null>(null);

  const entriesRef = useRef(entries);
  entriesRef.current = entries;
  const pendingRef = useRef(pendingChunks);
  pendingRef.current = pendingChunks;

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
        called: calledRef.current,
      });
    },
    [member.id, session.id, session.startedAt],
  );

  const markCalled = useCallback(() => {
    calledRef.current = true;
    persistBuffer(entriesRef.current, pendingRef.current);
    // Deferred so the tapped tel: link stays on the page until the dialer opens.
    window.setTimeout(() => setCalled(true), 0);
  }, [persistBuffer]);

  useEffect(() => {
    if (dialed) markCalled();
  }, [dialed, markCalled]);

  // Leaves "last called" untouched because the call never happened.
  function handleCancel() {
    manualStopRef.current = true;
    wantContinueRef.current = false;
    releaseStream();
    // Local clips were never uploaded, so cancelling spends 0 credits.
    capturedClipsRef.current = [];
    finalTranscriptCacheRef.current = null;
    setCapturedClipCount(0);
    setSilentClipCount(0);
    setConsecutiveSilent(0);
    setEndingStatus(null);
    clearCallBuffer(member.id);
    onCancel();
  }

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

  function stopRmsMonitor() {
    if (rmsIntervalRef.current !== null) {
      window.clearInterval(rmsIntervalRef.current);
      rmsIntervalRef.current = null;
    }
    rmsActiveRef.current = false;
    liveRmsRef.current = 0;
    analyserRef.current = null;
    const ctx = audioCtxRef.current;
    audioCtxRef.current = null;
    if (ctx) void ctx.close().catch(() => {});
  }

  // One shared monitor: tracks per-segment peak RMS locally and feeds Earbud Pause Whisper.
  function startRmsMonitor(stream: MediaStream) {
    stopRmsMonitor();
    const AudioCtx =
      window.AudioContext ||
      (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
    if (!AudioCtx) return;
    try {
      const ctx = new AudioCtx();
      const source = ctx.createMediaStreamSource(stream);
      const analyser = ctx.createAnalyser();
      analyser.fftSize = 1024;
      source.connect(analyser);
      if (ctx.state === 'suspended') {
        void ctx.resume().catch(() => {});
      }
      audioCtxRef.current = ctx;
      analyserRef.current = analyser;
      rmsActiveRef.current = true;
      const samples = new Uint8Array(analyser.fftSize);
      rmsIntervalRef.current = window.setInterval(() => {
        if (!listeningRef.current) return;
        analyser.getByteTimeDomainData(samples);
        let sumSq = 0;
        for (let i = 0; i < samples.length; i++) {
          const centered = (samples[i] - 128) / 128;
          sumSq += centered * centered;
        }
        const rms = Math.sqrt(sumSq / samples.length);
        liveRmsRef.current = rms;
        if (rms > segmentPeakRmsRef.current) segmentPeakRmsRef.current = rms;
      }, 160);
    } catch {
      rmsActiveRef.current = false;
    }
  }

  function bufferCapturedClip(blob: Blob, filename: string, peakRms: number, monitorRan: boolean) {
    // Only discard when the monitor actually ran; unknown peaks keep the clip.
    if (monitorRan && peakRms < SILENT_PEAK_RMS) {
      setSilentClipCount((n) => n + 1);
      setConsecutiveSilent((n) => n + 1);
      return;
    }
    setConsecutiveSilent(0);
    capturedClipsRef.current = [...capturedClipsRef.current, { blob, filename }].slice(
      -MAX_CAPTURED_CLIPS,
    );
    finalTranscriptCacheRef.current = null;
    setCapturedClipCount(capturedClipsRef.current.length);
  }

  function releaseStream() {
    clearSegmentTimers();
    stopRmsMonitor();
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
    setMicNotice(notice);
  }, []);

  const handleMicStolen = useCallback(() => {
    if (!listeningRef.current || manualStopRef.current) return;
    stopListeningWithNotice('Your phone took the mic for the call. Tell me about it when you hang up.');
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
    segmentPeakRmsRef.current = 0;
    setSegmentElapsedMs(0);

    recorder.ondataavailable = (ev) => {
      if (ev.data && ev.data.size > 0) chunks.push(ev.data);
    };

    recorder.onerror = () => {
      if (!manualStopRef.current) handleMicStolen();
    };

    recorder.onstop = () => {
      // Capture before startOneSegment resets the peak / releaseStream stops the monitor.
      const peakRms = segmentPeakRmsRef.current;
      const monitorRan = rmsActiveRef.current && audioCtxRef.current?.state === 'running';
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
        bufferCapturedClip(blob, filename, peakRms, monitorRan);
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

  const startLiveListen = useCallback(async () => {
    if (listeningRef.current) return;
    setMicNotice(null);
    setSyncError(null);
    setConsecutiveSilent(0);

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
      markCalled();

      stream.getTracks().forEach((track) => {
        track.onended = () => {
          handleMicStolen();
        };
      });

      startRmsMonitor(stream);
      startOneSegment(stream);
    } catch (err) {
      releaseStream();
      setMicNotice(describeMicError(err));
    }
  }, [handleMicStolen, markCalled]);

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
    await startLiveListen();
  }

  useEffect(() => {
    if (!autoStartCompanion || stage !== 'ready' || companionTriggeredRef.current) return;
    companionTriggeredRef.current = true;
    if (cueDropsRef.current.length > 0) {
      setEarbudWhisper(true);
    }
    void startLiveListen();
  }, [autoStartCompanion, stage, startLiveListen]);

  useEffect(() => {
    if (!earbudWhisper || !isListening || !activeStream || cueDrops.length === 0) {
      setLastWhisperedCue(null);
      setCueAudioBlocked(false);
      cueAudioRef.current = null;
      return;
    }

    // Shared RMS monitor from startLiveListen — no second AudioContext on the same stream.
    if (!rmsActiveRef.current) return;

    let closed = false;
    let quietStart: number | null = null;
    let lastTriggeredAt = 0;
    let lastCueId: string | null = null;
    let fetchingCue = false;
    let revokeCurrent = () => {};

    const cueAudio = new Audio();
    cueAudio.volume = 0.35;
    cueAudioRef.current = cueAudio;

    const intervalId = window.setInterval(() => {
      if (closed || !listeningRef.current) return;
      const rms = liveRmsRef.current;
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
                  void cueAudio
                    .play()
                    .then(() => {
                      if (!closed) setCueAudioBlocked(false);
                    })
                    .catch(() => {
                      if (!closed) setCueAudioBlocked(true);
                    });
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

    return () => {
      closed = true;
      window.clearInterval(intervalId);
      cueAudio.pause();
      cueAudioRef.current = null;
      revokeCurrent();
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

  async function finalizeCall(opts?: {
    debriefClip?: RecordedClip;
    skipNote?: boolean;
  }): Promise<boolean> {
    if (isEnding) return false;
    setIsEnding(true);
    setSyncError(null);
    const debriefClip = opts?.debriefClip;

    try {
      await stopActiveCaptureBeforeEnd();

      if (opts?.skipNote) {
        // Discard every local clip/pending chunk: 0 credits, no note saved.
        capturedClipsRef.current = [];
        pendingRef.current = [];
        finalTranscriptCacheRef.current = null;
        setCapturedClipCount(0);
        const res = await endCallSession(
          session.id,
          { sourceLang: speechLang },
          authRef.current,
        );
        clearCallBuffer(member.id);
        onCallEnded(res);
        return true;
      }

      const clips: CapturedClip[] = [...capturedClipsRef.current];
      // Legacy pending chunks (saved by older app versions) join the same transcribe-once flow.
      for (const pending of pendingRef.current) {
        if (pending.callSessionId !== session.id) continue;
        try {
          clips.push({ blob: await dataUrlToBlob(pending.dataUrl), filename: pending.filename });
        } catch {
          // Skip unreadable legacy chunks.
        }
      }
      if (pendingRef.current.length > 0) persistBuffer(entriesRef.current, []);

      // Manual debrief (audio or notes) wins server-side, so don't spend STT credits on clips.
      const manualDebrief = Boolean(debriefClip || debriefNotes.trim());
      let callTranscript = '';
      if (!manualDebrief && clips.length > 0) {
        const cached = finalTranscriptCacheRef.current;
        if (cached && cached.count === clips.length) {
          callTranscript = cached.text;
        } else {
          const parts: string[] = [];
          for (let i = 0; i < clips.length; i++) {
            setEndingStatus(`Transcribing call part ${i + 1}/${clips.length}...`);
            const part = await transcribeCallChunk(
              session.id,
              { audio: clips[i].blob, filename: clips[i].filename, sourceLang: 'auto' },
              authRef.current,
            );
            const text = part.transcript.trim();
            if (text) parts.push(text);
          }
          callTranscript = parts.join('\n');
          finalTranscriptCacheRef.current = { count: clips.length, text: callTranscript };
        }
      }
      setEndingStatus(null);

      const res = await endCallSession(
        session.id,
        {
          audio: debriefClip?.blob,
          filename: debriefClip?.filename,
          sourceLang: speechLang,
          notes: debriefNotes.trim() || undefined,
          callTranscript: callTranscript || undefined,
        },
        authRef.current,
      );

      capturedClipsRef.current = [];
      finalTranscriptCacheRef.current = null;
      setCapturedClipCount(0);
      clearCallBuffer(member.id);
      onCallEnded(res);
      return true;
    } catch (err) {
      setEndingStatus(null);
      if (err instanceof ApiError && err.status === 404) {
        capturedClipsRef.current = [];
        finalTranscriptCacheRef.current = null;
        setCapturedClipCount(0);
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
  const endCallHint = [
    debriefNotes.trim() ? 'your typed note' : null,
    capturedClipCount > 0 ? `${capturedClipCount} speech clip(s)` : null,
  ]
    .filter(Boolean)
    .join(' / ');

  return (
    <div className="space-y-3 rounded-xl border border-[#2E6F40]/30 bg-[#F2F9F4] p-3.5">
      {called ? (
        <div className="space-y-2.5">
          <p className="text-base font-semibold text-[#1F1A14]">How was the call?</p>
          <VoiceRecorder
            disabled={isEnding}
            isSaving={isEnding}
            buttonLabel="🎙️ Tell me about it (25s)"
            saveLabel="Save & Finish"
            onSave={(clip) => finalizeCall({ debriefClip: clip })}
          />
          <input
            aria-label={`Note about your call with ${member.name}`}
            value={debriefNotes}
            onChange={(e) => setDebriefNotes(e.target.value)}
            placeholder="Or type a quick note"
            maxLength={1000}
            className="w-full rounded-lg border border-[#E8DEC8] bg-white px-3 py-2.5 text-sm outline-none focus:border-[#B85D19]"
          />
        </div>
      ) : (
        <>
          {!member.hasWhisper && (
            <p className="text-sm text-[#4A3F32]">
              {cueDrops.length === 0
                ? 'No notes yet. Record one in Contacts to hear a whisper before you call.'
                : 'The whisper isn’t ready yet, but you can still call.'}
            </p>
          )}
          {!hideDialButton && (
            <a
              href={`tel:${member.phoneNumber}`}
              onClick={markCalled}
              className="block rounded-xl bg-[#2E6F40] px-4 py-3.5 text-center text-base font-semibold text-white"
            >
              📞 Dial {member.name}
            </a>
          )}
        </>
      )}

      <button
        type="button"
        disabled={isEnding}
        onClick={toggleLiveListen}
        className={`w-full rounded-xl border px-3 py-2.5 text-sm font-semibold transition ${
          isListening
            ? 'border-[#C83E2B] bg-[#C83E2B] text-white'
            : 'border-[#2E6F40]/40 bg-white text-[#1F1A14]'
        }`}
      >
        {isListening ? `Stop taking notes (${segLeftSec}s)` : 'Take notes during the call'}
      </button>
      {!isListening && (
        <p className="text-xs leading-snug text-[#557A5F]">
          For calls on speaker, with this app open on a second device.
        </p>
      )}

      {isListening && (
        <div className="space-y-2">
          <div className="flex items-center gap-2 rounded-lg border border-[#C83E2B]/30 bg-[#FFF5F3] px-3 py-2 text-xs font-medium text-[#9B291B]">
            <span className="inline-block h-2.5 w-2.5 shrink-0 animate-pulse rounded-full bg-[#C83E2B]" />
            <span>Taking notes on your call with {member.name}</span>
          </div>
          <p role="status" className="rounded-lg bg-white px-3 py-2 text-xs font-medium text-[#557A5F]">
            {consecutiveSilent >= 2
              ? "No speech hitting browser mic — if calling on this same phone, use 'How was the call?' below after hanging up."
              : `Listening locally (0 credits used yet) · ${capturedClipCount} speech clip(s) ready for End Call${silentClipCount > 0 ? ` · ${silentClipCount} silent clip(s) discarded` : ''}`}
          </p>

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
                <span className="block text-xs text-[#6B5E4C]">
                  Best on laptop/earbuds: gently speaks 1 random saved cue at low volume after
                  ~2.5s of silence
                </span>
                {lastWhisperedCue && earbudWhisper && (
                  <span className="mt-1 block text-xs font-medium text-[#B85D19]">
                    Last whispered: “{lastWhisperedCue}”
                    {cueAudioBlocked && (
                      <button
                        type="button"
                        onClick={(ev) => {
                          ev.preventDefault();
                          ev.stopPropagation();
                          void cueAudioRef.current
                            ?.play()
                            .then(() => setCueAudioBlocked(false))
                            .catch(() => {});
                        }}
                        className="ml-2 underline"
                      >
                        Tap to unlock audio
                      </button>
                    )}
                  </span>
                )}
              </span>
            </label>
          )}
        </div>
      )}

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

      {endingStatus && (
        <p role="status" className="rounded-lg bg-white px-3 py-2 text-xs font-medium text-[#B85D19]">
          {endingStatus}
        </p>
      )}

      {!isListening && capturedClipCount > 0 && (
        <p role="status" className="rounded-lg bg-white px-3 py-2 text-xs font-medium text-[#557A5F]">
          Listening locally (0 credits used yet) · {capturedClipCount} speech clip(s) ready for End
          Call
          {silentClipCount > 0 ? ` · ${silentClipCount} silent clip(s) discarded` : ''}
        </p>
      )}

      {entries.length > 0 && (
        <div className="space-y-1.5 rounded-lg border border-[#E8DEC8] bg-white p-2.5">
          <div className="flex items-center justify-between text-xs font-semibold text-[#6B5E4C]">
            <span>Live Call Log</span>
          </div>
          <ul className="max-h-36 space-y-1.5 overflow-y-auto">
            {entries.map((entry) => (
              <li key={entry.id} className="rounded bg-[#FAF6EE] px-2.5 py-1.5 text-xs text-[#1F1A14]">
                <div className="flex items-center justify-between gap-2 text-xs text-[#6B5E4C]">
                  <span>{entry.sourceLang}</span>
                  <span>{entry.synced ? 'Synced' : 'Pending'}</span>
                </div>
                <p className="mt-0.5">{entry.text}</p>
                {entry.englishText && (
                  <p className="mt-0.5 text-xs text-[#557A5F]">(Translated) {entry.englishText}</p>
                )}
              </li>
            ))}
          </ul>
        </div>
      )}

      {called && (
        <>
          <button
            type="button"
            disabled={isEnding}
            onClick={() => void finalizeCall({ skipNote: true })}
            className="w-full rounded-xl border border-[#E8DEC8] bg-white px-4 py-3 text-sm font-semibold text-[#1F1A14] transition active:scale-[0.99] disabled:opacity-60"
          >
            Finish Without a Note
          </button>
          {endCallHint && (
            <p className="text-center text-xs text-[#6B5E4C]">Saves {endCallHint} into 1 cue</p>
          )}
          <button
            type="button"
            disabled={isEnding}
            onClick={() => void finalizeCall()}
            className="w-full rounded-xl bg-[#1F1A14] px-4 py-3 text-sm font-semibold text-white transition active:scale-[0.99] disabled:opacity-60"
          >
            {isEnding ? 'Ending Call...' : 'End Call'}
          </button>
        </>
      )}

      {(
        <div className="flex justify-center gap-6 text-sm font-medium text-[#4A3F32]">
          {!called && (
            <button type="button" onClick={markCalled} className="py-1.5 underline">
              I already called
            </button>
          )}
          <button
            type="button"
            disabled={isEnding}
            onClick={handleCancel}
            className="py-1.5 underline"
          >
            {called ? 'We didn’t talk' : 'Cancel'}
          </button>
        </div>
      )}
    </div>
  );
}

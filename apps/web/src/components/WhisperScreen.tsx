import { type RefObject, useEffect, useMemo, useState } from 'react';
import type { AuthCredentials, CallSession, EndCallResult, Member, SavedDrop } from '../lib/api';
import { CallSessionBar } from './CallSessionBar';

const AUDIO_NODES = new WeakMap<
  HTMLAudioElement,
  { ctx: AudioContext; analyser: AnalyserNode }
>();

function getOrAttachAnalyser(
  el: HTMLAudioElement,
): { ctx: AudioContext; analyser: AnalyserNode } | null {
  const existing = AUDIO_NODES.get(el);
  if (existing) {
    if (existing.ctx.state === 'suspended') {
      void existing.ctx.resume().catch(() => {});
    }
    return existing;
  }

  const AudioCtx =
    window.AudioContext ||
    (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
  if (!AudioCtx) return null;

  try {
    const ctx = new AudioCtx();
    const source = ctx.createMediaElementSource(el);
    const analyser = ctx.createAnalyser();
    analyser.fftSize = 64;
    source.connect(analyser);
    analyser.connect(ctx.destination);
    if (ctx.state === 'suspended') {
      void ctx.resume().catch(() => {});
    }
    const entry = { ctx, analyser };
    AUDIO_NODES.set(el, entry);
    return entry;
  } catch {
    return null;
  }
}

interface WhisperScreenProps {
  member: Member;
  session: CallSession | null;
  audioRef: RefObject<HTMLAudioElement | null>;
  speechLang: string;
  auth: AuthCredentials;
  cueDrops: SavedDrop[];
  onClose: () => void;
  onCallEnded: (result: EndCallResult) => void;
  onCancel: () => void;
  onCaptureSaved: (drop: SavedDrop) => void;
  onAuthError: (err: unknown) => void;
}

export function WhisperScreen({
  member,
  session,
  audioRef,
  speechLang,
  auth,
  cueDrops,
  onClose,
  onCallEnded,
  onCancel,
  onCaptureSaved,
  onAuthError,
}: WhisperScreenProps) {
  const [stage, setStage] = useState<'listening' | 'ready'>('listening');
  const [dialed, setDialed] = useState(false);
  const [tapToPlay, setTapToPlay] = useState(false);
  const [wordProgress, setWordProgress] = useState(0);
  const [pulseScale, setPulseScale] = useState(1);

  const words = useMemo(
    () => (member.whisperText ? member.whisperText.trim().split(/\s+/).filter(Boolean) : []),
    [member.whisperText],
  );

  useEffect(() => {
    const el = audioRef.current;
    if (!el || stage !== 'listening') return;

    let rafId = 0;
    let active = true;
    const startedAt = Date.now();
    const estimatedMs = Math.max(6000, words.length * 420);
    const freqData = new Uint8Array(32);

    const attached = getOrAttachAnalyser(el);

    const onEnded = () => {
      if (!active) return;
      setWordProgress(1);
      setStage('ready');
    };
    const onPlay = () => {
      if (active) setTapToPlay(false);
    };

    el.addEventListener('ended', onEnded);
    el.addEventListener('play', onPlay);

    if (el.ended) {
      setWordProgress(1);
      setStage('ready');
    } else if (el.paused) {
      void el.play().catch(() => {
        if (active) setTapToPlay(true);
      });
    }

    const tick = () => {
      if (!active) return;
      const dur = el.duration;
      if (Number.isFinite(dur) && dur > 0) {
        setWordProgress(Math.min(1, Math.max(0, el.currentTime / dur)));
      } else if (!el.paused) {
        setWordProgress(Math.min(0.96, (Date.now() - startedAt) / estimatedMs));
      }

      if (attached && !el.paused) {
        attached.analyser.getByteFrequencyData(freqData);
        let sum = 0;
        for (let i = 0; i < freqData.length; i++) sum += freqData[i];
        const norm = sum / (freqData.length * 255);
        const breath =
          1 + Math.max(norm * 0.24, 0.04 * (0.5 + 0.5 * Math.sin(Date.now() / 320)));
        setPulseScale(Number(breath.toFixed(3)));
      } else if (!el.paused) {
        const breath = 1 + 0.07 * (0.5 + 0.5 * Math.sin(Date.now() / 360));
        setPulseScale(Number(breath.toFixed(3)));
      } else {
        setPulseScale(1);
      }

      rafId = window.requestAnimationFrame(tick);
    };

    rafId = window.requestAnimationFrame(tick);
    return () => {
      active = false;
      window.cancelAnimationFrame(rafId);
      el.removeEventListener('ended', onEnded);
      el.removeEventListener('play', onPlay);
    };
  }, [audioRef, stage, words.length]);

  function handleSkip() {
    if (audioRef.current && !audioRef.current.paused) {
      audioRef.current.pause();
    }
    setStage('ready');
  }

  function handleReplay() {
    const el = audioRef.current;
    if (!el) return;
    setTapToPlay(false);
    setWordProgress(0);
    el.currentTime = 0;
    getOrAttachAnalyser(el);
    void el.play().catch(() => setTapToPlay(true));
    setStage('listening');
  }

  function handleTapPlay() {
    const el = audioRef.current;
    if (!el) return;
    setTapToPlay(false);
    getOrAttachAnalyser(el);
    void el.play().catch(() => setTapToPlay(true));
  }

  const litCount = Math.max(1, Math.ceil(wordProgress * words.length));

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label={`Pre-call whisper for ${member.name}`}
      className="fixed inset-0 z-40 overflow-y-auto bg-[#1F1A14] px-4 py-6 text-[#FAF6EE]"
    >
      <div className="mx-auto flex min-h-full max-w-md flex-col justify-between gap-6">
        <header className="flex items-center justify-between gap-3">
          <div>
            <p className="text-xs font-medium text-[#E6A15C]">
              {stage === 'listening' ? '10s Pre-Call Whisper' : 'Ready to Call'}
            </p>
            <h2 className="text-lg font-bold tracking-tight">
              {member.name} ·{' '}
              <span className="font-normal text-[#FAF6EE]/70">{member.relation}</span>
            </h2>
          </div>
          <button
            type="button"
            onClick={() => {
              if (audioRef.current && !audioRef.current.paused) audioRef.current.pause();
              onClose();
            }}
            className="rounded-lg border border-[#FAF6EE]/20 px-3 py-1.5 text-xs font-medium text-[#FAF6EE]/80 hover:border-[#FAF6EE]/40"
          >
            Minimize
          </button>
        </header>

        {stage === 'listening' && (
          <div className="flex flex-1 flex-col items-center justify-center gap-7 py-4 text-center">
            <div className="relative flex h-44 w-44 items-center justify-center">
              <div
                className="absolute inset-0 rounded-full transition-transform duration-150"
                style={{
                  transform: `scale(${pulseScale})`,
                  background:
                    'radial-gradient(circle, rgba(230,161,92,0.45) 0%, rgba(184,93,25,0.32) 55%, rgba(184,93,25,0) 75%)',
                }}
              />
              <button
                type="button"
                onClick={tapToPlay ? handleTapPlay : undefined}
                className="relative flex h-28 w-28 flex-col items-center justify-center rounded-full border border-[#E6A15C]/50 bg-[#2C241B] px-3 shadow-[0_0_32px_rgba(184,93,25,0.35)]"
              >
                <span className="text-xs font-semibold text-[#F7C873]">
                  {tapToPlay ? 'Tap to Play' : 'Listening'}
                </span>
                <span className="mt-1 text-[11px] text-[#FAF6EE]/70">{member.name}</span>
              </button>
            </div>

            {words.length > 0 && (
              <p className="max-w-sm text-lg font-medium leading-relaxed">
                {words.map((word, idx) => {
                  const isCurrent = idx === litCount - 1 && wordProgress < 1;
                  const isLit = idx < litCount;
                  return (
                    <span
                      key={`${idx}-${word}`}
                      className={`transition-colors duration-200 ${
                        isCurrent
                          ? 'text-[#F7C873]'
                          : isLit
                            ? 'text-[#FAF6EE]'
                            : 'text-[#FAF6EE]/40'
                      }`}
                    >
                      {word}{' '}
                    </span>
                  );
                })}
              </p>
            )}

            <button
              type="button"
              onClick={handleSkip}
              className="rounded-full border border-[#FAF6EE]/25 px-5 py-2 text-xs font-semibold text-[#FAF6EE]/90 hover:bg-[#FAF6EE]/10"
            >
              Skip to Dial
            </button>
          </div>
        )}

        {stage === 'ready' && (
          <div className="flex flex-1 flex-col justify-center gap-6">
            <div className="flex flex-col items-center gap-3 py-2 text-center">
              <a
                href={`tel:${member.phoneNumber}`}
                onClick={() => setDialed(true)}
                className="flex h-40 w-40 flex-col items-center justify-center rounded-full bg-[#2E6F40] px-4 text-center text-white shadow-[0_0_50px_rgba(46,111,64,0.45)] transition hover:scale-[1.02] active:scale-[0.98]"
              >
                <span className="text-2xl">📞</span>
                <span className="mt-1 text-base font-bold">Dial {member.name}</span>
                <span className="mt-0.5 text-[11px] text-white/80">{member.phoneNumber}</span>
              </a>

              <button
                type="button"
                onClick={handleReplay}
                className="text-xs font-medium text-[#E6A15C] underline"
              >
                Replay 10s Whisper
              </button>

              {member.whisperText && (
                <p className="max-w-sm text-xs leading-relaxed text-[#FAF6EE]/75">
                  “{member.whisperText}”
                </p>
              )}
            </div>

            {session ? (
              <div className="text-[#1F1A14]">
                <CallSessionBar
                  key={session.id}
                  member={member}
                  session={session}
                  stage="ready"
                  speechLang={speechLang}
                  auth={auth}
                  cueDrops={cueDrops}
                  hideDialButton
                  dialed={dialed}
                  onSkipWhisper={() => {}}
                  onCallEnded={onCallEnded}
                  onCancel={onCancel}
                  onCaptureSaved={onCaptureSaved}
                  onAuthError={onAuthError}
                />
              </div>
            ) : (
              <p className="text-center text-xs text-[#FAF6EE]/70">Connecting call session...</p>
            )}
          </div>
        )}
      </div>
    </div>
  );
}

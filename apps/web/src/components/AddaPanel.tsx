import { useEffect, useRef, useState } from 'react';
import { SARVAM_LANGUAGES } from '@khaana/shared';
import {
  type AddaEpisode,
  addaSegmentAudioUrl,
  ApiError,
  type AuthCredentials,
  fetchLatestAdda,
  generateAddaEpisode,
  prepareAddaSegment,
  type SparkGroup,
} from '../lib/api';
import { loadProtectedAudioUrl } from '../lib/audio';

interface AddaPanelProps {
  auth: AuthCredentials;
  groups?: SparkGroup[];
  onAuthError: (err: unknown) => void;
}

export function AddaPanel({ auth, groups = [], onAuthError }: AddaPanelProps) {
  const [selectedGroupId, setSelectedGroupId] = useState<string>('');
  const [targetLang, setTargetLang] = useState('hi-IN');
  const [episode, setEpisode] = useState<AddaEpisode | null>(null);
  const [loading, setLoading] = useState(true);
  const [generating, setGenerating] = useState(false);
  const [preparingIdx, setPreparingIdx] = useState<number | null>(null);
  const [activeIdx, setActiveIdx] = useState<number | null>(null);
  const [autoChain, setAutoChain] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [audioNotice, setAudioNotice] = useState<string | null>(null);

  const audioRef = useRef<HTMLAudioElement | null>(null);
  const revokeAudioRef = useRef<() => void>(() => {});

  useEffect(() => {
    let active = true;
    setLoading(true);
    setError(null);
    setActiveIdx(null);
    fetchLatestAdda(auth, selectedGroupId || null)
      .then((ep) => {
        if (active) setEpisode(ep);
      })
      .catch((err) => {
        if (!active) return;
        if (err instanceof ApiError && err.status === 401) {
          onAuthError(err);
          setError('Enter your circle key or passcode above to view Sunday Adda.');
        } else {
          setError(err instanceof Error ? err.message : 'Failed to load Sunday Adda.');
        }
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, [auth.circleKey, auth.passcode, selectedGroupId]);

  useEffect(() => {
    return () => {
      revokeAudioRef.current();
    };
  }, []);

  function handleError(err: unknown) {
    if (err instanceof ApiError && err.status === 401) {
      onAuthError(err);
    }
    setError(err instanceof Error ? err.message : 'Sunday Adda request failed.');
  }

  async function handleGenerate() {
    if (generating) return;
    setError(null);
    setAudioNotice(null);
    setGenerating(true);
    setActiveIdx(null);
    setAutoChain(false);

    try {
      const created = await generateAddaEpisode(targetLang, auth, selectedGroupId || null);
      setEpisode(created);
    } catch (err) {
      handleError(err);
    } finally {
      setGenerating(false);
    }
  }

  async function ensureSegmentPrepared(ep: AddaEpisode, idx: number): Promise<boolean> {
    const currentSeg = ep.segments[idx];
    if (!currentSeg) return false;
    if (currentSeg.hasAudio) return true;

    setPreparingIdx(idx);
    try {
      const res = await prepareAddaSegment(ep.id, idx, auth);
      setEpisode((prev) => {
        if (!prev || prev.id !== ep.id) return prev;
        return {
          ...prev,
          segments: prev.segments.map((s) =>
            s.idx === idx ? { ...s, textNative: res.textNative, hasAudio: true } : s,
          ),
        };
      });
      return true;
    } catch (err) {
      handleError(err);
      return false;
    } finally {
      setPreparingIdx(null);
    }
  }

  // Background-only: prepares idx+1 server-side without touching preparingIdx UI.
  function prefetchNextSegment(ep: AddaEpisode, idx: number) {
    const next = ep.segments[idx + 1];
    if (!next || next.hasAudio) return;
    void prepareAddaSegment(ep.id, next.idx, auth)
      .then((res) => {
        setEpisode((prev) =>
          prev && prev.id === ep.id
            ? {
                ...prev,
                segments: prev.segments.map((s) =>
                  s.idx === next.idx ? { ...s, textNative: res.textNative, hasAudio: true } : s,
                ),
              }
            : prev,
        );
      })
      .catch(() => {});
  }

  async function playSegment(idx: number, chainAll: boolean) {
    if (!episode) return;
    setError(null);
    setAudioNotice(null);
    setAutoChain(chainAll);

    const alreadyReady = Boolean(episode.segments[idx]?.hasAudio);
    const ready = await ensureSegmentPrepared(episode, idx);
    if (!ready) return;
    prefetchNextSegment(episode, idx);

    const el = audioRef.current;
    if (!el) return;

    try {
      const loaded = await loadProtectedAudioUrl(
        addaSegmentAudioUrl(episode.id, idx),
        auth,
      );
      revokeAudioRef.current();
      revokeAudioRef.current = loaded.revoke;

      setActiveIdx(idx);
      if (el.src !== loaded.url) {
        el.src = loaded.url;
      }
      if (el.readyState >= 1) el.currentTime = 0;

      void el.play().catch(() => {
        setAudioNotice(
          alreadyReady
            ? 'Tap Play on the audio player above to listen to this segment.'
            : 'Segment audio is ready — tap Play above to listen.',
        );
      });
    } catch (err) {
      handleError(err);
    }
  }

  async function handleSegmentEnded() {
    if (!autoChain || !episode || activeIdx === null) return;
    const nextIdx = activeIdx + 1;
    if (nextIdx >= episode.segments.length) {
      setAutoChain(false);
      return;
    }
    await playSegment(nextIdx, true);
  }

  const activeSeg =
    episode && activeIdx !== null ? episode.segments[activeIdx] ?? null : null;

  return (
    <section aria-label="Sunday Adda Weekly Recap" className="space-y-4">
      <div className="space-y-3 rounded-2xl border border-[#E8DEC8] bg-white p-4">
        <div>
          <h2 className="text-base font-semibold text-[#1F1A14]">Sunday Adda · Family Radio</h2>
          <p className="mt-0.5 text-xs text-[#6B5E4C]">
            Turns recent family &amp; group notes into a 3–4 part spoken weekly recap.
          </p>
        </div>

        {groups.length > 0 && (
          <div className="flex flex-wrap gap-1.5">
            {[
              { id: '', label: 'All Circle' },
              ...groups.map((g) => ({ id: g.id, label: g.name })),
            ].map((opt) => (
              <button
                key={opt.id || 'all'}
                type="button"
                onClick={() => setSelectedGroupId(opt.id)}
                className={`rounded-lg border px-2.5 py-1 text-xs font-medium ${
                  selectedGroupId === opt.id
                    ? 'border-[#1F1A14] bg-[#1F1A14] text-white'
                    : 'border-[#E8DEC8] bg-[#FAF6EE] text-[#4A3F32]'
                }`}
              >
                {opt.label}
              </button>
            ))}
          </div>
        )}

        <div className="flex gap-2">
          <select
            aria-label="Adda briefing language"
            value={targetLang}
            onChange={(e) => setTargetLang(e.target.value)}
            className="min-w-0 flex-1 rounded-xl border border-[#E8DEC8] bg-[#FAF6EE] px-3 py-2.5 text-xs text-[#1F1A14] outline-none focus:border-[#B85D19]"
          >
            {SARVAM_LANGUAGES.map((l) => (
              <option key={l.code} value={l.code}>
                {l.label} ({l.nativeName})
              </option>
            ))}
          </select>
          <button
            type="button"
            disabled={generating}
            onClick={handleGenerate}
            className="shrink-0 rounded-xl bg-[#B85D19] px-4 py-2.5 text-xs font-semibold text-white transition active:scale-[0.99] disabled:opacity-50"
          >
            {generating ? 'Drafting...' : 'Generate Weekly Adda'}
          </button>
        </div>

        {error && (
          <p
            role="alert"
            className="rounded-lg border border-[#C83E2B]/30 bg-[#FFF5F3] px-3 py-2 text-xs text-[#9B291B]"
          >
            {error}
          </p>
        )}
      </div>

      {loading && (
        <div className="rounded-2xl border border-[#E8DEC8] bg-white p-5 text-sm text-[#6B5E4C]">
          Loading latest Sunday Adda...
        </div>
      )}

      {!loading && !episode && (
        <div className="rounded-2xl border border-[#E8DEC8] bg-white p-5 text-center text-sm text-[#6B5E4C]">
          No Sunday Adda episode yet. Record a voice note or tap <strong>Load Demo</strong>, then
          generate your weekly recap!
        </div>
      )}

      {episode && (
        <div className="space-y-3 rounded-2xl border border-[#E8DEC8] bg-white p-4">
          <div className="flex items-start justify-between gap-2">
            <div>
              <h3 className="text-base font-semibold text-[#1F1A14]">{episode.title}</h3>
              <p className="text-xs text-[#6B5E4C]">
                {episode.targetLang} · {episode.segments.length} segments
              </p>
            </div>
            <button
              type="button"
              disabled={preparingIdx !== null || episode.segments.length === 0}
              onClick={() => void playSegment(0, true)}
              className="shrink-0 rounded-xl bg-[#1F1A14] px-3.5 py-2 text-xs font-semibold text-white disabled:opacity-50"
            >
              Play Full Episode
            </button>
          </div>

          <div
            className={
              activeSeg && activeSeg.hasAudio
                ? 'space-y-1.5 rounded-xl border border-[#E8DEC8] bg-[#FAF6EE] p-3'
                : 'hidden'
            }
          >
            {activeSeg && (
              <p className="text-xs font-semibold text-[#B85D19]">
                Now playing part {activeSeg.idx + 1}: {activeSeg.speakerLabel}
              </p>
            )}
            <audio
              ref={audioRef}
              controls
              playsInline
              preload="metadata"
              onEnded={() => void handleSegmentEnded()}
              className="w-full"
            />
            {audioNotice && <p className="text-xs text-[#6B5E4C]">{audioNotice}</p>}
          </div>

          <ol className="space-y-2.5">
            {episode.segments.map((seg) => {
              const isPreparing = preparingIdx === seg.idx;
              const isActive = activeIdx === seg.idx;
              return (
                <li
                  key={seg.idx}
                  className={`space-y-2 rounded-xl border p-3 ${
                    isActive
                      ? 'border-[#B85D19]/50 bg-[#FFF8EE]'
                      : 'border-[#E8DEC8] bg-[#FAF6EE]'
                  }`}
                >
                  <div className="flex items-center justify-between gap-2 text-xs">
                    <span className="font-semibold text-[#4A3F32]">
                      {seg.idx + 1}. {seg.speakerLabel} · {seg.memberName}
                    </span>
                    <span className={seg.hasAudio ? 'font-medium text-[#2E6F40]' : 'text-[#6B5E4C]'}>
                      {isPreparing ? 'Synthesizing...' : seg.hasAudio ? 'Audio ready' : 'Not prepared'}
                    </span>
                  </div>

                  {seg.textNative && (
                    <p className="text-sm leading-relaxed text-[#1F1A14]">{seg.textNative}</p>
                  )}
                  {(!seg.textNative || seg.textNative !== seg.textEnglish) && (
                    <p className="text-xs leading-relaxed text-[#6B5E4C]">
                      {seg.textNative ? `(English) ${seg.textEnglish}` : seg.textEnglish}
                    </p>
                  )}

                  <div className="flex gap-2">
                    <button
                      type="button"
                      disabled={isPreparing}
                      onClick={() => void playSegment(seg.idx, false)}
                      className="rounded-lg bg-[#2E6F40] px-3 py-1.5 text-xs font-semibold text-white disabled:opacity-50"
                    >
                      {isPreparing ? 'Preparing...' : 'Play Segment'}
                    </button>
                    {!seg.hasAudio && (
                      <button
                        type="button"
                        disabled={isPreparing}
                        onClick={() => void ensureSegmentPrepared(episode, seg.idx)}
                        className="rounded-lg border border-[#E8DEC8] bg-white px-3 py-1.5 text-xs font-medium text-[#4A3F32] disabled:opacity-50"
                      >
                        Prepare Audio
                      </button>
                    )}
                  </div>
                </li>
              );
            })}
          </ol>
        </div>
      )}
    </section>
  );
}

import { type FormEvent, useCallback, useEffect, useRef, useState } from 'react';
import { SARVAM_LANGUAGES } from '@khaana/shared';
import {
  fetchJoinGroup,
  guestAddaAudioUrl,
  joinGroup,
  type JoinGroupDetails,
  prepareGuestAddaSegment,
  type SavedDrop,
  submitGuestStory,
} from '../lib/api';
import { type RecordedClip, VoiceRecorder } from './VoiceRecorder';

interface JoinGroupViewProps {
  token: string;
}

interface StoredGuestMember {
  id: string;
  displayName: string;
  preferredLanguage: string;
}

function guestStorageKey(token: string): string {
  return `khaya_guest_${token}`;
}

export function JoinGroupView({ token }: JoinGroupViewProps) {
  const [details, setDetails] = useState<JoinGroupDetails | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const [displayName, setDisplayName] = useState('');
  const [preferredLang, setPreferredLang] = useState('hi-IN');
  const [joining, setJoining] = useState(false);

  const [guestMember, setGuestMember] = useState<StoredGuestMember | null>(() => {
    try {
      const raw = localStorage.getItem(guestStorageKey(token));
      return raw ? (JSON.parse(raw) as StoredGuestMember) : null;
    } catch {
      return null;
    }
  });

  const [savingStory, setSavingStory] = useState(false);
  const [savedStory, setSavedStory] = useState<SavedDrop | null>(null);

  const [preparingIdx, setPreparingIdx] = useState<number | null>(null);
  const [activeIdx, setActiveIdx] = useState<number | null>(null);
  const [autoChain, setAutoChain] = useState(false);
  const [audioNotice, setAudioNotice] = useState<string | null>(null);
  const audioRef = useRef<HTMLAudioElement | null>(null);

  const loadGroup = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const data = await fetchJoinGroup(token);
      setDetails(data);
      setGuestMember((prev) => {
        if (!prev) return null;
        const stillExists = data.members.find((m) => m.id === prev.id);
        if (!stillExists) {
          localStorage.removeItem(guestStorageKey(token));
          return null;
        }
        return stillExists;
      });
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not load this invite link.');
    } finally {
      setLoading(false);
    }
  }, [token]);

  useEffect(() => {
    void loadGroup();
  }, [loadGroup]);

  async function handleJoinSubmit(e: FormEvent) {
    e.preventDefault();
    if (joining) return;
    setError(null);
    setJoining(true);
    try {
      const created = await joinGroup(token, {
        displayName,
        preferredLanguage: preferredLang,
      });
      const stored: StoredGuestMember = {
        id: created.id,
        displayName: created.displayName,
        preferredLanguage: created.preferredLanguage,
      };
      localStorage.setItem(guestStorageKey(token), JSON.stringify(stored));
      setGuestMember(stored);
      setDisplayName('');
      await loadGroup();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not join group.');
    } finally {
      setJoining(false);
    }
  }

  async function handleStorySave(clip: RecordedClip): Promise<boolean> {
    if (!guestMember) return false;
    setError(null);
    setSavingStory(true);
    try {
      const drop = await submitGuestStory(token, {
        audio: clip.blob,
        filename: clip.filename,
        memberId: guestMember.id,
      });
      setSavedStory(drop);
      return true;
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not save your voice story.');
      return false;
    } finally {
      setSavingStory(false);
    }
  }

  async function playEpisodeSegment(idx: number, chainAll: boolean) {
    const ep = details?.latestEpisode;
    if (!ep || !ep.segments[idx]) return;
    setError(null);
    setAudioNotice(null);
    setAutoChain(chainAll);

    const alreadyReady = Boolean(ep.segments[idx].hasAudio);
    if (!alreadyReady) {
      setPreparingIdx(idx);
      try {
        const res = await prepareGuestAddaSegment(token, ep.id, idx);
        setDetails((prev) =>
          prev?.latestEpisode && prev.latestEpisode.id === ep.id
            ? {
                ...prev,
                latestEpisode: {
                  ...prev.latestEpisode,
                  segments: prev.latestEpisode.segments.map((s) =>
                    s.idx === idx ? { ...s, textNative: res.textNative, hasAudio: true } : s,
                  ),
                },
              }
            : prev,
        );
      } catch (err) {
        setError(err instanceof Error ? err.message : 'Failed to prepare audio.');
        return;
      } finally {
        setPreparingIdx(null);
      }
    }

    const el = audioRef.current;
    if (!el) return;
    const url = guestAddaAudioUrl(token, ep.id, idx);
    if (el.src !== url) el.src = url;
    if (el.readyState >= 1) el.currentTime = 0;
    setActiveIdx(idx);
    void el.play().catch(() => {
      setAudioNotice('Tap Play on the audio bar above to listen to this segment.');
    });
  }

  async function handleSegmentEnded() {
    const ep = details?.latestEpisode;
    if (!autoChain || !ep || activeIdx === null) return;
    const nextIdx = activeIdx + 1;
    if (nextIdx >= ep.segments.length) {
      setAutoChain(false);
      return;
    }
    await playEpisodeSegment(nextIdx, true);
  }

  const ep = details?.latestEpisode ?? null;
  const activeSeg = ep && activeIdx !== null ? ep.segments[activeIdx] ?? null : null;

  return (
    <div className="min-h-screen bg-[#FAF6EE] px-4 py-8 text-[#1F1A14]">
      <main className="mx-auto max-w-md space-y-5">
        <header className="text-center">
          <p className="text-xs font-semibold uppercase tracking-wide text-[#B85D19]">
            Khaana Khaya? · Chai Spark Group
          </p>
          <h1 className="mt-1 text-2xl font-bold tracking-tight">
            {details ? details.groupName : 'Joining Circle'}
          </h1>
          {details && (
            <p className="mt-1 text-xs text-[#6B5E4C]">
              Hosted by {details.ownerName} · {details.memberCount} / {details.maxMembers} joined
            </p>
          )}
        </header>

        {loading && (
          <div className="rounded-2xl border border-[#E8DEC8] bg-white p-6 text-center text-sm text-[#6B5E4C]">
            Loading Chai Spark group...
          </div>
        )}

        {error && (
          <div
            role="alert"
            className="rounded-2xl border border-[#C83E2B]/30 bg-[#FFF5F3] p-4 text-sm text-[#9B291B]"
          >
            {error}
          </div>
        )}

        {details && (
          <>
            <section className="space-y-3 rounded-2xl border border-[#E8DEC8] bg-white p-4">
              <div className="flex items-center justify-between">
                <h2 className="text-sm font-semibold text-[#1F1A14]">Members in this Group</h2>
                <span className="rounded-full bg-[#FAF6EE] px-2.5 py-0.5 text-[11px] font-medium text-[#6B5E4C]">
                  {details.memberCount} / {details.maxMembers}
                </span>
              </div>
              {details.members.length === 0 ? (
                <p className="text-xs text-[#6B5E4C]">Be the first to join with your name below.</p>
              ) : (
                <div className="flex flex-wrap gap-1.5">
                  {details.members.map((m) => (
                    <span
                      key={m.id}
                      className={`rounded-full border px-2.5 py-1 text-xs ${
                        guestMember?.id === m.id
                          ? 'border-[#2E6F40] bg-[#F2F9F4] font-semibold text-[#2E6F40]'
                          : 'border-[#E8DEC8] bg-[#FAF6EE] text-[#4A3F32]'
                      }`}
                    >
                      {m.displayName}
                    </span>
                  ))}
                </div>
              )}
            </section>

            {!guestMember ? (
              details.memberCount >= details.maxMembers ? (
                <div className="rounded-2xl border border-[#D9822B]/40 bg-[#FFF8EE] p-4 text-sm text-[#8E430D]">
                  This group is full ({details.maxMembers}/{details.maxMembers}). You can still
                  listen to Sunday Adda episodes below.
                </div>
              ) : (
                <form
                  onSubmit={handleJoinSubmit}
                  className="space-y-3 rounded-2xl border border-[#E8DEC8] bg-white p-4"
                >
                  <div>
                    <h2 className="text-base font-semibold text-[#1F1A14]">
                      Join without creating an account
                    </h2>
                    <p className="mt-0.5 text-xs text-[#6B5E4C]">
                      Share &lt;=25s voice stories and hear the weekly Sunday Adda podcast.
                    </p>
                  </div>
                  <input
                    required
                    value={displayName}
                    onChange={(e) => setDisplayName(e.target.value)}
                    placeholder="Your name (e.g. Buaji, Kabir)"
                    maxLength={48}
                    className="w-full rounded-xl border border-[#E8DEC8] bg-[#FAF6EE] px-3 py-2.5 text-sm outline-none focus:border-[#B85D19]"
                  />
                  <select
                    aria-label="Your preferred language"
                    value={preferredLang}
                    onChange={(e) => setPreferredLang(e.target.value)}
                    className="w-full rounded-xl border border-[#E8DEC8] bg-[#FAF6EE] px-3 py-2.5 text-sm outline-none focus:border-[#B85D19]"
                  >
                    {SARVAM_LANGUAGES.map((l) => (
                      <option key={l.code} value={l.code}>
                        {l.label} ({l.nativeName})
                      </option>
                    ))}
                  </select>
                  <button
                    type="submit"
                    disabled={joining}
                    className="w-full rounded-xl bg-[#B85D19] px-4 py-3 text-sm font-semibold text-white disabled:opacity-50"
                  >
                    {joining ? 'Joining...' : `Join ${details.groupName}`}
                  </button>
                </form>
              )
            ) : (
              <section className="space-y-3 rounded-2xl border border-[#E8DEC8] bg-white p-4">
                <div className="flex items-center justify-between gap-2">
                  <div>
                    <p className="text-xs font-semibold text-[#2E6F40]">
                      Joined as {guestMember.displayName}
                    </p>
                    <h2 className="text-base font-semibold text-[#1F1A14]">
                      Share a 25s Voice Story
                    </h2>
                  </div>
                  <button
                    type="button"
                    onClick={() => {
                      localStorage.removeItem(guestStorageKey(token));
                      setGuestMember(null);
                      setSavedStory(null);
                    }}
                    className="text-xs text-[#6B5E4C] underline"
                  >
                    Switch name
                  </button>
                </div>

                <VoiceRecorder
                  disabled={savingStory}
                  isSaving={savingStory}
                  buttonLabel="Tap to Share Voice Story"
                  saveLabel="Send to Group"
                  onSave={handleStorySave}
                />

                {savedStory && (
                  <div className="space-y-1 rounded-xl border border-[#2E6F40]/30 bg-[#F2F9F4] p-3">
                    <p className="text-xs font-semibold text-[#2E6F40]">
                      Saved! Added for the next Sunday Adda.
                    </p>
                    <p className="text-sm text-[#1F1A14]">{savedStory.cleanText}</p>
                    {savedStory.sourceLang !== 'en-IN' &&
                      savedStory.englishCanonicalText &&
                      savedStory.englishCanonicalText !== savedStory.cleanText && (
                        <p className="text-xs text-[#557A5F]">
                          (Translated) {savedStory.englishCanonicalText}
                        </p>
                      )}
                  </div>
                )}
              </section>
            )}

            <section className="space-y-3 rounded-2xl border border-[#E8DEC8] bg-white p-4">
              <div className="flex items-start justify-between gap-2">
                <div>
                  <h2 className="text-base font-semibold text-[#1F1A14]">Sunday Adda Podcast</h2>
                  <p className="text-xs text-[#6B5E4C]">
                    {ep ? ep.title : 'No weekly episode generated yet.'}
                  </p>
                </div>
                {ep && ep.segments.length > 0 && (
                  <button
                    type="button"
                    disabled={preparingIdx !== null}
                    onClick={() => void playEpisodeSegment(0, true)}
                    className="shrink-0 rounded-xl bg-[#1F1A14] px-3 py-2 text-xs font-semibold text-white disabled:opacity-50"
                  >
                    Play Episode
                  </button>
                )}
              </div>

              {ep && (
                <>
                  <div
                    className={
                      activeSeg && activeSeg.hasAudio
                        ? 'space-y-1.5 rounded-xl border border-[#E8DEC8] bg-[#FAF6EE] p-3'
                        : 'hidden'
                    }
                  >
                    {activeSeg && (
                      <p className="text-xs font-semibold text-[#B85D19]">
                        Playing part {activeSeg.idx + 1}: {activeSeg.speakerLabel}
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
                    {audioNotice && <p className="text-[11px] text-[#6B5E4C]">{audioNotice}</p>}
                  </div>

                  <ol className="space-y-2">
                    {ep.segments.map((seg) => (
                      <li
                        key={seg.idx}
                        className="space-y-1.5 rounded-xl border border-[#E8DEC8] bg-[#FAF6EE] p-3"
                      >
                        <div className="flex items-center justify-between gap-2 text-[11px]">
                          <span className="font-semibold text-[#4A3F32]">
                            {seg.idx + 1}. {seg.speakerLabel}
                          </span>
                          <button
                            type="button"
                            disabled={preparingIdx !== null}
                            onClick={() => void playEpisodeSegment(seg.idx, false)}
                            className="rounded-lg bg-[#2E6F40] px-2.5 py-1 text-[11px] font-semibold text-white disabled:opacity-50"
                          >
                            {preparingIdx === seg.idx ? 'Preparing...' : 'Play'}
                          </button>
                        </div>
                        <p className="text-sm text-[#1F1A14]">
                          {seg.textNative || seg.textEnglish}
                        </p>
                      </li>
                    ))}
                  </ol>
                </>
              )}
            </section>
          </>
        )}
      </main>
    </div>
  );
}

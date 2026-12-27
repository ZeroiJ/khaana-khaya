import { type FormEvent, useCallback, useEffect, useRef, useState } from 'react';
import { hasFreshCareState, SARVAM_LANGUAGES, sortMembersByUrgency } from '@khaana/shared';
import { AddaPanel } from './components/AddaPanel';
import { CallSessionBar, readCallBuffer } from './components/CallSessionBar';
import {
  emotionalToneLabel,
  formatDaysLabel,
  RadarPanel,
  urgencyMeta,
} from './components/RadarPanel';
import { SparkReplyView } from './components/SparkReplyView';
import { VoiceRecorder, type RecordedClip } from './components/VoiceRecorder';
import { WhisperScreen } from './components/WhisperScreen';
import {
  ApiError,
  type CallSession,
  type CreatedSpark,
  createMember,
  createSpark,
  fetchHealth,
  fetchMemberDrops,
  fetchMembers,
  type Member,
  refreshMemberRadar,
  refreshWhisper,
  resolveMemberPromise,
  type SavedDrop,
  seedDemoFamily,
  startCallSession,
  uploadDrop,
  whisperAudioUrl,
} from './lib/api';
import { loadProtectedAudioUrl } from './lib/audio';

const HERO_PHRASES: ReadonlyArray<{ script: string; language: string }> = [
  { script: 'खाना खाया?', language: 'Hindi' },
  { script: 'Did you eat?', language: 'English' },
  { script: 'जेवलास का?', language: 'Marathi' },
  { script: 'சாப்பிட்டியா?', language: 'Tamil' },
  { script: 'খেয়েছো?', language: 'Bengali' },
  { script: 'જમ્યા?', language: 'Gujarati' },
  { script: 'ಊಟ ಆಯ್ತಾ?', language: 'Kannada' },
  { script: 'ഭക്ഷണം കഴിച്ചോ?', language: 'Malayalam' },
  { script: 'ଖାଇଲଣି?', language: 'Odia' },
  { script: 'ਰੋਟੀ ਖਾਧੀ?', language: 'Punjabi' },
  { script: 'తిన్నావా?', language: 'Telugu' },
];

const PASSCODE_STORAGE_KEY = 'khaya_passcode';

function languageLabel(code: string): string {
  const match = SARVAM_LANGUAGES.find((l) => l.code === code);
  return match ? `${match.nativeName} (${match.code})` : code;
}

function formatDropKindBadge(kind: string): string {
  if (kind === 'chai_spark') return 'Chai Spark';
  if (kind === 'call_capture') return 'Live Call';
  if (kind === 'debrief') return 'Debrief';
  return kind;
}

export function App() {
  const sparkMatch = window.location.pathname.match(/^\/spark\/([^/]+)\/?$/);
  if (sparkMatch) {
    return <SparkReplyView token={decodeURIComponent(sparkMatch[1])} />;
  }
  return <WingmanApp />;
}

function WingmanApp() {
  const [tab, setTab] = useState<'wingman' | 'radar' | 'adda'>('wingman');
  const [heroIdx, setHeroIdx] = useState(0);
  const [members, setMembers] = useState<Member[]>([]);
  const [selectedId, setSelectedId] = useState<string>('');
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);

  const [passcodeRequired, setPasscodeRequired] = useState(false);
  const [passcode, setPasscode] = useState(() => localStorage.getItem(PASSCODE_STORAGE_KEY) ?? '');
  const [passcodeDraft, setPasscodeDraft] = useState(passcode);
  const [showPasscodeBox, setShowPasscodeBox] = useState(false);

  const [showAddForm, setShowAddForm] = useState(false);
  const [newName, setNewName] = useState('');
  const [newRelation, setNewRelation] = useState('');
  const [newPhone, setNewPhone] = useState('');
  const [newLang, setNewLang] = useState('hi-IN');
  const [addingMember, setAddingMember] = useState(false);
  const [seedingDemo, setSeedingDemo] = useState(false);

  const [speechLang, setSpeechLang] = useState('auto');
  const [whisperLang, setWhisperLang] = useState('');
  const [isSavingDrop, setIsSavingDrop] = useState(false);
  const [isRefreshingWhisper, setIsRefreshingWhisper] = useState(false);
  const [refreshingRadarMemberId, setRefreshingRadarMemberId] = useState<string | null>(null);
  const [resolvingPromiseKey, setResolvingPromiseKey] = useState<string | null>(null);
  const [actionError, setActionError] = useState<string | null>(null);

  const [lastDrop, setLastDrop] = useState<SavedDrop | null>(null);
  const [recentDrops, setRecentDrops] = useState<SavedDrop[]>([]);
  const [audioVersion, setAudioVersion] = useState<number>(() => Date.now());
  const [whisperPlayableUrl, setWhisperPlayableUrl] = useState<string | null>(null);
  const whisperAudioRef = useRef<HTMLAudioElement | null>(null);

  const [activeCall, setActiveCall] = useState<{
    session: CallSession;
    stage: 'listening' | 'ready';
  } | null>(null);
  const [whisperScreenOpen, setWhisperScreenOpen] = useState(false);
  const [startingCall, setStartingCall] = useState(false);

  const [showSparkPanel, setShowSparkPanel] = useState(false);
  const [customQuestion, setCustomQuestion] = useState('');
  const [creatingSpark, setCreatingSpark] = useState(false);
  const [createdSpark, setCreatedSpark] = useState<CreatedSpark | null>(null);
  const [copiedSpark, setCopiedSpark] = useState(false);

  useEffect(() => {
    const id = window.setInterval(() => {
      setHeroIdx((prev) => (prev + 1) % HERO_PHRASES.length);
    }, 2600);
    return () => window.clearInterval(id);
  }, []);

  const loadCircleMembers = useCallback(async (activePasscode: string) => {
    setLoading(true);
    setLoadError(null);
    try {
      const health = await fetchHealth();
      setPasscodeRequired(health.passcodeRequired);
      if (health.passcodeRequired && !activePasscode) {
        setShowPasscodeBox(true);
        setMembers([]);
        setLoading(false);
        return;
      }

      const list = await fetchMembers(activePasscode);
      setMembers(list);
      setSelectedId((prev) => (prev && list.some((m) => m.id === prev) ? prev : list[0]?.id ?? ''));
    } catch (err) {
      if (err instanceof ApiError && err.status === 401) {
        setPasscodeRequired(true);
        setShowPasscodeBox(true);
        setMembers([]);
        setLoadError('Enter your circle passcode to unlock family notes.');
      } else {
        setLoadError(err instanceof Error ? err.message : 'Could not connect to API.');
      }
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadCircleMembers(passcode);
  }, [passcode, loadCircleMembers]);

  useEffect(() => {
    if (!selectedId) {
      setRecentDrops([]);
      setActiveCall(null);
      return;
    }

    // Restore un-ended call session from localStorage without starting mic recording.
    const stored = readCallBuffer(selectedId);
    if (stored) {
      setActiveCall({
        session: {
          id: stored.sessionId,
          memberId: selectedId,
          status: 'active',
          startedAt: stored.startedAt,
        },
        stage: 'ready',
      });
    } else {
      setActiveCall(null);
    }

    let active = true;
    fetchMemberDrops(selectedId, passcode)
      .then((drops) => {
        if (active) setRecentDrops(drops);
      })
      .catch((err) => {
        if (!active) return;
        if (err instanceof ApiError && err.status === 401) {
          setPasscodeRequired(true);
          setShowPasscodeBox(true);
        }
        setRecentDrops([]);
      });
    return () => {
      active = false;
    };
  }, [selectedId, passcode]);

  const sortedMembers = sortMembersByUrgency(members);
  const selectedMember = sortedMembers.find((m) => m.id === selectedId) ?? null;

  useEffect(() => {
    if (!selectedMember?.hasWhisper) {
      setWhisperPlayableUrl(null);
      return;
    }

    const controller = new AbortController();
    let revoke = () => {};
    let active = true;

    loadProtectedAudioUrl(
      whisperAudioUrl(selectedMember.id, audioVersion),
      passcode,
      controller.signal,
    )
      .then((loaded) => {
        if (!active) {
          loaded.revoke();
          return;
        }
        revoke = loaded.revoke;
        setWhisperPlayableUrl(loaded.url);
      })
      .catch((err) => {
        if (!active || controller.signal.aborted) return;
        if (err instanceof ApiError && err.status === 401) {
          setPasscodeRequired(true);
          setShowPasscodeBox(true);
        }
        setWhisperPlayableUrl(null);
      });

    return () => {
      active = false;
      controller.abort();
      revoke();
    };
  }, [selectedMember?.id, selectedMember?.hasWhisper, audioVersion, passcode]);

  function handlePasscodeSave(e: FormEvent) {
    e.preventDefault();
    const clean = passcodeDraft.trim();
    localStorage.setItem(PASSCODE_STORAGE_KEY, clean);
    setPasscode(clean);
    setShowPasscodeBox(false);
    setActionError(null);
    setLoadError(null);
  }

  function handleApiFailure(err: unknown) {
    if (err instanceof ApiError && err.status === 401) {
      setPasscodeRequired(true);
      setShowPasscodeBox(true);
    }
    setActionError(err instanceof Error ? err.message : 'Something went wrong.');
  }

  function selectMember(id: string) {
    setSelectedId(id);
    setLastDrop(null);
    setActionError(null);
    setCreatedSpark(null);
    setCustomQuestion('');
    setWhisperScreenOpen(false);
  }

  async function handleLoadDemo() {
    if (seedingDemo) return;
    setActionError(null);
    setSeedingDemo(true);
    try {
      await seedDemoFamily(passcode);
      const list = await fetchMembers(passcode);
      setMembers(list);
      const target = list.find((m) => m.id === selectedId) ?? list[0] ?? null;
      if (target) {
        selectMember(target.id);
        const drops = await fetchMemberDrops(target.id, passcode).catch(() => []);
        setRecentDrops(drops);
        if (!target.hasWhisper) {
          void triggerWhisperRefresh(target.id, whisperLang || undefined);
        }
      }
    } catch (err) {
      handleApiFailure(err);
    } finally {
      setSeedingDemo(false);
    }
  }

  async function handleAddContact(e: FormEvent) {
    e.preventDefault();
    if (addingMember) return;
    setActionError(null);
    setAddingMember(true);
    try {
      const created = await createMember(
        {
          name: newName,
          relation: newRelation,
          phoneNumber: newPhone,
          preferredLanguage: newLang,
        },
        passcode,
      );
      setMembers((prev) => [...prev, created]);
      selectMember(created.id);
      setNewName('');
      setNewRelation('');
      setNewPhone('');
      setShowAddForm(false);
    } catch (err) {
      handleApiFailure(err);
    } finally {
      setAddingMember(false);
    }
  }

  async function triggerWhisperRefresh(memberId: string, briefingLang?: string) {
    setIsRefreshingWhisper(true);
    try {
      const refreshed = await refreshWhisper(memberId, briefingLang || undefined, passcode);
      setMembers((prev) =>
        prev.map((m) =>
          m.id === memberId
            ? {
                ...m,
                hasWhisper: true,
                whisperText: refreshed.whisperText,
                whisperUpdatedAt: refreshed.updatedAt,
              }
            : m,
        ),
      );
      setAudioVersion(refreshed.updatedAt);
    } catch (err) {
      handleApiFailure(err);
    } finally {
      setIsRefreshingWhisper(false);
    }
  }

  async function handleRefreshRadar(memberId: string) {
    if (refreshingRadarMemberId) return;
    setActionError(null);
    setRefreshingRadarMemberId(memberId);
    try {
      const careState = await refreshMemberRadar(memberId, passcode);
      setMembers((prev) => prev.map((m) => (m.id === memberId ? { ...m, careState } : m)));
    } catch (err) {
      handleApiFailure(err);
    } finally {
      setRefreshingRadarMemberId(null);
    }
  }

  async function handleResolvePromise(memberId: string, index: number) {
    if (resolvingPromiseKey !== null) return;
    setActionError(null);
    setResolvingPromiseKey(`${memberId}:${index}`);
    try {
      const careState = await resolveMemberPromise(memberId, { index }, passcode);
      setMembers((prev) => prev.map((m) => (m.id === memberId ? { ...m, careState } : m)));
    } catch (err) {
      handleApiFailure(err);
    } finally {
      setResolvingPromiseKey(null);
    }
  }

  async function handleSaveClip(clip: RecordedClip): Promise<boolean> {
    if (!selectedMember) return false;
    setActionError(null);
    setIsSavingDrop(true);

    try {
      const drop = await uploadDrop(
        {
          audio: clip.blob,
          filename: clip.filename,
          aboutMemberId: selectedMember.id,
          sourceLang: speechLang,
        },
        passcode,
      );
      setLastDrop(drop);
      setRecentDrops((prev) => [drop, ...prev].slice(0, 5));
      setIsSavingDrop(false);

      // Fire background whisper synthesis + pick up background Prism Radar state.
      void triggerWhisperRefresh(selectedMember.id, whisperLang || undefined);
      window.setTimeout(() => {
        void fetchMembers(passcode)
          .then((list) => setMembers(list))
          .catch(() => {});
      }, 2500);
      return true;
    } catch (err) {
      setIsSavingDrop(false);
      handleApiFailure(err);
      return false;
    }
  }

  async function handlePlayWhisper() {
    const audioEl = whisperAudioRef.current;
    if (!audioEl) return;
    try {
      if (audioEl.ended) audioEl.currentTime = 0;
      await audioEl.play();
    } catch {
      setActionError('Tap the audio play button below if Safari paused autoplay.');
    }
  }

  async function handleStartCallFlow() {
    if (!selectedMember || startingCall) return;
    setActionError(null);

    const hasCachedAudio = Boolean(selectedMember.hasWhisper && whisperPlayableUrl);
    const existingSession =
      activeCall?.session.memberId === selectedMember.id ? activeCall.session : null;

    if (hasCachedAudio && whisperAudioRef.current) {
      // Play synchronously inside tap gesture so iOS/Android never demand a second click.
      const el = whisperAudioRef.current;
      el.currentTime = 0;
      void el.play().catch(() => {});
      setWhisperScreenOpen(true);

      if (!existingSession) {
        setStartingCall(true);
        try {
          const session = await startCallSession(selectedMember.id, passcode);
          setActiveCall({ session, stage: 'listening' });
        } catch (err) {
          if (!el.paused) el.pause();
          setWhisperScreenOpen(false);
          handleApiFailure(err);
        } finally {
          setStartingCall(false);
        }
      } else {
        setActiveCall({ session: existingSession, stage: 'listening' });
      }
      return;
    }

    // Call #1 (no cached whisper): go straight to Dial + Quick Debrief without empty whisper delay.
    setWhisperScreenOpen(false);
    if (existingSession) {
      setActiveCall({ session: existingSession, stage: 'ready' });
      return;
    }

    setStartingCall(true);
    try {
      const session = await startCallSession(selectedMember.id, passcode);
      setActiveCall({ session, stage: 'ready' });
    } catch (err) {
      handleApiFailure(err);
    } finally {
      setStartingCall(false);
    }
  }

  function handleCallEnded(result: { memberId: string; lastCalledAt: number; drop?: SavedDrop }) {
    setActiveCall(null);
    setWhisperScreenOpen(false);
    setMembers((prev) =>
      prev.map((m) =>
        m.id === result.memberId
          ? { ...m, lastCalledAt: result.lastCalledAt, daysSinceLastCall: 0 }
          : m,
      ),
    );
    if (result.drop) {
      setLastDrop(result.drop);
    }
    void fetchMemberDrops(result.memberId, passcode)
      .then((drops) => setRecentDrops(drops))
      .catch(() => {});
    // Sync background-refreshed whisper & Prism Radar once waitUntil finishes.
    window.setTimeout(() => {
      void fetchMembers(passcode)
        .then((list) => {
          setMembers(list);
          setAudioVersion(Date.now());
        })
        .catch(() => {});
    }, 2500);
  }

  async function handleCreateSpark(e: FormEvent) {
    e.preventDefault();
    if (!selectedMember || creatingSpark) return;
    setActionError(null);
    setCreatingSpark(true);
    setCopiedSpark(false);
    try {
      const spark = await createSpark(
        {
          memberId: selectedMember.id,
          customQuestion: customQuestion.trim() || undefined,
        },
        passcode,
      );
      setCreatedSpark(spark);
    } catch (err) {
      handleApiFailure(err);
    } finally {
      setCreatingSpark(false);
    }
  }

  async function handleCopySparkLink(url: string) {
    try {
      await navigator.clipboard.writeText(url);
      setCopiedSpark(true);
    } catch {
      setActionError('Copy failed — select and copy the link manually.');
    }
  }

  const highlightedLangs = SARVAM_LANGUAGES.filter((l) => l.highlighted);
  const otherLangs = SARVAM_LANGUAGES.filter((l) => !l.highlighted);
  const sparkShareUrl = createdSpark ? `${window.location.origin}${createdSpark.sparkPath}` : '';
  const whatsappHref = createdSpark
    ? `https://wa.me/?text=${encodeURIComponent(
        `${createdSpark.questionNative}\n\nReply with a quick voice note: ${sparkShareUrl}`,
      )}`
    : '';

  const hero = HERO_PHRASES[heroIdx];
  const careState = selectedMember?.careState ?? null;
  const freshCare = selectedMember && hasFreshCareState(selectedMember) ? careState : null;
  const selectedUrgency = urgencyMeta(freshCare?.urgencyChoice);
  const selectedTone = emotionalToneLabel(freshCare?.emotionalTone);

  return (
    <div className="min-h-screen bg-[#FAF6EE] px-4 py-6 text-[#1F1A14]">
      {whisperScreenOpen && selectedMember && selectedMember.hasWhisper && whisperPlayableUrl && (
        <WhisperScreen
          member={selectedMember}
          session={
            activeCall && activeCall.session.memberId === selectedMember.id
              ? activeCall.session
              : null
          }
          audioRef={whisperAudioRef}
          speechLang={speechLang}
          passcode={passcode}
          onClose={() => setWhisperScreenOpen(false)}
          onCallEnded={handleCallEnded}
          onCaptureSaved={(drop) => {
            setRecentDrops((prev) => [drop, ...prev].slice(0, 5));
          }}
          onAuthError={handleApiFailure}
        />
      )}

      <main className="mx-auto max-w-md space-y-4">
        <header className="space-y-2">
          <div className="flex items-start justify-between gap-2">
            <div>
              <p className="text-3xl font-bold tracking-tight text-[#1F1A14] sm:text-4xl">
                {hero.script}
              </p>
              <p className="mt-1 text-xs font-medium text-[#6B5E4C]">
                {hero.language} · <span className="font-semibold text-[#B85D19]">Khaana Khaya?</span>
              </p>
            </div>
            <div className="flex shrink-0 items-center gap-1.5 pt-1">
              <button
                type="button"
                disabled={seedingDemo}
                onClick={handleLoadDemo}
                className="rounded-lg border border-[#E8DEC8] bg-white px-2.5 py-1.5 text-xs font-medium text-[#B85D19] disabled:opacity-50"
              >
                {seedingDemo ? 'Seeding...' : 'Load Demo'}
              </button>
              {(passcodeRequired || passcode) && (
                <button
                  type="button"
                  onClick={() => setShowPasscodeBox((v) => !v)}
                  className="rounded-lg border border-[#E8DEC8] bg-white px-2.5 py-1.5 text-xs font-medium text-[#6B5E4C]"
                >
                  {passcode ? 'Passcode ✓' : 'Set Passcode'}
                </button>
              )}
            </div>
          </div>
        </header>

        <nav
          aria-label="Views"
          className="grid grid-cols-3 gap-1 rounded-xl border border-[#E8DEC8] bg-white p-1"
        >
          {(
            [
              { id: 'wingman', label: 'Wingman' },
              { id: 'radar', label: 'Family Radar' },
              { id: 'adda', label: 'Sunday Adda' },
            ] as const
          ).map((item) => (
            <button
              key={item.id}
              type="button"
              onClick={() => setTab(item.id)}
              className={`rounded-lg py-2 text-xs font-semibold transition ${
                tab === item.id
                  ? 'bg-[#1F1A14] text-white'
                  : 'text-[#6B5E4C] hover:text-[#1F1A14]'
              }`}
            >
              {item.label}
            </button>
          ))}
        </nav>

        {showPasscodeBox && (
          <form
            onSubmit={handlePasscodeSave}
            className="flex items-center gap-2 rounded-xl border border-[#E8DEC8] bg-white p-3"
          >
            <input
              type="password"
              value={passcodeDraft}
              onChange={(e) => setPasscodeDraft(e.target.value)}
              placeholder="Enter circle passcode"
              className="min-w-0 flex-1 rounded-lg border border-[#E8DEC8] bg-[#FAF6EE] px-3 py-2 text-sm outline-none focus:border-[#B85D19]"
            />
            <button
              type="submit"
              className="rounded-lg bg-[#B85D19] px-3.5 py-2 text-sm font-semibold text-white"
            >
              Unlock
            </button>
          </form>
        )}

        {loadError && (
          <div className="rounded-xl border border-[#C83E2B]/30 bg-[#FFF5F3] p-4 text-sm text-[#9B291B]">
            {loadError}
          </div>
        )}

        {tab === 'radar' && (
          <RadarPanel
            members={sortedMembers}
            refreshingMemberId={refreshingRadarMemberId}
            resolvingKey={resolvingPromiseKey}
            onRefreshRadar={(memberId) => void handleRefreshRadar(memberId)}
            onResolvePromise={(memberId, index) => void handleResolvePromise(memberId, index)}
            onSelectMember={(memberId) => {
              selectMember(memberId);
              setTab('wingman');
            }}
          />
        )}

        {tab === 'adda' && <AddaPanel passcode={passcode} onAuthError={handleApiFailure} />}

        {tab === 'wingman' && (
          <>
            <section aria-label="Family contacts" className="space-y-2">
              <div className="flex items-center gap-2 overflow-x-auto pb-1">
                {sortedMembers.map((m) => {
                  const selected = m.id === selectedId;
                  const meta = urgencyMeta(
                    hasFreshCareState(m) ? m.careState?.urgencyChoice : null,
                  );
                  return (
                    <button
                      key={m.id}
                      type="button"
                      onClick={() => selectMember(m.id)}
                      className={`flex shrink-0 items-center gap-2 rounded-full border px-4 py-2 text-sm font-medium transition ${
                        selected
                          ? 'border-[#B85D19] bg-[#B85D19] text-white'
                          : 'border-[#E8DEC8] bg-white text-[#4A3F32]'
                      }`}
                    >
                      <span
                        aria-hidden="true"
                        className={`inline-block h-2 w-2 rounded-full ${
                          selected ? 'bg-white' : meta.dotClass
                        }`}
                      />
                      <span>{m.name}</span>
                    </button>
                  );
                })}
                <button
                  type="button"
                  onClick={() => setShowAddForm((v) => !v)}
                  className="shrink-0 rounded-full border border-dashed border-[#CBBBA0] px-3.5 py-2 text-sm font-medium text-[#6B5E4C]"
                >
                  {showAddForm ? 'Close' : '+ Add'}
                </button>
              </div>

              {showAddForm && (
                <form
                  onSubmit={handleAddContact}
                  className="space-y-2.5 rounded-2xl border border-[#E8DEC8] bg-white p-4"
                >
                  <div className="grid grid-cols-2 gap-2">
                    <input
                      required
                      value={newName}
                      onChange={(e) => setNewName(e.target.value)}
                      placeholder="Name (e.g. Papa)"
                      className="rounded-lg border border-[#E8DEC8] bg-[#FAF6EE] px-3 py-2 text-sm outline-none focus:border-[#B85D19]"
                    />
                    <input
                      required
                      value={newRelation}
                      onChange={(e) => setNewRelation(e.target.value)}
                      placeholder="Relation (e.g. Father)"
                      className="rounded-lg border border-[#E8DEC8] bg-[#FAF6EE] px-3 py-2 text-sm outline-none focus:border-[#B85D19]"
                    />
                  </div>
                  <div className="grid grid-cols-2 gap-2">
                    <input
                      required
                      type="tel"
                      value={newPhone}
                      onChange={(e) => setNewPhone(e.target.value)}
                      placeholder="+91 98..."
                      className="rounded-lg border border-[#E8DEC8] bg-[#FAF6EE] px-3 py-2 text-sm outline-none focus:border-[#B85D19]"
                    />
                    <select
                      value={newLang}
                      onChange={(e) => setNewLang(e.target.value)}
                      className="rounded-lg border border-[#E8DEC8] bg-[#FAF6EE] px-3 py-2 text-sm outline-none focus:border-[#B85D19]"
                    >
                      {SARVAM_LANGUAGES.map((l) => (
                        <option key={l.code} value={l.code}>
                          {l.label} ({l.nativeName})
                        </option>
                      ))}
                    </select>
                  </div>
                  <button
                    type="submit"
                    disabled={addingMember}
                    className="w-full rounded-xl bg-[#B85D19] px-4 py-2.5 text-sm font-semibold text-white disabled:opacity-50"
                  >
                    {addingMember ? 'Adding...' : 'Add Contact'}
                  </button>
                </form>
              )}
            </section>

            {loading && (
              <div className="rounded-2xl border border-[#E8DEC8] bg-white p-5 text-sm text-[#6B5E4C]">
                Loading family circle...
              </div>
            )}

            {selectedMember && (
              <section className="space-y-4 rounded-2xl border border-[#E8DEC8] bg-white p-4">
                <div className="flex items-start justify-between gap-2">
                  <div>
                    <h2 className="text-lg font-semibold text-[#1F1A14]">{selectedMember.name}</h2>
                    <p className="text-xs text-[#6B5E4C]">
                      {selectedMember.relation} · {languageLabel(selectedMember.preferredLanguage)}
                    </p>
                  </div>
                  <span className="rounded-full bg-[#FAF6EE] px-3 py-1 text-xs font-medium text-[#6B5E4C]">
                    {formatDaysLabel(selectedMember.daysSinceLastCall)}
                  </span>
                </div>

                <div className="flex gap-2">
                  <button
                    type="button"
                    disabled={startingCall}
                    onClick={handleStartCallFlow}
                    className="flex-1 rounded-xl bg-[#2E6F40] px-4 py-2.5 text-sm font-semibold text-white transition active:scale-[0.99] disabled:opacity-60"
                  >
                    {startingCall
                      ? 'Starting Call...'
                      : activeCall?.session.memberId === selectedMember.id
                        ? `Resume Call · ${selectedMember.name}`
                        : `Call ${selectedMember.name}`}
                  </button>
                  <button
                    type="button"
                    onClick={() => setShowSparkPanel((v) => !v)}
                    className="rounded-xl border border-[#E8DEC8] bg-[#FAF6EE] px-3.5 py-2.5 text-sm font-medium text-[#4A3F32]"
                  >
                    {showSparkPanel ? 'Hide Spark' : 'Send Chai Spark'}
                  </button>
                </div>

                {!whisperScreenOpen &&
                  activeCall &&
                  activeCall.session.memberId === selectedMember.id && (
                    <CallSessionBar
                      key={activeCall.session.id}
                      member={selectedMember}
                      session={activeCall.session}
                      stage="ready"
                      speechLang={speechLang}
                      passcode={passcode}
                      onSkipWhisper={() => {}}
                      onCallEnded={handleCallEnded}
                      onCaptureSaved={(drop) => {
                        setRecentDrops((prev) => [drop, ...prev].slice(0, 5));
                      }}
                      onAuthError={handleApiFailure}
                    />
                  )}

                {showSparkPanel && (
                  <div className="space-y-3 rounded-xl border border-[#E8DEC8] bg-[#FAF6EE] p-3.5">
                    <form onSubmit={handleCreateSpark} className="space-y-2">
                      <input
                        value={customQuestion}
                        onChange={(e) => setCustomQuestion(e.target.value)}
                        placeholder={`Optional question for ${selectedMember.name} (or auto-craft)`}
                        maxLength={280}
                        className="w-full rounded-lg border border-[#E8DEC8] bg-white px-3 py-2 text-xs outline-none focus:border-[#B85D19]"
                      />
                      <button
                        type="submit"
                        disabled={creatingSpark}
                        className="w-full rounded-xl bg-[#B85D19] px-4 py-2.5 text-xs font-semibold text-white disabled:opacity-50"
                      >
                        {creatingSpark ? 'Creating Spark Audio...' : 'Generate Chai Spark Link'}
                      </button>
                    </form>

                    {createdSpark && (
                      <div className="space-y-2 rounded-lg border border-[#E8DEC8] bg-white p-3">
                        <p className="text-sm font-medium text-[#1F1A14]">
                          {createdSpark.questionNative}
                        </p>
                        {createdSpark.questionEnglish &&
                          createdSpark.questionEnglish !== createdSpark.questionNative && (
                            <p className="text-xs text-[#6B5E4C]">{createdSpark.questionEnglish}</p>
                          )}
                        <div className="flex gap-2 pt-1">
                          <button
                            type="button"
                            onClick={() => handleCopySparkLink(sparkShareUrl)}
                            className="flex-1 rounded-lg border border-[#E8DEC8] bg-[#FAF6EE] px-3 py-2 text-xs font-semibold text-[#1F1A14]"
                          >
                            {copiedSpark ? 'Copied!' : 'Copy Link'}
                          </button>
                          <a
                            href={whatsappHref}
                            target="_blank"
                            rel="noopener noreferrer"
                            className="flex-1 rounded-lg bg-[#2E6F40] px-3 py-2 text-center text-xs font-semibold text-white"
                          >
                            Share on WhatsApp
                          </a>
                        </div>
                      </div>
                    )}
                  </div>
                )}

                <div className="space-y-2">
                  <div className="flex flex-wrap items-center gap-1.5">
                    {[
                      { code: 'auto', label: 'Auto' },
                      ...highlightedLangs.map((l) => ({ code: l.code, label: l.label })),
                    ].map((opt) => (
                      <button
                        key={opt.code}
                        type="button"
                        onClick={() => setSpeechLang(opt.code)}
                        className={`rounded-lg border px-2.5 py-1.5 text-xs font-medium ${
                          speechLang === opt.code
                            ? 'border-[#1F1A14] bg-[#1F1A14] text-white'
                            : 'border-[#E8DEC8] bg-[#FAF6EE] text-[#4A3F32]'
                        }`}
                      >
                        {opt.label}
                      </button>
                    ))}

                    <select
                      aria-label="More spoken languages"
                      value={otherLangs.some((l) => l.code === speechLang) ? speechLang : ''}
                      onChange={(e) => {
                        if (e.target.value) setSpeechLang(e.target.value);
                      }}
                      className="rounded-lg border border-[#E8DEC8] bg-[#FAF6EE] px-2 py-1.5 text-xs text-[#4A3F32]"
                    >
                      <option value="">More languages...</option>
                      {otherLangs.map((l) => (
                        <option key={l.code} value={l.code}>
                          {l.label} · {l.nativeName}
                        </option>
                      ))}
                    </select>
                  </div>

                  <VoiceRecorder
                    disabled={!selectedMember}
                    isSaving={isSavingDrop}
                    onSave={handleSaveClip}
                  />
                </div>

                {actionError && (
                  <p
                    role="alert"
                    className="rounded-lg border border-[#C83E2B]/30 bg-[#FFF5F3] px-3 py-2 text-xs text-[#9B291B]"
                  >
                    {actionError}
                  </p>
                )}

                {lastDrop && lastDrop.aboutMemberId === selectedMember.id && (
                  <div className="space-y-1.5 rounded-xl border border-[#2E6F40]/25 bg-[#F2F9F4] p-3.5">
                    <div className="flex items-center justify-between">
                      <span className="text-xs font-semibold text-[#2E6F40]">Saved!</span>
                      <span className="text-[11px] text-[#557A5F]">
                        {lastDrop.sourceLang}
                        {lastDrop.usedFallback ? ' · Saaras fallback' : ' · Dictate'}
                      </span>
                    </div>
                    <p className="text-sm leading-relaxed text-[#1F1A14]">{lastDrop.cleanText}</p>
                    {lastDrop.sourceLang !== 'en-IN' &&
                      lastDrop.englishCanonicalText &&
                      lastDrop.englishCanonicalText !== lastDrop.cleanText && (
                        <p className="text-xs text-[#546258]">
                          (Translated) {lastDrop.englishCanonicalText}
                        </p>
                      )}
                  </div>
                )}

                <div className="space-y-2.5 rounded-xl border border-[#E8DEC8] bg-[#FAF6EE] p-3.5">
                  <div className="flex items-center justify-between gap-2">
                    <div className="flex flex-wrap items-center gap-1.5">
                      <span className="text-xs font-semibold text-[#1F1A14]">Care Insights</span>
                      {freshCare ? (
                        <span
                          className={`rounded-full border px-2 py-0.5 text-[11px] font-semibold ${selectedUrgency.pillClass}`}
                        >
                          {selectedUrgency.label}
                          {freshCare.callNowProb != null
                            ? ` · ${Math.round(freshCare.callNowProb * 100)}%`
                            : ''}
                        </span>
                      ) : (
                        careState && (
                          <span className="rounded-full border border-[#E8DEC8] bg-white px-2 py-0.5 text-[11px] text-[#6B5E4C]">
                            Recently called
                          </span>
                        )
                      )}
                      {selectedTone && (
                        <span className="text-[11px] text-[#6B5E4C]">· {selectedTone}</span>
                      )}
                    </div>
                    <button
                      type="button"
                      disabled={refreshingRadarMemberId !== null}
                      onClick={() => void handleRefreshRadar(selectedMember.id)}
                      className="shrink-0 rounded-lg border border-[#E8DEC8] bg-white px-2.5 py-1 text-[11px] font-medium text-[#4A3F32] disabled:opacity-50"
                    >
                      {refreshingRadarMemberId === selectedMember.id ? 'Scoring...' : 'Refresh Radar'}
                    </button>
                  </div>

                  {!careState && (
                    <p className="text-xs text-[#6B5E4C]">
                      No Sarvam Prism score yet — record a note or tap Refresh Radar.
                    </p>
                  )}

                  {careState?.quotedHealthRaw && (
                    <div className="space-y-1 rounded-lg border border-[#E8DEC8] bg-white p-2.5">
                      <p className="text-xs font-medium text-[#1F1A14]">
                        “{careState.quotedHealthRaw}”
                      </p>
                      {careState.quotedHealthEnglish && (
                        <p className="text-[11px] text-[#6B5E4C]">
                          (Translated) {careState.quotedHealthEnglish}
                        </p>
                      )}
                      <p className="text-[10px] text-[#8A7963]">
                        From family note — not medical advice.
                      </p>
                    </div>
                  )}

                  {careState && careState.pendingPromises.length > 0 && (
                    <ul className="space-y-1.5">
                      {careState.pendingPromises.map((promise, idx) => (
                        <li
                          key={`${idx}-${promise}`}
                          className="flex items-center justify-between gap-2 rounded-lg border border-[#E8DEC8] bg-white px-2.5 py-2 text-xs text-[#1F1A14]"
                        >
                          <span>{promise}</span>
                          <button
                            type="button"
                            disabled={resolvingPromiseKey !== null}
                            onClick={() => void handleResolvePromise(selectedMember.id, idx)}
                            className="shrink-0 rounded-md bg-[#2E6F40] px-2.5 py-1 text-[11px] font-semibold text-white disabled:opacity-50"
                          >
                            {resolvingPromiseKey === `${selectedMember.id}:${idx}` ? '...' : 'Done'}
                          </button>
                        </li>
                      ))}
                    </ul>
                  )}
                </div>
              </section>
            )}

            {selectedMember &&
              (selectedMember.hasWhisper || selectedMember.whisperText || isRefreshingWhisper) && (
                <section className="space-y-3 rounded-2xl border border-[#E8DEC8] bg-white p-4">
                  <div className="flex items-center justify-between gap-2">
                    <h3 className="text-sm font-semibold text-[#1F1A14]">
                      10s Pre-Call Whisper for {selectedMember.name}
                    </h3>
                    <select
                      aria-label="Whisper playback language"
                      value={whisperLang}
                      onChange={(e) => setWhisperLang(e.target.value)}
                      className="rounded-lg border border-[#E8DEC8] bg-[#FAF6EE] px-2 py-1 text-xs text-[#4A3F32]"
                    >
                      <option value="">Contact default ({selectedMember.preferredLanguage})</option>
                      {SARVAM_LANGUAGES.map((l) => (
                        <option key={l.code} value={l.code}>
                          {l.label}
                        </option>
                      ))}
                    </select>
                  </div>

                  {isRefreshingWhisper && (
                    <p className="text-xs font-medium text-[#B85D19]">Refreshing whisper audio...</p>
                  )}

                  {selectedMember.whisperText && (
                    <p className="text-sm leading-relaxed text-[#3B3227]">
                      {selectedMember.whisperText}
                    </p>
                  )}

                  {selectedMember.hasWhisper ? (
                    <div className="space-y-2">
                      <div className="flex gap-2">
                        <button
                          type="button"
                          onClick={handlePlayWhisper}
                          className="flex-1 rounded-xl bg-[#1F1A14] px-4 py-2.5 text-sm font-semibold text-white transition active:scale-[0.99]"
                        >
                          Play 10s Whisper
                        </button>
                        <button
                          type="button"
                          disabled={isRefreshingWhisper}
                          onClick={() =>
                            triggerWhisperRefresh(selectedMember.id, whisperLang || undefined)
                          }
                          className="rounded-xl border border-[#E8DEC8] bg-[#FAF6EE] px-3 py-2.5 text-xs font-medium text-[#4A3F32] disabled:opacity-50"
                        >
                          Refresh
                        </button>
                      </div>

                      <audio
                        ref={whisperAudioRef}
                        crossOrigin="anonymous"
                        controls
                        playsInline
                        preload="metadata"
                        src={whisperPlayableUrl ?? undefined}
                        className="w-full"
                      />
                    </div>
                  ) : (
                    !isRefreshingWhisper && (
                      <button
                        type="button"
                        onClick={() =>
                          triggerWhisperRefresh(selectedMember.id, whisperLang || undefined)
                        }
                        className="w-full rounded-xl border border-[#E8DEC8] bg-[#FAF6EE] px-4 py-2.5 text-xs font-semibold text-[#1F1A14]"
                      >
                        Synthesize 10s Whisper Audio
                      </button>
                    )
                  )}
                </section>
              )}

            {selectedMember && recentDrops.length > 0 && (
              <section className="space-y-3 rounded-2xl border border-[#E8DEC8] bg-white p-4">
                <h3 className="text-sm font-semibold text-[#1F1A14]">
                  Recent Notes for {selectedMember.name}
                </h3>
                <ul className="space-y-2.5">
                  {recentDrops.slice(0, 3).map((drop) => {
                    const rawDisplay = drop.rawTranscript || drop.cleanText;
                    return (
                      <li
                        key={drop.id}
                        className="space-y-1 rounded-xl border border-[#E8DEC8] bg-[#FAF6EE] p-3"
                      >
                        <div className="flex items-center justify-between gap-2 text-[11px] text-[#6B5E4C]">
                          <span>{drop.sourceLang}</span>
                          {drop.kind !== 'note' && (
                            <span className="rounded bg-white px-1.5 py-0.5 font-medium text-[#B85D19]">
                              {formatDropKindBadge(drop.kind)}
                            </span>
                          )}
                        </div>
                        <p className="text-sm leading-relaxed text-[#1F1A14]">{rawDisplay}</p>
                        {drop.sourceLang !== 'en-IN' &&
                          drop.englishCanonicalText &&
                          drop.englishCanonicalText !== rawDisplay && (
                            <p className="text-xs text-[#6B5E4C]">
                              (Translated) {drop.englishCanonicalText}
                            </p>
                          )}
                      </li>
                    );
                  })}
                </ul>
              </section>
            )}
          </>
        )}
      </main>
    </div>
  );
}

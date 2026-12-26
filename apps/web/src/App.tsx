import { type FormEvent, useEffect, useRef, useState } from 'react';
import { SARVAM_LANGUAGES } from '@khaana/shared';
import { CallSessionBar, readCallBuffer } from './components/CallSessionBar';
import { FamilyRadar } from './components/FamilyRadar';
import { SparkReplyView } from './components/SparkReplyView';
import { VoiceRecorder, type RecordedClip } from './components/VoiceRecorder';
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
  refreshRadar,
  refreshWhisper,
  type SavedDrop,
  seedDemoFamily,
  startCallSession,
  uploadDrop,
  whisperAudioUrl,
} from './lib/api';
import { sortByUrgency } from './lib/radar';

const SUBTITLES = [
  'खाना खाया? · Did you eat?',
  'जेवलास का? · Kya khaya aaj?',
  'சாப்பிட்டியா? · Khaya kya?',
  'Call family with warmth, not guilt.',
];

const PASSCODE_STORAGE_KEY = 'khaya_passcode';

function formatDaysLabel(days: number | null): string {
  if (days === null) return 'No call logged yet';
  if (days === 0) return 'Called today';
  if (days === 1) return 'Called 1 day ago';
  return `Called ${days} days ago`;
}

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
  const [subtitleIdx, setSubtitleIdx] = useState(0);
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
  const [actionError, setActionError] = useState<string | null>(null);

  const [lastDrop, setLastDrop] = useState<SavedDrop | null>(null);
  const [recentDrops, setRecentDrops] = useState<SavedDrop[]>([]);
  const [audioVersion, setAudioVersion] = useState<number>(() => Date.now());
  const whisperAudioRef = useRef<HTMLAudioElement | null>(null);
  const memberPanelRef = useRef<HTMLElement | null>(null);

  const [activeCall, setActiveCall] = useState<{
    session: CallSession;
    stage: 'listening' | 'ready';
  } | null>(null);
  const [startingCall, setStartingCall] = useState(false);

  const [showSparkPanel, setShowSparkPanel] = useState(false);
  const [customQuestion, setCustomQuestion] = useState('');
  const [creatingSpark, setCreatingSpark] = useState(false);
  const [createdSpark, setCreatedSpark] = useState<CreatedSpark | null>(null);
  const [copiedSpark, setCopiedSpark] = useState(false);

  useEffect(() => {
    const id = window.setInterval(() => {
      setSubtitleIdx((prev) => (prev + 1) % SUBTITLES.length);
    }, 3200);
    return () => window.clearInterval(id);
  }, []);

  useEffect(() => {
    let active = true;
    async function init() {
      try {
        const [health, list] = await Promise.all([fetchHealth(), fetchMembers()]);
        if (!active) return;
        setPasscodeRequired(health.passcodeRequired);
        if (health.passcodeRequired && !localStorage.getItem(PASSCODE_STORAGE_KEY)) {
          setShowPasscodeBox(true);
        }
        setMembers(list);
        if (list.length > 0) setSelectedId(sortByUrgency(list)[0].id);
      } catch (err) {
        if (!active) return;
        setLoadError(err instanceof Error ? err.message : 'Could not connect to API.');
      } finally {
        if (active) setLoading(false);
      }
    }
    init();
    return () => {
      active = false;
    };
  }, []);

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
    fetchMemberDrops(selectedId)
      .then((drops) => {
        if (active) setRecentDrops(drops);
      })
      .catch(() => {
        if (active) setRecentDrops([]);
      });
    return () => {
      active = false;
    };
  }, [selectedId]);

  const selectedMember = members.find((m) => m.id === selectedId) ?? null;

  function handlePasscodeSave(e: FormEvent) {
    e.preventDefault();
    const clean = passcodeDraft.trim();
    localStorage.setItem(PASSCODE_STORAGE_KEY, clean);
    setPasscode(clean);
    setShowPasscodeBox(false);
    setActionError(null);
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
  }

  function handleRadarSelect(id: string) {
    selectMember(id);
    memberPanelRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' });
  }

  async function handleLoadDemo() {
    if (seedingDemo) return;
    setActionError(null);
    setSeedingDemo(true);
    try {
      await seedDemoFamily(passcode);
      const list = await fetchMembers();
      setMembers(list);
      const target = list.find((m) => m.id === selectedId) ?? sortByUrgency(list)[0] ?? null;
      if (target) {
        selectMember(target.id);
        const drops = await fetchMemberDrops(target.id).catch(() => []);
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

  // Best effort: the radar still sorts by days since last call if this fails.
  async function triggerRadarRefresh(memberId: string) {
    try {
      const care = await refreshRadar(memberId, passcode);
      setMembers((prev) => prev.map((m) => (m.id === memberId ? { ...m, care } : m)));
    } catch (err) {
      console.warn('Radar refresh failed', err);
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

      // Fire background whisper synthesis without blocking the "Saved!" response.
      void triggerWhisperRefresh(selectedMember.id, whisperLang || undefined);
      void triggerRadarRefresh(selectedMember.id);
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
    setStartingCall(true);

    // Start audio synchronously inside tap gesture so iOS Safari allows playback.
    const audioEl = whisperAudioRef.current;
    let playPromise: Promise<void> | null = null;
    if (selectedMember.hasWhisper && audioEl) {
      audioEl.currentTime = 0;
      playPromise = audioEl.play().catch(() => {
        setActionError('Tap Play on the whisper audio below, or press Skip to dial.');
      });
    }

    try {
      const session =
        activeCall?.session.memberId === selectedMember.id
          ? activeCall.session
          : await startCallSession(selectedMember.id, passcode);

      if (!selectedMember.hasWhisper) {
        setActiveCall({ session, stage: 'ready' });
        return;
      }

      setActiveCall({ session, stage: 'listening' });
      if (playPromise) await playPromise;
    } catch (err) {
      if (audioEl && !audioEl.paused) audioEl.pause();
      handleApiFailure(err);
    } finally {
      setStartingCall(false);
    }
  }

  function handleSkipWhisper() {
    const audioEl = whisperAudioRef.current;
    if (audioEl && !audioEl.paused) audioEl.pause();
    setActiveCall((prev) => (prev ? { ...prev, stage: 'ready' } : null));
  }

  function handleCallEnded(result: { memberId: string; lastCalledAt: number; drop?: SavedDrop }) {
    setActiveCall(null);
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
    void fetchMemberDrops(result.memberId)
      .then((drops) => setRecentDrops(drops))
      .catch(() => {});
    // Sync background-refreshed whisper state once waitUntil finishes.
    window.setTimeout(() => {
      void fetchMembers()
        .then((list) => {
          setMembers(list);
          setAudioVersion(Date.now());
        })
        .catch(() => {})
        .finally(() => void triggerRadarRefresh(result.memberId));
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

  return (
    <div className="min-h-screen bg-[#FAF6EE] px-4 py-6 text-[#1F1A14]">
      <main className="mx-auto max-w-md space-y-4">
        <header className="flex items-start justify-between gap-2">
          <div>
            <h1 className="text-2xl font-bold tracking-tight text-[#1F1A14]">Khaana Khaya?</h1>
            <p className="mt-0.5 text-sm text-[#6B5E4C] transition-opacity">{SUBTITLES[subtitleIdx]}</p>
          </div>
          <div className="flex shrink-0 items-center gap-1.5">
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
        </header>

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
              Save
            </button>
          </form>
        )}

        {loadError && (
          <div className="rounded-xl border border-[#C83E2B]/30 bg-[#FFF5F3] p-4 text-sm text-[#9B291B]">
            {loadError}
          </div>
        )}

        <section aria-label="Family contacts" className="space-y-2">
          <div className="flex items-center justify-between gap-2">
            <h2 className="text-sm font-semibold text-[#1F1A14]">Who to call</h2>
            <button
              type="button"
              onClick={() => setShowAddForm((v) => !v)}
              className="rounded-full border border-dashed border-[#CBBBA0] px-3.5 py-1.5 text-xs font-medium text-[#6B5E4C]"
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

          <FamilyRadar
            members={members}
            selectedId={selectedId}
            formatDays={formatDaysLabel}
            onSelect={handleRadarSelect}
          />
        </section>

        {loading && (
          <div className="rounded-2xl border border-[#E8DEC8] bg-white p-5 text-sm text-[#6B5E4C]">
            Loading family circle...
          </div>
        )}

        {selectedMember && (
          <section
            ref={memberPanelRef}
            className="scroll-mt-4 space-y-4 rounded-2xl border border-[#E8DEC8] bg-white p-4"
          >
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
                {startingCall ? 'Starting Call...' : `Call ${selectedMember.name}`}
              </button>
              <button
                type="button"
                onClick={() => setShowSparkPanel((v) => !v)}
                className="rounded-xl border border-[#E8DEC8] bg-[#FAF6EE] px-3.5 py-2.5 text-sm font-medium text-[#4A3F32]"
              >
                {showSparkPanel ? 'Hide Spark' : 'Send Chai Spark'}
              </button>
            </div>

            {activeCall && activeCall.session.memberId === selectedMember.id && (
              <CallSessionBar
                key={activeCall.session.id}
                member={selectedMember}
                session={activeCall.session}
                stage={activeCall.stage}
                speechLang={speechLang}
                passcode={passcode}
                onSkipWhisper={handleSkipWhisper}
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
          </section>
        )}

        {selectedMember && (selectedMember.hasWhisper || selectedMember.whisperText || isRefreshingWhisper) && (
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
              <p className="text-sm leading-relaxed text-[#3B3227]">{selectedMember.whisperText}</p>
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
                    onClick={() => triggerWhisperRefresh(selectedMember.id, whisperLang || undefined)}
                    className="rounded-xl border border-[#E8DEC8] bg-[#FAF6EE] px-3 py-2.5 text-xs font-medium text-[#4A3F32] disabled:opacity-50"
                  >
                    Refresh
                  </button>
                </div>

                <audio
                  ref={whisperAudioRef}
                  controls
                  playsInline
                  preload="metadata"
                  src={whisperAudioUrl(selectedMember.id, audioVersion)}
                  onEnded={() => {
                    setActiveCall((prev) =>
                      prev && prev.stage === 'listening' ? { ...prev, stage: 'ready' } : prev,
                    );
                  }}
                  className="w-full"
                />
              </div>
            ) : (
              !isRefreshingWhisper && (
                <button
                  type="button"
                  onClick={() => triggerWhisperRefresh(selectedMember.id, whisperLang || undefined)}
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
      </main>
    </div>
  );
}

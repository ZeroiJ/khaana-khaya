import { type FormEvent, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { hasFreshCareState, SARVAM_LANGUAGES, sortMembersByUrgency } from '@khaana/shared';
import { CallSessionBar, clearCallBuffer, readCallBuffer } from './components/CallSessionBar';
import { ChaiSparkTab } from './components/ChaiSparkTab';
import { JoinGroupView } from './components/JoinGroupView';
import {
  emotionalToneLabel,
  formatDaysLabel,
  RadarPanel,
  urgencyMeta,
} from './components/RadarPanel';
import { SparkReplyView } from './components/SparkReplyView';
import { type RecordedClip, VoiceRecorder } from './components/VoiceRecorder';
import { WhisperScreen } from './components/WhisperScreen';
import {
  ApiError,
  type AuthCredentials,
  type CallSession,
  createCircleAccount,
  createMember,
  deleteDrop,
  deleteMember,
  type EndCallResult,
  fetchGroups,
  fetchHealth,
  fetchMemberDrops,
  fetchMembers,
  loginCircleAccount,
  type Member,
  type PendingDropDraft,
  refreshMemberRadar,
  refreshWhisper,
  replaceMemberCue,
  resolveMemberPromise,
  type SavedDrop,
  seedDemoFamily,
  type SparkGroup,
  startCallSession,
  updateMember,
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
const CIRCLE_KEY_STORAGE_KEY = 'khaya_circle_key';
const MAX_CONTACTS = 5;
const MAX_CUES = 5;

function languageLabel(code: string): string {
  const match = SARVAM_LANGUAGES.find((l) => l.code === code);
  return match ? `${match.nativeName} (${match.code})` : code;
}

function formatDropKindBadge(kind: string): string {
  if (kind === 'chai_spark') return 'Chai Spark';
  if (kind === 'call_capture') return 'Live Call';
  if (kind === 'debrief') return 'Debrief';
  return 'Voice Cue';
}

export function App() {
  const sparkMatch = window.location.pathname.match(/^\/spark\/([^/]+)\/?$/);
  if (sparkMatch) {
    return <SparkReplyView token={decodeURIComponent(sparkMatch[1])} />;
  }
  const joinMatch = window.location.pathname.match(/^\/join\/([^/]+)\/?$/);
  if (joinMatch) {
    return <JoinGroupView token={decodeURIComponent(joinMatch[1])} />;
  }
  return <HomeApp />;
}

function HomeApp() {
  const [tab, setTab] = useState<'calls' | 'contacts' | 'spark'>('calls');
  const [heroIdx, setHeroIdx] = useState(0);

  const [circleInfo, setCircleInfo] = useState<{ circleId: string; ownerName: string }>({
    circleId: 'default',
    ownerName: 'Demo Circle',
  });
  const [members, setMembers] = useState<Member[]>([]);
  const [groups, setGroups] = useState<SparkGroup[]>([]);
  const [selectedId, setSelectedId] = useState<string>('');
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);

  const [passcodeRequired, setPasscodeRequired] = useState(false);
  const [passcode, setPasscode] = useState(() => localStorage.getItem(PASSCODE_STORAGE_KEY) ?? '');
  const [circleKey, setCircleKey] = useState(
    () => localStorage.getItem(CIRCLE_KEY_STORAGE_KEY) ?? '',
  );

  // Account switcher / creator modal state
  const [showAccountModal, setShowAccountModal] = useState(false);
  const [newOwnerName, setNewOwnerName] = useState('');
  const [loginKeyDraft, setLoginKeyDraft] = useState('');
  const [passcodeDraft, setPasscodeDraft] = useState(passcode);
  const [accountBusy, setAccountBusy] = useState(false);
  const [accountError, setAccountError] = useState<string | null>(null);
  const [freshCreatorKey, setFreshCreatorKey] = useState<string | null>(null);
  const [copiedCreatorKey, setCopiedCreatorKey] = useState(false);

  const [showAddForm, setShowAddForm] = useState(false);
  const [newName, setNewName] = useState('');
  const [newRelation, setNewRelation] = useState('');
  const [newPhone, setNewPhone] = useState('');
  const [newLang, setNewLang] = useState('hi-IN');
  const [addingMember, setAddingMember] = useState(false);
  const [editingMemberId, setEditingMemberId] = useState<string | null>(null);
  const [editName, setEditName] = useState('');
  const [editRelation, setEditRelation] = useState('');
  const [editPhone, setEditPhone] = useState('');
  const [editLang, setEditLang] = useState('hi-IN');
  const [savingEdit, setSavingEdit] = useState(false);
  const [deletingMemberId, setDeletingMemberId] = useState<string | null>(null);
  const [seedingDemo, setSeedingDemo] = useState(false);

  const [speechLang, setSpeechLang] = useState('auto');
  const [whisperLang, setWhisperLang] = useState('');
  const [isSavingDrop, setIsSavingDrop] = useState(false);
  const [deletingDropId, setDeletingDropId] = useState<string | null>(null);
  const [isRefreshingWhisper, setIsRefreshingWhisper] = useState(false);
  const [refreshingRadarMemberId, setRefreshingRadarMemberId] = useState<string | null>(null);
  const [resolvingPromiseKey, setResolvingPromiseKey] = useState<string | null>(null);
  const [actionError, setActionError] = useState<string | null>(null);

  const [lastDrop, setLastDrop] = useState<SavedDrop | null>(null);
  const [recentDrops, setRecentDrops] = useState<SavedDrop[]>([]);
  const [postCallNotice, setPostCallNotice] = useState<string | null>(null);
  const [blockedCallNote, setBlockedCallNote] = useState<{
    memberId: string;
    draft: PendingDropDraft;
  } | null>(null);
  const [replacingCueId, setReplacingCueId] = useState<string | null>(null);

  const [audioVersion, setAudioVersion] = useState<number>(() => Date.now());
  const [whisperPlayableUrl, setWhisperPlayableUrl] = useState<string | null>(null);
  const whisperAudioRef = useRef<HTMLAudioElement | null>(null);

  const [activeCall, setActiveCall] = useState<{
    session: CallSession;
    stage: 'listening' | 'ready';
    autoStartCompanion?: boolean;
  } | null>(null);
  const [whisperScreenOpen, setWhisperScreenOpen] = useState(false);
  const [startingCall, setStartingCall] = useState(false);

  const auth = useMemo<AuthCredentials>(
    () => ({ passcode, circleKey }),
    [passcode, circleKey],
  );

  useEffect(() => {
    const id = window.setInterval(() => {
      setHeroIdx((prev) => (prev + 1) % HERO_PHRASES.length);
    }, 2600);
    return () => window.clearInterval(id);
  }, []);

  const loadWorkspace = useCallback(async (activeAuth: AuthCredentials) => {
    setLoading(true);
    setLoadError(null);
    try {
      const health = await fetchHealth();
      setPasscodeRequired(health.passcodeRequired);
      if (health.passcodeRequired && !activeAuth.circleKey && !activeAuth.passcode) {
        setShowAccountModal(true);
        setMembers([]);
        setGroups([]);
        setLoading(false);
        return;
      }

      const [memberData, groupList] = await Promise.all([
        fetchMembers(activeAuth),
        fetchGroups(activeAuth).catch(() => [] as SparkGroup[]),
      ]);
      setCircleInfo({ circleId: memberData.circleId, ownerName: memberData.ownerName });
      setMembers(memberData.members);
      setGroups(groupList);
      setSelectedId((prev) =>
        prev && memberData.members.some((m) => m.id === prev)
          ? prev
          : // Return to the person being called if the phone reloaded this page mid-call.
            (memberData.members.find((m) => readCallBuffer(m.id)?.called) ?? memberData.members[0])
              ?.id ?? '',
      );
    } catch (err) {
      if (err instanceof ApiError && err.status === 401) {
        setShowAccountModal(true);
        setMembers([]);
        setGroups([]);
        setLoadError('Sign in with your Creator Key or Demo Passcode to unlock this circle.');
      } else {
        setLoadError(err instanceof Error ? err.message : 'Could not connect to API.');
      }
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadWorkspace(auth);
  }, [auth, loadWorkspace]);

  useEffect(() => {
    if (!selectedId) {
      setRecentDrops([]);
      setActiveCall(null);
      return;
    }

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
    fetchMemberDrops(selectedId, auth)
      .then((drops) => {
        if (active) setRecentDrops(drops);
      })
      .catch((err) => {
        if (!active) return;
        if (err instanceof ApiError && err.status === 401) {
          setShowAccountModal(true);
        }
        setRecentDrops([]);
      });
    return () => {
      active = false;
    };
  }, [selectedId, auth]);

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
      auth,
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
          setShowAccountModal(true);
        }
        setWhisperPlayableUrl(null);
      });

    return () => {
      active = false;
      controller.abort();
      revoke();
    };
  }, [selectedMember?.id, selectedMember?.hasWhisper, audioVersion, auth]);

  function handleApiFailure(err: unknown) {
    if (err instanceof ApiError && err.status === 401) {
      setShowAccountModal(true);
    }
    setActionError(err instanceof Error ? err.message : 'Something went wrong.');
  }

  function selectMember(id: string) {
    setSelectedId(id);
    setEditingMemberId(null);
    setLastDrop(null);
    setActionError(null);
    setPostCallNotice(null);
    setWhisperScreenOpen(false);
  }

  function handlePasscodeSave(e: FormEvent) {
    e.preventDefault();
    const clean = passcodeDraft.trim();
    localStorage.setItem(PASSCODE_STORAGE_KEY, clean);
    setPasscode(clean);
    setAccountError(null);
    setActionError(null);
    setLoadError(null);
    if (!circleKey) {
      setShowAccountModal(false);
    }
  }

  async function handleCreateAccount(e: FormEvent) {
    e.preventDefault();
    if (accountBusy) return;
    setAccountError(null);
    setAccountBusy(true);
    setCopiedCreatorKey(false);
    try {
      const created = await createCircleAccount(newOwnerName, passcode);
      if (created.creatorKey) {
        localStorage.setItem(CIRCLE_KEY_STORAGE_KEY, created.creatorKey);
        setCircleKey(created.creatorKey);
        setFreshCreatorKey(created.creatorKey);
      }
      setNewOwnerName('');
    } catch (err) {
      setAccountError(err instanceof Error ? err.message : 'Could not create account.');
    } finally {
      setAccountBusy(false);
    }
  }

  async function handleLoginAccount(e: FormEvent) {
    e.preventDefault();
    if (accountBusy) return;
    setAccountError(null);
    setAccountBusy(true);
    try {
      const key = loginKeyDraft.trim();
      await loginCircleAccount(key);
      localStorage.setItem(CIRCLE_KEY_STORAGE_KEY, key);
      setCircleKey(key);
      setFreshCreatorKey(null);
      setLoginKeyDraft('');
      setShowAccountModal(false);
    } catch (err) {
      setAccountError(err instanceof Error ? err.message : 'Invalid Creator Key.');
    } finally {
      setAccountBusy(false);
    }
  }

  function handleUseDemoCircle() {
    if (
      circleKey &&
      !window.confirm(
        'Switch back to Demo Circle? Make sure you have saved your Creator Key first so you can sign back in later.',
      )
    ) {
      return;
    }
    localStorage.removeItem(CIRCLE_KEY_STORAGE_KEY);
    setCircleKey('');
    setFreshCreatorKey(null);
    setAccountError(null);
    setShowAccountModal(false);
  }

  async function handleLoadDemo() {
    if (seedingDemo) return;
    setActionError(null);
    setSeedingDemo(true);
    try {
      await seedDemoFamily(auth);
      const [memberData, groupList] = await Promise.all([
        fetchMembers(auth),
        fetchGroups(auth).catch(() => groups),
      ]);
      setCircleInfo({ circleId: memberData.circleId, ownerName: memberData.ownerName });
      setMembers(memberData.members);
      setGroups(groupList);
      const target =
        memberData.members.find((m) => m.id === selectedId) ?? memberData.members[0] ?? null;
      if (target) {
        selectMember(target.id);
        const drops = await fetchMemberDrops(target.id, auth).catch(() => []);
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
    if (addingMember || members.length >= MAX_CONTACTS) return;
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
        auth,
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

  function startEditMember(member: Member) {
    if (editingMemberId === member.id) {
      setEditingMemberId(null);
      return;
    }
    setActionError(null);
    setEditName(member.name);
    setEditRelation(member.relation);
    setEditPhone(member.phoneNumber);
    setEditLang(member.preferredLanguage);
    setEditingMemberId(member.id);
  }

  async function handleSaveEditMember(e: FormEvent, member: Member) {
    e.preventDefault();
    if (savingEdit) return;
    setActionError(null);
    setSavingEdit(true);
    const langChanged = editLang !== member.preferredLanguage;
    try {
      const updated = await updateMember(
        member.id,
        {
          name: editName,
          relation: editRelation,
          phoneNumber: editPhone,
          preferredLanguage: editLang,
        },
        auth,
      );
      setMembers((prev) => prev.map((m) => (m.id === updated.id ? updated : m)));
      setEditingMemberId(null);
      if (langChanged && updated.hasWhisper) {
        window.setTimeout(() => {
          void fetchMembers(auth)
            .then((data) => {
              setMembers(data.members);
              setAudioVersion(Date.now());
            })
            .catch(() => {});
        }, 2500);
      }
    } catch (err) {
      handleApiFailure(err);
    } finally {
      setSavingEdit(false);
    }
  }

  async function handleDeleteMember(member: Member) {
    if (deletingMemberId) return;
    if (
      !window.confirm(
        `Delete ${member.name} and all saved notes/whisper for them? This frees 1 contact slot.`,
      )
    ) {
      return;
    }

    setActionError(null);
    setDeletingMemberId(member.id);
    try {
      await deleteMember(member.id, auth);
      clearCallBuffer(member.id);
      if (editingMemberId === member.id) {
        setEditingMemberId(null);
      }
      if (activeCall?.session.memberId === member.id) {
        setActiveCall(null);
        setWhisperScreenOpen(false);
      }
      if (blockedCallNote?.memberId === member.id) {
        setBlockedCallNote(null);
      }
      if (lastDrop?.aboutMemberId === member.id) {
        setLastDrop(null);
      }
      const remaining = sortMembersByUrgency(members.filter((m) => m.id !== member.id));
      setMembers(remaining);
      setSelectedId(remaining[0]?.id ?? '');
      if (remaining.length === 0) {
        setRecentDrops([]);
      } else {
        void fetchMembers(auth)
          .then((data) => setMembers(data.members))
          .catch(() => {});
      }
    } catch (err) {
      handleApiFailure(err);
    } finally {
      setDeletingMemberId(null);
    }
  }

  async function triggerWhisperRefresh(memberId: string, briefingLang?: string) {
    setIsRefreshingWhisper(true);
    try {
      const refreshed = await refreshWhisper(memberId, briefingLang || undefined, auth);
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
      const careState = await refreshMemberRadar(memberId, auth);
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
      const careState = await resolveMemberPromise(memberId, { index }, auth);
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
        auth,
      );
      setLastDrop(drop);
      setRecentDrops((prev) => [drop, ...prev].slice(0, MAX_CUES));
      setIsSavingDrop(false);

      void triggerWhisperRefresh(selectedMember.id, whisperLang || undefined);
      window.setTimeout(() => {
        void fetchMembers(auth)
          .then((data) => setMembers(data.members))
          .catch(() => {});
      }, 2500);
      return true;
    } catch (err) {
      setIsSavingDrop(false);
      handleApiFailure(err);
      return false;
    }
  }

  async function handleDeleteCue(dropId: string) {
    if (deletingDropId || !selectedMember) return;
    setActionError(null);
    setDeletingDropId(dropId);
    try {
      await deleteDrop(dropId, auth);
      setRecentDrops((prev) => prev.filter((d) => d.id !== dropId));
      window.setTimeout(() => {
        void fetchMembers(auth)
          .then((data) => {
            setMembers(data.members);
            setAudioVersion(Date.now());
          })
          .catch(() => {});
      }, 2000);
    } catch (err) {
      handleApiFailure(err);
    } finally {
      setDeletingDropId(null);
    }
  }

  async function handleReplaceCueForDraft(deleteDropId: string) {
    if (!blockedCallNote || replacingCueId) return;
    setActionError(null);
    setReplacingCueId(deleteDropId);
    try {
      const saved = await replaceMemberCue(
        blockedCallNote.memberId,
        { deleteDropId, draft: blockedCallNote.draft },
        auth,
      );
      setBlockedCallNote(null);
      setLastDrop(saved);
      setPostCallNotice('Replaced 1 cue and saved your call note.');
      const drops = await fetchMemberDrops(blockedCallNote.memberId, auth).catch(() => []);
      setRecentDrops(drops);
    } catch (err) {
      handleApiFailure(err);
    } finally {
      setReplacingCueId(null);
    }
  }

  async function handlePlayWhisper() {
    const audioEl = whisperAudioRef.current;
    if (!audioEl) return;
    try {
      if (audioEl.ended && audioEl.readyState >= 1) audioEl.currentTime = 0;
      await audioEl.play();
    } catch {
      setActionError('Tap the audio play button below if Safari paused autoplay.');
    }
  }

  async function handleStartCallFlow() {
    if (!selectedMember || startingCall) return;
    setActionError(null);
    setPostCallNotice(null);

    const hasCachedAudio = Boolean(selectedMember.hasWhisper && whisperPlayableUrl);
    const existingSession =
      activeCall?.session.memberId === selectedMember.id ? activeCall.session : null;

    if (hasCachedAudio && whisperAudioRef.current) {
      const el = whisperAudioRef.current;
      if (el.readyState >= 1) el.currentTime = 0;
      void el.play().catch(() => {});
      setWhisperScreenOpen(true);

      if (!existingSession) {
        setStartingCall(true);
        try {
          const session = await startCallSession(selectedMember.id, auth);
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

    setWhisperScreenOpen(false);
    if (existingSession) {
      setActiveCall({ session: existingSession, stage: 'ready' });
      return;
    }

    setStartingCall(true);
    try {
      const session = await startCallSession(selectedMember.id, auth);
      setActiveCall({ session, stage: 'ready' });
    } catch (err) {
      handleApiFailure(err);
    } finally {
      setStartingCall(false);
    }
  }

  async function handleStartCompanionCall() {
    if (!selectedMember || startingCall) return;
    setActionError(null);
    setPostCallNotice(null);
    setWhisperScreenOpen(false);

    const existingSession =
      activeCall?.session.memberId === selectedMember.id ? activeCall.session : null;
    if (existingSession) {
      setActiveCall({
        session: existingSession,
        stage: 'ready',
        autoStartCompanion: true,
      });
      return;
    }

    setStartingCall(true);
    try {
      const session = await startCallSession(selectedMember.id, auth);
      setActiveCall({ session, stage: 'ready', autoStartCompanion: true });
    } catch (err) {
      handleApiFailure(err);
    } finally {
      setStartingCall(false);
    }
  }

  function handleCallCancelled() {
    setActiveCall(null);
    setWhisperScreenOpen(false);
  }

  function handleCallEnded(result: EndCallResult) {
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
    if (result.clearedCount && result.clearedCount > 0) {
      setPostCallNotice(
        `Cleared ${result.clearedCount} covered cue(s) you talked about on this call.`,
      );
    } else if (!result.cueLimitBlocked) {
      setPostCallNotice('Call ended and logged.');
    }

    if (result.cueLimitBlocked && result.pendingDropDraft) {
      setBlockedCallNote({ memberId: result.memberId, draft: result.pendingDropDraft });
    } else {
      setBlockedCallNote(null);
    }

    void fetchMemberDrops(result.memberId, auth)
      .then((drops) => setRecentDrops(drops))
      .catch(() => {});

    window.setTimeout(() => {
      void fetchMembers(auth)
        .then((data) => {
          setMembers(data.members);
          setAudioVersion(Date.now());
        })
        .catch(() => {});
    }, 2500);
  }

  // The selected person's own language always gets a button.
  const memberLang = selectedMember?.preferredLanguage;
  const highlightedLangs = SARVAM_LANGUAGES.filter(
    (l) => l.highlighted || l.code === memberLang,
  ).sort((a, b) => Number(b.code === memberLang) - Number(a.code === memberLang));
  const otherLangs = SARVAM_LANGUAGES.filter((l) => !highlightedLangs.includes(l));
  const hero = HERO_PHRASES[heroIdx];
  const careState = selectedMember?.careState ?? null;
  const freshCare = selectedMember && hasFreshCareState(selectedMember) ? careState : null;
  const selectedUrgency = urgencyMeta(freshCare?.urgencyChoice);
  const selectedTone = emotionalToneLabel(freshCare?.emotionalTone);
  const contactsFull = members.length >= MAX_CONTACTS;
  const cuesFull = recentDrops.length >= MAX_CUES;

  return (
    <div className="min-h-screen bg-[#FAF6EE] px-4 pb-32 pt-6 text-[#1F1A14]">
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
          auth={auth}
          cueDrops={recentDrops}
          onClose={() => setWhisperScreenOpen(false)}
          onCallEnded={handleCallEnded}
          onCancel={handleCallCancelled}
          onCaptureSaved={(drop) => {
            setRecentDrops((prev) => [drop, ...prev].slice(0, MAX_CUES));
          }}
          onAuthError={handleApiFailure}
        />
      )}

      {/* Keep whisper audio mounted across tabs so Call tap plays synchronously */}
      <audio
        ref={whisperAudioRef}
        crossOrigin="anonymous"
        preload="metadata"
        src={whisperPlayableUrl ?? undefined}
        className="hidden"
      />

      <main className="mx-auto max-w-md space-y-4">
        <header className="space-y-3">
          <div>
            <p className="text-3xl font-bold tracking-tight text-[#1F1A14] sm:text-4xl">
              {hero.script}
            </p>
            <p className="mt-1 text-xs font-medium text-[#6B5E4C]">
              {hero.language} · <span className="font-semibold text-[#B85D19]">Khaana Khaya?</span>
            </p>
          </div>

          <div className="flex items-center justify-between gap-2 rounded-xl border border-[#E8DEC8] bg-white px-3 py-2">
            <div className="flex min-w-0 items-center gap-2">
              <span className="truncate text-xs font-semibold text-[#1F1A14]">
                {circleInfo.ownerName}
              </span>
              <span className="shrink-0 rounded-full bg-[#FAF6EE] px-2 py-0.5 text-xs font-medium text-[#B85D19]">
                {members.length}/{MAX_CONTACTS} contacts
              </span>
            </div>
            <button
              type="button"
              onClick={() => setShowAccountModal((v) => !v)}
              className="shrink-0 rounded-lg border border-[#E8DEC8] bg-[#FAF6EE] px-2.5 py-1 text-xs font-semibold text-[#4A3F32]"
            >
              {showAccountModal ? 'Close' : 'Switch / Create Account'}
            </button>
          </div>
        </header>

        {showAccountModal && (
          <section
            aria-label="Account and Passcode"
            className="space-y-3.5 rounded-2xl border border-[#E8DEC8] bg-white p-4"
          >
            <div className="flex items-center justify-between">
              <h2 className="text-sm font-semibold text-[#1F1A14]">Circle Workspace</h2>
              {circleKey && (
                <button
                  type="button"
                  onClick={handleUseDemoCircle}
                  className="text-xs font-semibold text-[#B85D19] underline"
                >
                  Use Demo Circle
                </button>
              )}
            </div>

            {freshCreatorKey && (
              <div className="space-y-2 rounded-xl border border-[#2E6F40]/30 bg-[#F2F9F4] p-3">
                <p className="text-xs font-semibold text-[#2E6F40]">
                  Creator Account Ready — Save your key to log back in on any device:
                </p>
                <p className="break-all rounded bg-white px-2.5 py-1.5 font-mono text-xs text-[#1F1A14]">
                  {freshCreatorKey}
                </p>
                <button
                  type="button"
                  onClick={() => {
                    void navigator.clipboard.writeText(freshCreatorKey).then(() => {
                      setCopiedCreatorKey(true);
                    });
                  }}
                  className="w-full rounded-lg bg-[#2E6F40] px-3 py-1.5 text-xs font-semibold text-white"
                >
                  {copiedCreatorKey ? 'Creator Key Copied!' : 'Copy Creator Key'}
                </button>
              </div>
            )}

            {(passcodeRequired || passcode) && !circleKey && (
              <form onSubmit={handlePasscodeSave} className="space-y-1.5">
                <label className="block text-xs font-medium text-[#6B5E4C]">
                  Demo Circle Passcode
                </label>
                <div className="flex gap-2">
                  <input
                    type="password"
                    value={passcodeDraft}
                    onChange={(e) => setPasscodeDraft(e.target.value)}
                    placeholder="Enter circle passcode"
                    className="min-w-0 flex-1 rounded-lg border border-[#E8DEC8] bg-[#FAF6EE] px-3 py-2 text-xs outline-none focus:border-[#B85D19]"
                  />
                  <button
                    type="submit"
                    className="rounded-lg bg-[#B85D19] px-3.5 py-2 text-xs font-semibold text-white"
                  >
                    Unlock
                  </button>
                </div>
              </form>
            )}

            <form onSubmit={handleCreateAccount} className="space-y-1.5">
              <label className="block text-xs font-medium text-[#6B5E4C]">
                Create Your Own Private Circle (up to 5 contacts, 2 groups)
              </label>
              <div className="flex gap-2">
                <input
                  required
                  value={newOwnerName}
                  onChange={(e) => setNewOwnerName(e.target.value)}
                  placeholder="Your name (e.g. Sujal)"
                  maxLength={48}
                  className="min-w-0 flex-1 rounded-lg border border-[#E8DEC8] bg-[#FAF6EE] px-3 py-2 text-xs outline-none focus:border-[#B85D19]"
                />
                <button
                  type="submit"
                  disabled={accountBusy}
                  className="rounded-lg bg-[#1F1A14] px-3.5 py-2 text-xs font-semibold text-white disabled:opacity-50"
                >
                  Create
                </button>
              </div>
            </form>

            <form onSubmit={handleLoginAccount} className="space-y-1.5">
              <label className="block text-xs font-medium text-[#6B5E4C]">
                Or Sign In with Existing Creator Key
              </label>
              <div className="flex gap-2">
                <input
                  required
                  value={loginKeyDraft}
                  onChange={(e) => setLoginKeyDraft(e.target.value)}
                  placeholder="khaya-..."
                  className="min-w-0 flex-1 rounded-lg border border-[#E8DEC8] bg-[#FAF6EE] px-3 py-2 font-mono text-xs outline-none focus:border-[#B85D19]"
                />
                <button
                  type="submit"
                  disabled={accountBusy}
                  className="rounded-lg border border-[#E8DEC8] bg-[#FAF6EE] px-3.5 py-2 text-xs font-semibold text-[#1F1A14] disabled:opacity-50"
                >
                  Sign In
                </button>
              </div>
            </form>

            {accountError && (
              <p role="alert" className="text-xs text-[#9B291B]">
                {accountError}
              </p>
            )}
          </section>
        )}

        {loadError && (
          <div className="rounded-xl border border-[#C83E2B]/30 bg-[#FFF5F3] p-4 text-sm text-[#9B291B]">
            {loadError}
          </div>
        )}

        {actionError && (
          <p
            role="alert"
            className="rounded-xl border border-[#C83E2B]/30 bg-[#FFF5F3] px-3.5 py-2.5 text-xs text-[#9B291B]"
          >
            {actionError}
          </p>
        )}

        {tab === 'calls' && (
          <div className="space-y-4">
            {loading ? (
              <div className="rounded-2xl border border-[#E8DEC8] bg-white p-5 text-sm text-[#6B5E4C]">
                Loading circle...
              </div>
            ) : sortedMembers.length === 0 ? (
              <div className="space-y-3 rounded-2xl border border-[#E8DEC8] bg-white p-5 text-center">
                <p className="text-sm text-[#6B5E4C]">No family contacts in this circle yet.</p>
                <div className="flex gap-2">
                  <button
                    type="button"
                    disabled={seedingDemo}
                    onClick={handleLoadDemo}
                    className="flex-1 rounded-xl bg-[#B85D19] px-4 py-2.5 text-xs font-semibold text-white disabled:opacity-50"
                  >
                    {seedingDemo ? 'Loading Demo...' : 'Load Demo Family'}
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setTab('contacts');
                      setShowAddForm(true);
                    }}
                    className="flex-1 rounded-xl border border-[#E8DEC8] bg-[#FAF6EE] px-4 py-2.5 text-xs font-semibold text-[#1F1A14]"
                  >
                    + Add Contact
                  </button>
                </div>
              </div>
            ) : (
              <>
                <RadarPanel
                  orbitOnly
                  selectedId={selectedId}
                  members={sortedMembers}
                  refreshingMemberId={refreshingRadarMemberId}
                  resolvingKey={resolvingPromiseKey}
                  onRefreshRadar={(memberId) => void handleRefreshRadar(memberId)}
                  onResolvePromise={(memberId, index) => void handleResolvePromise(memberId, index)}
                  onSelectMember={(memberId) => selectMember(memberId)}
                />

                {selectedMember && (
                  <section className="space-y-3.5 rounded-2xl border border-[#E8DEC8] bg-white p-4">
                    <div className="flex items-start justify-between gap-2">
                      <div>
                        <h2 className="text-lg font-bold text-[#1F1A14]">
                          Call {selectedMember.name}
                        </h2>
                        <p className="text-xs text-[#6B5E4C]">
                          {selectedMember.relation} · {languageLabel(selectedMember.preferredLanguage)}
                        </p>
                      </div>
                      <span className="rounded-full bg-[#FAF6EE] px-2.5 py-1 text-xs font-medium text-[#6B5E4C]">
                        {recentDrops.length} / {MAX_CUES} cues
                      </span>
                    </div>

                    {activeCall?.session.memberId !== selectedMember.id && (
                      <div className="space-y-2">
                        <button
                          type="button"
                          disabled={startingCall}
                          onClick={handleStartCallFlow}
                          className="w-full rounded-xl bg-[#2E6F40] px-4 py-3.5 text-base font-semibold text-white shadow-sm transition active:scale-[0.99] disabled:opacity-60"
                        >
                          {startingCall ? 'Starting Call...' : `📞 Call ${selectedMember.name}`}
                        </button>
                        <button
                          type="button"
                          disabled={startingCall}
                          onClick={() => void handleStartCompanionCall()}
                          className="w-full rounded-xl border border-[#2E6F40]/35 bg-[#F2F9F4] px-4 py-2.5 text-xs font-semibold text-[#2E6F40] transition hover:bg-[#E7F4EB] disabled:opacity-60"
                        >
                          💻 Companion Call (Auto-Listen + In-Call Whisper)
                        </button>
                      </div>
                    )}

                    {postCallNotice && (
                      <div className="rounded-xl border border-[#2E6F40]/30 bg-[#F2F9F4] px-3 py-2 text-xs font-semibold text-[#2E6F40]">
                        {postCallNotice}
                      </div>
                    )}

                    {blockedCallNote && blockedCallNote.memberId === selectedMember.id && (
                      <div className="space-y-2.5 rounded-xl border border-[#D9822B]/40 bg-[#FFF8EE] p-3.5">
                        <div className="flex items-start justify-between gap-2">
                          <div>
                            <p className="text-xs font-semibold text-[#8E430D]">
                              5 / 5 Cues Full — Replace 1 Cue to Save Call Note
                            </p>
                            <p className="mt-1 text-xs text-[#1F1A14]">
                              “{blockedCallNote.draft.cleanText}”
                            </p>
                          </div>
                          <button
                            type="button"
                            onClick={() => setBlockedCallNote(null)}
                            className="text-xs font-medium text-[#6B5E4C] underline"
                          >
                            Dismiss
                          </button>
                        </div>
                        <ul className="space-y-1.5">
                          {recentDrops.map((cue) => (
                            <li
                              key={cue.id}
                              className="flex items-center justify-between gap-2 rounded-lg border border-[#E8DEC8] bg-white px-2.5 py-2 text-xs"
                            >
                              <span className="line-clamp-2 text-[#1F1A14]">
                                {cue.rawTranscript || cue.cleanText}
                              </span>
                              <button
                                type="button"
                                disabled={replacingCueId !== null}
                                onClick={() => void handleReplaceCueForDraft(cue.id)}
                                className="shrink-0 rounded-md bg-[#B85D19] px-2.5 py-1 text-xs font-semibold text-white disabled:opacity-50"
                              >
                                {replacingCueId === cue.id
                                  ? 'Replacing...'
                                  : 'Replace & Save'}
                              </button>
                            </li>
                          ))}
                        </ul>
                      </div>
                    )}

                    {!whisperScreenOpen &&
                      activeCall &&
                      activeCall.session.memberId === selectedMember.id && (
                        <CallSessionBar
                          key={activeCall.session.id}
                          member={selectedMember}
                          session={activeCall.session}
                          stage="ready"
                          speechLang={speechLang}
                          auth={auth}
                          cueDrops={recentDrops}
                          autoStartCompanion={activeCall.autoStartCompanion}
                          onSkipWhisper={() => {}}
                          onCallEnded={handleCallEnded}
                          onCancel={handleCallCancelled}
                          onCaptureSaved={(drop) => {
                            setRecentDrops((prev) => [drop, ...prev].slice(0, MAX_CUES));
                          }}
                          onAuthError={handleApiFailure}
                        />
                      )}

                    {selectedMember.hasWhisper && (
                      <div className="space-y-2 rounded-xl border border-[#E8DEC8] bg-[#FAF6EE] p-3">
                        <div className="flex items-center justify-between gap-2">
                          <span className="text-xs font-semibold text-[#1F1A14]">
                            10s Pre-Call Whisper
                          </span>
                          <button
                            type="button"
                            onClick={handlePlayWhisper}
                            className="rounded-lg bg-[#1F1A14] px-3 py-1 text-xs font-semibold text-white"
                          >
                            Play Whisper
                          </button>
                        </div>
                        {selectedMember.whisperText && (
                          <p className="text-sm leading-relaxed text-[#4A3F32]">
                            {selectedMember.whisperText}
                          </p>
                        )}
                      </div>
                    )}

                    {recentDrops.length > 0 && (
                      <div className="space-y-1.5 rounded-xl border border-[#E8DEC8] bg-[#FAF6EE] p-3">
                        <p className="text-xs font-semibold text-[#6B5E4C]">
                          Saved Cues for Next Call ({recentDrops.length}/{MAX_CUES})
                        </p>
                        <ul className="space-y-1">
                          {recentDrops.map((cue) => (
                            <li
                              key={cue.id}
                              className="rounded-lg bg-white px-2.5 py-1.5 text-sm text-[#1F1A14]"
                            >
                              {cue.rawTranscript || cue.cleanText}
                            </li>
                          ))}
                        </ul>
                      </div>
                    )}
                  </section>
                )}

                <section
                  aria-label="Sorted call priority list"
                  className="space-y-1.5 rounded-2xl border border-[#E8DEC8] bg-white p-3"
                >
                  <p className="px-1 text-xs font-semibold uppercase tracking-wide text-[#6B5E4C]">
                    Everyone
                  </p>
                  <div className="space-y-1.5">
                    {sortedMembers.map((m) => {
                      const selected = m.id === selectedId;
                      const fresh = hasFreshCareState(m);
                      const meta = urgencyMeta(fresh ? m.careState?.urgencyChoice : null);
                      return (
                        <button
                          key={m.id}
                          type="button"
                          onClick={() => selectMember(m.id)}
                          className={`flex w-full items-center justify-between gap-2 rounded-xl border px-3 py-2.5 text-left transition ${
                            selected
                              ? 'border-[#B85D19] bg-[#FFF8EE]'
                              : 'border-[#E8DEC8] bg-[#FAF6EE]'
                          }`}
                        >
                          <div className="flex min-w-0 items-center gap-2.5">
                            <span
                              aria-hidden="true"
                              className={`h-2.5 w-2.5 shrink-0 rounded-full ${meta.dotClass}`}
                            />
                            <div className="min-w-0">
                              <p className="truncate text-sm font-semibold text-[#1F1A14]">
                                {m.name}{' '}
                                <span className="font-normal text-[#6B5E4C]">· {m.relation}</span>
                              </p>
                              <p className="text-xs text-[#6B5E4C]">
                                {formatDaysLabel(m.daysSinceLastCall)}
                              </p>
                            </div>
                          </div>
                          <span
                            className={`shrink-0 rounded-full border px-2 py-0.5 text-xs font-semibold ${meta.pillClass}`}
                          >
                            {meta.label}
                          </span>
                        </button>
                      );
                    })}
                  </div>
                </section>
              </>
            )}
          </div>
        )}

        {tab === 'contacts' && (
          <div className="space-y-4">
            <section className="space-y-3 rounded-2xl border border-[#E8DEC8] bg-white p-4">
              <div className="flex items-center justify-between gap-2">
                <div>
                  <h2 className="text-base font-semibold text-[#1F1A14]">
                    Contacts ({members.length} / {MAX_CONTACTS})
                  </h2>
                  <p className="text-xs text-[#6B5E4C]">
                    Up to 5 notes per person
                  </p>
                </div>
                <div className="flex items-center gap-1.5">
                  <button
                    type="button"
                    disabled={seedingDemo}
                    onClick={handleLoadDemo}
                    className="whitespace-nowrap rounded-lg border border-[#E8DEC8] bg-[#FAF6EE] px-3 py-2 text-xs font-medium text-[#B85D19] disabled:opacity-50"
                  >
                    {seedingDemo ? 'Seeding...' : 'Load Demo'}
                  </button>
                  {(!contactsFull || showAddForm) && (
                    <button
                      type="button"
                      onClick={() => setShowAddForm((v) => !v)}
                      className="whitespace-nowrap rounded-lg bg-[#1F1A14] px-3 py-2 text-xs font-semibold text-white"
                    >
                      {showAddForm ? 'Close' : '+ Add'}
                    </button>
                  )}
                </div>
              </div>

              {showAddForm && (
                <form
                  onSubmit={handleAddContact}
                  className="space-y-2.5 rounded-xl border border-[#E8DEC8] bg-[#FAF6EE] p-3"
                >
                  <div className="grid grid-cols-2 gap-2">
                    <input
                      required
                      value={newName}
                      onChange={(e) => setNewName(e.target.value)}
                      placeholder="Name (e.g. Papa)"
                      className="rounded-lg border border-[#E8DEC8] bg-white px-3 py-2 text-sm outline-none focus:border-[#B85D19]"
                    />
                    <input
                      required
                      value={newRelation}
                      onChange={(e) => setNewRelation(e.target.value)}
                      placeholder="Relation (e.g. Father)"
                      className="rounded-lg border border-[#E8DEC8] bg-white px-3 py-2 text-sm outline-none focus:border-[#B85D19]"
                    />
                  </div>
                  <div className="grid grid-cols-2 gap-2">
                    <input
                      required
                      type="tel"
                      value={newPhone}
                      onChange={(e) => setNewPhone(e.target.value)}
                      placeholder="+91 98..."
                      className="rounded-lg border border-[#E8DEC8] bg-white px-3 py-2 text-sm outline-none focus:border-[#B85D19]"
                    />
                    <select
                      value={newLang}
                      onChange={(e) => setNewLang(e.target.value)}
                      className="rounded-lg border border-[#E8DEC8] bg-white px-3 py-2 text-sm outline-none focus:border-[#B85D19]"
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
                    disabled={addingMember || contactsFull}
                    className="w-full rounded-xl bg-[#B85D19] px-4 py-2.5 text-sm font-semibold text-white disabled:opacity-50"
                  >
                    {addingMember
                      ? 'Adding...'
                      : contactsFull
                        ? '5 / 5 limit reached'
                        : 'Save Contact'}
                  </button>
                </form>
              )}

              <div className="flex flex-wrap items-center gap-2">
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
                          : 'border-[#E8DEC8] bg-[#FAF6EE] text-[#4A3F32]'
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
              </div>
            </section>

            {selectedMember && (
              <>
                <section className="space-y-4 rounded-2xl border border-[#E8DEC8] bg-white p-4">
                  <div className="flex items-start justify-between gap-2">
                    <div>
                      <h3 className="text-lg font-semibold text-[#1F1A14]">
                        {selectedMember.name}
                      </h3>
                      <p className="text-xs text-[#6B5E4C]">
                        {selectedMember.relation} ·{' '}
                        {languageLabel(selectedMember.preferredLanguage)}
                      </p>
                    </div>
                    <div className="flex flex-col items-end gap-1.5">
                      <span className="rounded-full bg-[#FAF6EE] px-3 py-1 text-xs font-medium text-[#6B5E4C]">
                        {formatDaysLabel(selectedMember.daysSinceLastCall)}
                      </span>
                      <div className="flex items-center gap-1.5">
                        <button
                          type="button"
                          onClick={() => startEditMember(selectedMember)}
                          className="rounded-lg border border-[#E8DEC8] bg-[#FAF6EE] px-2.5 py-1 text-xs font-medium text-[#4A3F32]"
                        >
                          {editingMemberId === selectedMember.id ? 'Cancel Edit' : 'Edit'}
                        </button>
                        <button
                          type="button"
                          disabled={deletingMemberId === selectedMember.id}
                          onClick={() => void handleDeleteMember(selectedMember)}
                          className="rounded-lg border border-[#C83E2B]/30 bg-[#FFF5F3] px-2.5 py-1 text-xs font-medium text-[#9B291B] disabled:opacity-50"
                        >
                          {deletingMemberId === selectedMember.id ? 'Deleting...' : 'Delete'}
                        </button>
                      </div>
                    </div>
                  </div>

                  {editingMemberId === selectedMember.id && (
                    <form
                      onSubmit={(e) => void handleSaveEditMember(e, selectedMember)}
                      className="space-y-2.5 rounded-xl border border-[#E8DEC8] bg-[#FAF6EE] p-3"
                    >
                      <div className="grid grid-cols-2 gap-2">
                        <input
                          required
                          aria-label="Edit contact name"
                          value={editName}
                          onChange={(e) => setEditName(e.target.value)}
                          placeholder="Name"
                          className="rounded-lg border border-[#E8DEC8] bg-white px-3 py-2 text-sm outline-none focus:border-[#B85D19]"
                        />
                        <input
                          required
                          aria-label="Edit contact relation"
                          value={editRelation}
                          onChange={(e) => setEditRelation(e.target.value)}
                          placeholder="Relation"
                          className="rounded-lg border border-[#E8DEC8] bg-white px-3 py-2 text-sm outline-none focus:border-[#B85D19]"
                        />
                      </div>
                      <div className="grid grid-cols-2 gap-2">
                        <input
                          required
                          aria-label="Edit contact phone"
                          type="tel"
                          value={editPhone}
                          onChange={(e) => setEditPhone(e.target.value)}
                          placeholder="+91 98..."
                          className="rounded-lg border border-[#E8DEC8] bg-white px-3 py-2 text-sm outline-none focus:border-[#B85D19]"
                        />
                        <select
                          aria-label="Edit contact language"
                          value={editLang}
                          onChange={(e) => setEditLang(e.target.value)}
                          className="rounded-lg border border-[#E8DEC8] bg-white px-3 py-2 text-sm outline-none focus:border-[#B85D19]"
                        >
                          {SARVAM_LANGUAGES.map((l) => (
                            <option key={l.code} value={l.code}>
                              {l.label} ({l.nativeName})
                            </option>
                          ))}
                        </select>
                      </div>
                      <div className="flex gap-2">
                        <button
                          type="button"
                          onClick={() => setEditingMemberId(null)}
                          className="flex-1 rounded-xl border border-[#E8DEC8] bg-white px-3 py-2 text-xs font-medium text-[#4A3F32]"
                        >
                          Cancel
                        </button>
                        <button
                          type="submit"
                          disabled={savingEdit}
                          className="flex-1 rounded-xl bg-[#B85D19] px-3 py-2 text-xs font-semibold text-white disabled:opacity-50"
                        >
                          {savingEdit ? 'Saving...' : 'Save Changes'}
                        </button>
                      </div>
                    </form>
                  )}

                  {cuesFull && (
                    <div className="rounded-xl border border-[#D9822B]/40 bg-[#FFF8EE] p-3 text-xs text-[#8E430D]">
                      All 5 cue slots are full (5 / 5). Delete 1 old cue below before recording a
                      new voice note.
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
                      disabled={!selectedMember || cuesFull}
                      isSaving={isSavingDrop}
                      onSave={handleSaveClip}
                    />
                  </div>

                  {lastDrop && lastDrop.aboutMemberId === selectedMember.id && (
                    <div className="space-y-1.5 rounded-xl border border-[#2E6F40]/25 bg-[#F2F9F4] p-3.5">
                      <div className="flex items-center justify-between">
                        <span className="text-xs font-semibold text-[#2E6F40]">Saved!</span>
                        <span className="text-xs text-[#557A5F]">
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
                            className={`rounded-full border px-2 py-0.5 text-xs font-semibold ${selectedUrgency.pillClass}`}
                          >
                            {selectedUrgency.label}
                            {freshCare.callNowProb != null
                              ? ` · ${Math.round(freshCare.callNowProb * 100)}%`
                              : ''}
                          </span>
                        ) : (
                          careState && (
                            <span className="rounded-full border border-[#E8DEC8] bg-white px-2 py-0.5 text-xs text-[#6B5E4C]">
                              Recently called
                            </span>
                          )
                        )}
                        {selectedTone && (
                          <span className="text-xs text-[#6B5E4C]">Mood: {selectedTone}</span>
                        )}
                      </div>
                      <button
                        type="button"
                        disabled={refreshingRadarMemberId !== null}
                        onClick={() => void handleRefreshRadar(selectedMember.id)}
                        className="shrink-0 rounded-lg border border-[#E8DEC8] bg-white px-2.5 py-1 text-xs font-medium text-[#4A3F32] disabled:opacity-50"
                      >
                        {refreshingRadarMemberId === selectedMember.id
                          ? 'Scoring...'
                          : 'Refresh Radar'}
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
                          <p className="text-xs text-[#6B5E4C]">
                            (Translated) {careState.quotedHealthEnglish}
                          </p>
                        )}
                        <p className="text-xs text-[#8A7963]">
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
                              className="shrink-0 rounded-md bg-[#2E6F40] px-2.5 py-1 text-xs font-semibold text-white disabled:opacity-50"
                            >
                              {resolvingPromiseKey === `${selectedMember.id}:${idx}` ? '...' : 'Done'}
                            </button>
                          </li>
                        ))}
                      </ul>
                    )}
                  </div>
                </section>

                <section className="space-y-3 rounded-2xl border border-[#E8DEC8] bg-white p-4">
                  <div className="flex items-center justify-between gap-2">
                    <h3 className="text-sm font-semibold text-[#1F1A14]">
                      Active Conversation Cues ({recentDrops.length} / {MAX_CUES})
                    </h3>
                    <select
                      aria-label="Whisper playback language"
                      value={whisperLang}
                      onChange={(e) => setWhisperLang(e.target.value)}
                      className="rounded-lg border border-[#E8DEC8] bg-[#FAF6EE] px-2 py-1 text-xs text-[#4A3F32]"
                    >
                      <option value="">Whisper ({selectedMember.preferredLanguage})</option>
                      {SARVAM_LANGUAGES.map((l) => (
                        <option key={l.code} value={l.code}>
                          {l.label}
                        </option>
                      ))}
                    </select>
                  </div>

                  {recentDrops.length === 0 ? (
                    <p className="text-xs text-[#6B5E4C]">
                      No saved cues yet — record up to 5 short notes above.
                    </p>
                  ) : (
                    <ul className="space-y-2.5">
                      {recentDrops.map((drop) => {
                        const rawDisplay = drop.rawTranscript || drop.cleanText;
                        return (
                          <li
                            key={drop.id}
                            className="space-y-1.5 rounded-xl border border-[#E8DEC8] bg-[#FAF6EE] p-3"
                          >
                            <div className="flex items-center justify-between gap-2 text-xs text-[#6B5E4C]">
                              <div className="flex items-center gap-1.5">
                                <span>{drop.sourceLang}</span>
                                <span className="rounded bg-white px-1.5 py-0.5 font-medium text-[#B85D19]">
                                  {formatDropKindBadge(drop.kind)}
                                </span>
                              </div>
                              <button
                                type="button"
                                disabled={deletingDropId === drop.id}
                                onClick={() => void handleDeleteCue(drop.id)}
                                className="rounded border border-[#E8DEC8] bg-white px-2 py-0.5 text-xs font-medium text-[#9B291B] disabled:opacity-50"
                              >
                                {deletingDropId === drop.id ? 'Deleting...' : '🗑️ Delete'}
                              </button>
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
                  )}

                  {(selectedMember.hasWhisper || isRefreshingWhisper) && (
                    <div className="flex items-center justify-between gap-2 border-t border-[#E8DEC8] pt-3">
                      <span className="text-xs text-[#6B5E4C]">
                        {isRefreshingWhisper
                          ? 'Refreshing 10s whisper audio...'
                          : '10s whisper audio cached'}
                      </span>
                      <button
                        type="button"
                        disabled={isRefreshingWhisper}
                        onClick={() =>
                          triggerWhisperRefresh(selectedMember.id, whisperLang || undefined)
                        }
                        className="rounded-lg border border-[#E8DEC8] bg-[#FAF6EE] px-3 py-1.5 text-xs font-medium text-[#4A3F32] disabled:opacity-50"
                      >
                        Refresh Whisper
                      </button>
                    </div>
                  )}
                </section>
              </>
            )}
          </div>
        )}

        {tab === 'spark' && (
          <ChaiSparkTab
            auth={auth}
            members={sortedMembers}
            groups={groups}
            selectedMemberId={selectedId}
            onAuthError={handleApiFailure}
          />
        )}
      </main>

      <nav
        aria-label="Phone navigation"
        className="fixed inset-x-0 bottom-0 z-30 border-t border-[#E8DEC8] bg-white pb-[env(safe-area-inset-bottom)]"
      >
        <div className="mx-auto grid max-w-md grid-cols-3">
          {(
            [
              { id: 'calls', label: 'Calls', icon: '📞' },
              { id: 'contacts', label: 'Contacts', icon: '👪' },
              { id: 'spark', label: 'Chai Spark', icon: '☕' },
            ] as const
          ).map((item) => (
            <button
              key={item.id}
              type="button"
              aria-current={tab === item.id ? 'page' : undefined}
              onClick={() => {
                setTab(item.id);
                window.scrollTo(0, 0);
              }}
              className={`flex flex-col items-center gap-0.5 border-t-2 py-2.5 text-sm font-semibold transition ${
                tab === item.id
                  ? 'border-[#B85D19] text-[#B85D19]'
                  : 'border-transparent text-[#6B5E4C]'
              }`}
            >
              <span aria-hidden="true" className="text-xl leading-none">
                {item.icon}
              </span>
              {item.label}
            </button>
          ))}
        </div>
      </nav>
    </div>
  );
}

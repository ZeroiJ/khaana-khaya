import { hasFreshCareState, sortMembersByUrgency, type UrgencyChoice } from '@khaana/shared';
import type { Member } from '../lib/api';

export function formatDaysLabel(days: number | null): string {
  if (days === null) return 'No call logged yet';
  if (days === 0) return 'Called today';
  if (days === 1) return 'Called 1 day ago';
  return `Called ${days} days ago`;
}

export function urgencyMeta(urgency: UrgencyChoice | null | undefined): {
  label: string;
  dotClass: string;
  pillClass: string;
  ringClass: string;
} {
  if (urgency === 'today') {
    return {
      label: 'Call Today',
      dotClass: 'bg-[#C83E2B]',
      pillClass: 'border-[#C83E2B]/30 bg-[#FFF5F3] text-[#9B291B]',
      ringClass: 'border-[#C83E2B] bg-[#FFF5F3] text-[#9B291B]',
    };
  }
  if (urgency === 'this_week') {
    return {
      label: 'This Week',
      dotClass: 'bg-[#D9822B]',
      pillClass: 'border-[#D9822B]/30 bg-[#FFF8EE] text-[#8E430D]',
      ringClass: 'border-[#D9822B] bg-[#FFF8EE] text-[#8E430D]',
    };
  }
  if (urgency === 'can_wait') {
    return {
      label: 'Can Wait',
      dotClass: 'bg-[#2E6F40]',
      pillClass: 'border-[#2E6F40]/30 bg-[#F2F9F4] text-[#2E6F40]',
      ringClass: 'border-[#2E6F40] bg-[#F2F9F4] text-[#2E6F40]',
    };
  }
  return {
    label: 'Unscored',
    dotClass: 'bg-[#CBBBA0]',
    pillClass: 'border-[#E8DEC8] bg-[#FAF6EE] text-[#6B5E4C]',
    ringClass: 'border-[#CBBBA0] bg-[#FAF6EE] text-[#4A3F32]',
  };
}

const TONE_LABELS = ['distressed', 'worried', 'neutral', 'warm', 'joyful'] as const;

export function emotionalToneLabel(score: number | null | undefined): string | null {
  if (score == null || !Number.isFinite(score)) return null;
  const idx = Math.max(0, Math.min(4, Math.round(score)));
  return TONE_LABELS[idx];
}

function orbitMetrics(member: Member): { radiusPct: number; opacity: number } {
  const fresh = hasFreshCareState(member);
  const urgency = fresh ? member.careState?.urgencyChoice : null;
  const baseDays =
    member.daysSinceLastCall == null ? 0.65 : Math.min(1, member.daysSinceLastCall / 10);
  const boost =
    urgency === 'today'
      ? 0.25
      : urgency === 'this_week'
        ? 0.1
        : urgency === 'can_wait'
          ? -0.2
          : 0;
  const overdueFactor = Math.max(0.08, Math.min(1, baseDays + boost));

  return {
    radiusPct: 19 + overdueFactor * 22,
    opacity: Number((1 - overdueFactor * 0.34).toFixed(2)),
  };
}

interface RadarPanelProps {
  members: Member[];
  selectedId?: string;
  orbitOnly?: boolean;
  refreshingMemberId: string | null;
  resolvingKey: string | null;
  onRefreshRadar: (memberId: string) => void;
  onResolvePromise: (memberId: string, index: number) => void;
  onSelectMember: (memberId: string) => void;
}

export function RadarPanel({
  members,
  selectedId,
  orbitOnly = false,
  refreshingMemberId,
  resolvingKey,
  onRefreshRadar,
  onResolvePromise,
  onSelectMember,
}: RadarPanelProps) {
  const ranked = sortMembersByUrgency(members);

  if (ranked.length === 0) {
    return (
      <section className="rounded-2xl border border-[#E8DEC8] bg-white p-5 text-sm text-[#6B5E4C]">
        No contacts yet. Add a family member or tap Load Demo above.
      </section>
    );
  }

  return (
    <section aria-label="Family Care Radar" className="space-y-4">
      <div className="rounded-2xl border border-[#E8DEC8] bg-white p-4">
        <div className="mb-3 flex items-center justify-between text-xs text-[#6B5E4C]">
          <span className="font-semibold text-[#1F1A14]">Family Orbit</span>
          <span>Closer = spoken recently · Outer = check in</span>
        </div>

        <div
          className="relative mx-auto aspect-square w-full max-w-[330px] overflow-hidden rounded-full border border-[#E8DEC8]"
          style={{
            background:
              'radial-gradient(circle, rgba(250,246,238,0.4) 0%, rgba(250,246,238,0.95) 75%)',
          }}
        >
          <div className="pointer-events-none absolute left-1/2 top-1/2 h-[38%] w-[38%] -translate-x-1/2 -translate-y-1/2 rounded-full border border-dashed border-[#D8CBB2]" />
          <div className="pointer-events-none absolute left-1/2 top-1/2 h-[64%] w-[64%] -translate-x-1/2 -translate-y-1/2 rounded-full border border-dashed border-[#D8CBB2]" />
          <div className="pointer-events-none absolute left-1/2 top-1/2 h-[88%] w-[88%] -translate-x-1/2 -translate-y-1/2 rounded-full border border-[#E8DEC8]" />

          <div className="pointer-events-none absolute left-1/2 top-1/2 z-10 -translate-x-1/2 -translate-y-1/2 rounded-full bg-[#1F1A14] px-3 py-1.5 text-xs font-semibold text-[#FAF6EE] shadow-sm">
            You
          </div>

          {ranked.map((member, idx) => {
            const fresh = hasFreshCareState(member);
            const meta = urgencyMeta(fresh ? member.careState?.urgencyChoice : null);
            const { radiusPct, opacity } = orbitMetrics(member);
            const angle = (idx / Math.max(1, ranked.length)) * Math.PI * 2 - Math.PI / 2;
            const left = 50 + radiusPct * Math.cos(angle);
            const top = 50 + radiusPct * Math.sin(angle);
            const dayTag =
              member.daysSinceLastCall === null
                ? 'new'
                : member.daysSinceLastCall === 0
                  ? 'today'
                  : `${member.daysSinceLastCall}d`;

            return (
              <button
                key={member.id}
                type="button"
                onClick={() => onSelectMember(member.id)}
                style={{ left: `${left}%`, top: `${top}%`, opacity }}
                className={`absolute z-20 -translate-x-1/2 -translate-y-1/2 rounded-full border-2 px-2.5 py-1.5 text-center shadow-sm transition-all duration-700 hover:scale-105 ${
                  meta.ringClass
                } ${selectedId === member.id ? 'ring-2 ring-[#1F1A14] ring-offset-2 ring-offset-[#FAF6EE]' : ''}`}
              >
                <span className="block max-w-[72px] truncate text-[11px] font-semibold leading-tight">
                  {member.name}
                </span>
                <span className="block text-[9px] font-medium opacity-80">{dayTag}</span>
              </button>
            );
          })}
        </div>
      </div>

      {!orbitOnly && ranked.map((member) => {
        const cs = member.careState;
        const fresh = hasFreshCareState(member);
        const meta = urgencyMeta(fresh ? cs?.urgencyChoice : null);
        const tone = fresh ? emotionalToneLabel(cs?.emotionalTone) : null;
        const probPct =
          fresh && cs?.callNowProb != null ? `${Math.round(cs.callNowProb * 100)}%` : null;
        const isRefreshing = refreshingMemberId === member.id;

        return (
          <article
            key={member.id}
            className="space-y-2.5 rounded-2xl border border-[#E8DEC8] bg-white p-4"
          >
            <div className="flex items-start justify-between gap-2">
              <div>
                <h2 className="text-base font-semibold text-[#1F1A14]">{member.name}</h2>
                <p className="text-xs text-[#6B5E4C]">
                  {member.relation} · {formatDaysLabel(member.daysSinceLastCall)}
                </p>
              </div>
              <div className="flex flex-col items-end gap-1">
                <span
                  className={`rounded-full border px-2.5 py-0.5 text-[11px] font-semibold ${meta.pillClass}`}
                >
                  {meta.label}
                  {probPct ? ` · ${probPct}` : ''}
                </span>
                {tone && <span className="text-[11px] text-[#6B5E4C]">Tone: {tone}</span>}
              </div>
            </div>

            {cs?.quotedHealthRaw && (
              <div className="space-y-1 rounded-xl border border-[#E8DEC8] bg-[#FAF6EE] p-3">
                <p className="text-sm font-medium text-[#1F1A14]">“{cs.quotedHealthRaw}”</p>
                {cs.quotedHealthEnglish && (
                  <p className="text-xs text-[#6B5E4C]">(Translated) {cs.quotedHealthEnglish}</p>
                )}
                <p className="text-[10px] text-[#8A7963]">
                  From family note — not medical advice.
                </p>
              </div>
            )}

            {cs && cs.pendingPromises.length > 0 && (
              <ul className="space-y-1.5">
                {cs.pendingPromises.map((promise, idx) => {
                  const key = `${member.id}:${idx}`;
                  return (
                    <li
                      key={`${key}-${promise}`}
                      className="flex items-center justify-between gap-2 rounded-lg border border-[#E8DEC8] bg-[#FAF6EE] px-2.5 py-2 text-xs text-[#1F1A14]"
                    >
                      <span>{promise}</span>
                      <button
                        type="button"
                        disabled={resolvingKey !== null}
                        onClick={() => onResolvePromise(member.id, idx)}
                        className="shrink-0 rounded-md bg-[#2E6F40] px-2.5 py-1 text-[11px] font-semibold text-white disabled:opacity-50"
                      >
                        {resolvingKey === key ? '...' : 'Done'}
                      </button>
                    </li>
                  );
                })}
              </ul>
            )}

            <div className="flex items-center justify-between gap-2 pt-0.5">
              <button
                type="button"
                disabled={isRefreshing}
                onClick={() => onRefreshRadar(member.id)}
                className="rounded-xl border border-[#E8DEC8] bg-[#FAF6EE] px-3 py-2 text-xs font-medium text-[#4A3F32] disabled:opacity-50"
              >
                {isRefreshing ? 'Scoring...' : 'Refresh Radar'}
              </button>
              <button
                type="button"
                onClick={() => onSelectMember(member.id)}
                className="rounded-xl bg-[#B85D19] px-3.5 py-2 text-xs font-semibold text-white transition active:scale-[0.99]"
              >
                Call / Prepare
              </button>
            </div>
          </article>
        );
      })}
    </section>
  );
}

import { sortMembersByUrgency, type UrgencyChoice } from '@khaana/shared';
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
} {
  if (urgency === 'today') {
    return {
      label: 'Call Today',
      dotClass: 'bg-[#C83E2B]',
      pillClass: 'border-[#C83E2B]/30 bg-[#FFF5F3] text-[#9B291B]',
    };
  }
  if (urgency === 'this_week') {
    return {
      label: 'This Week',
      dotClass: 'bg-[#D9822B]',
      pillClass: 'border-[#D9822B]/30 bg-[#FFF8EE] text-[#8E430D]',
    };
  }
  if (urgency === 'can_wait') {
    return {
      label: 'Can Wait',
      dotClass: 'bg-[#2E6F40]',
      pillClass: 'border-[#2E6F40]/30 bg-[#F2F9F4] text-[#2E6F40]',
    };
  }
  return {
    label: 'Unscored',
    dotClass: 'bg-[#CBBBA0]',
    pillClass: 'border-[#E8DEC8] bg-[#FAF6EE] text-[#6B5E4C]',
  };
}

const TONE_LABELS = ['distressed', 'worried', 'neutral', 'warm', 'joyful'] as const;

export function emotionalToneLabel(score: number | null | undefined): string | null {
  if (score == null || !Number.isFinite(score)) return null;
  const idx = Math.max(0, Math.min(4, Math.round(score)));
  return TONE_LABELS[idx];
}

interface RadarPanelProps {
  members: Member[];
  onSelectMember: (memberId: string) => void;
}

export function RadarPanel({ members, onSelectMember }: RadarPanelProps) {
  const ranked = sortMembersByUrgency(members);

  if (ranked.length === 0) {
    return (
      <section className="rounded-2xl border border-[#E8DEC8] bg-white p-5 text-sm text-[#6B5E4C]">
        No contacts yet. Add a family member or tap Load Demo above.
      </section>
    );
  }

  return (
    <section aria-label="Family Care Radar" className="space-y-3">
      {ranked.map((member) => {
        const cs = member.careState;
        const meta = urgencyMeta(cs?.urgencyChoice);
        const tone = emotionalToneLabel(cs?.emotionalTone);
        const probPct =
          cs?.callNowProb != null ? `${Math.round(cs.callNowProb * 100)}%` : null;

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
                {tone && (
                  <span className="text-[11px] text-[#6B5E4C]">Tone: {tone}</span>
                )}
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

            <div className="flex items-center justify-between gap-2 pt-0.5">
              <span className="text-xs text-[#6B5E4C]">
                {cs && cs.pendingPromises.length > 0
                  ? `${cs.pendingPromises.length} pending promise${cs.pendingPromises.length > 1 ? 's' : ''}`
                  : 'No pending promises'}
              </span>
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

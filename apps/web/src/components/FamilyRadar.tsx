import type { Member } from '../lib/api';
import { hasFreshUrgency, sortByUrgency } from '../lib/radar';

const URGENCY_BADGES: Record<string, { label: string; className: string }> = {
  call_now: { label: 'Call today', className: 'bg-[#C83E2B] text-white' },
  call_soon: { label: 'Call soon', className: 'bg-[#FCE9D4] text-[#8E430D]' },
  all_good: { label: 'All good', className: 'bg-[#E3F1E7] text-[#2E6F40]' },
};

interface FamilyRadarProps {
  members: Member[];
  selectedId: string;
  formatDays: (days: number | null) => string;
  onSelect: (id: string) => void;
}

export function FamilyRadar({ members, selectedId, formatDays, onSelect }: FamilyRadarProps) {
  return (
    <ul className="space-y-2">
      {sortByUrgency(members).map((m) => {
        const selected = m.id === selectedId;
        const care = m.care;
        const badge =
          care?.urgencyChoice && hasFreshUrgency(m) ? URGENCY_BADGES[care.urgencyChoice] : undefined;
        const promises = care?.pendingPromises ?? [];

        return (
          <li key={m.id}>
            <button
              type="button"
              aria-pressed={selected}
              onClick={() => onSelect(m.id)}
              className={`w-full space-y-2 rounded-2xl border bg-white px-4 py-3 text-left transition ${
                selected ? 'border-[#B85D19] ring-1 ring-[#B85D19]' : 'border-[#E8DEC8]'
              }`}
            >
              <span className="flex items-center justify-between gap-2">
                <span className="min-w-0">
                  <span className="block truncate text-sm font-semibold text-[#1F1A14]">{m.name}</span>
                  <span className="block text-xs text-[#6B5E4C]">{formatDays(m.daysSinceLastCall)}</span>
                </span>
                {badge && (
                  <span
                    className={`shrink-0 rounded-full px-2.5 py-1 text-[11px] font-semibold ${badge.className}`}
                  >
                    {badge.label}
                  </span>
                )}
              </span>

              {care?.quotedHealthRaw && (
                <span className="block rounded-lg bg-[#FAF6EE] px-3 py-2">
                  <span className="block text-[11px] text-[#6B5E4C]">From your notes</span>
                  <span className="block text-sm text-[#1F1A14]">“{care.quotedHealthRaw}”</span>
                  {care.quotedHealthEnglish && care.quotedHealthEnglish !== care.quotedHealthRaw && (
                    <span className="mt-0.5 block text-xs text-[#6B5E4C]">
                      (Translated) {care.quotedHealthEnglish}
                    </span>
                  )}
                </span>
              )}

              {promises.length > 0 && (
                <span className="block text-xs text-[#4A3F32]">
                  <span className="font-semibold">Promised: </span>
                  {promises.slice(0, 2).map((p) => p.text).join(' · ')}
                  {promises.length > 2 && ` · +${promises.length - 2} more`}
                </span>
              )}
            </button>
          </li>
        );
      })}
    </ul>
  );
}

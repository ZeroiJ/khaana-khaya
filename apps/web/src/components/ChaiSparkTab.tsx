import { type FormEvent, useState } from 'react';
import {
  type AuthCredentials,
  type CreatedSpark,
  createSpark,
  type Member,
  type SparkGroup,
} from '../lib/api';
import { AddaPanel } from './AddaPanel';

interface ChaiSparkTabProps {
  auth: AuthCredentials;
  members: Member[];
  groups: SparkGroup[];
  selectedMemberId: string;
  onAuthError: (err: unknown) => void;
}

export function ChaiSparkTab({
  auth,
  members,
  groups,
  selectedMemberId,
  onAuthError,
}: ChaiSparkTabProps) {
  const [copiedGroupId, setCopiedGroupId] = useState<string | null>(null);
  const [sparkMemberId, setSparkMemberId] = useState<string>(
    () => selectedMemberId || members[0]?.id || '',
  );
  const [customQuestion, setCustomQuestion] = useState('');
  const [creatingSpark, setCreatingSpark] = useState(false);
  const [createdSpark, setCreatedSpark] = useState<CreatedSpark | null>(null);
  const [copiedSpark, setCopiedSpark] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const effectiveSparkMemberId = members.some((m) => m.id === sparkMemberId)
    ? sparkMemberId
    : selectedMemberId && members.some((m) => m.id === selectedMemberId)
      ? selectedMemberId
      : members[0]?.id ?? '';

  async function copyText(url: string, onDone: () => void) {
    try {
      await navigator.clipboard.writeText(url);
      onDone();
    } catch {
      setError('Copy failed — select and copy the link manually.');
    }
  }

  async function handleCreateSpark(e: FormEvent) {
    e.preventDefault();
    if (!effectiveSparkMemberId || creatingSpark) return;
    setError(null);
    setCreatingSpark(true);
    setCopiedSpark(false);
    try {
      const spark = await createSpark(
        {
          memberId: effectiveSparkMemberId,
          customQuestion: customQuestion.trim() || undefined,
        },
        auth,
      );
      setCreatedSpark(spark);
    } catch (err) {
      onAuthError(err);
      setError(err instanceof Error ? err.message : 'Could not create Chai Spark link.');
    } finally {
      setCreatingSpark(false);
    }
  }

  const sparkShareUrl = createdSpark ? `${window.location.origin}${createdSpark.sparkPath}` : '';
  const sparkWhatsappHref = createdSpark
    ? `https://wa.me/?text=${encodeURIComponent(
        `${createdSpark.questionNative}\n\nReply with a quick voice note: ${sparkShareUrl}`,
      )}`
    : '';

  return (
    <section aria-label="Chai Spark Groups and Sunday Adda" className="space-y-4">
      <div className="space-y-3">
        <div className="flex items-center justify-between px-0.5">
          <h2 className="text-sm font-semibold text-[#1F1A14]">Chai Spark Groups</h2>
          <span className="text-xs text-[#6B5E4C]">No account needed for guests</span>
        </div>

        {groups.length === 0 ? (
          <div className="rounded-2xl border border-[#E8DEC8] bg-white p-4 text-xs text-[#6B5E4C]">
            Unlock your circle above to view Family &amp; Friends invite links.
          </div>
        ) : (
          <div className="grid gap-3">
            {groups.map((group) => {
              const joinUrl = `${window.location.origin}${group.joinPath}`;
              const waHref = `https://wa.me/?text=${encodeURIComponent(
                `Join our ${group.name} on Khaana Khaya? Share quick 25s voice stories and listen to Sunday Adda: ${joinUrl}`,
              )}`;
              return (
                <article
                  key={group.id}
                  className="space-y-3 rounded-2xl border border-[#E8DEC8] bg-white p-4"
                >
                  <div className="flex items-center justify-between gap-2">
                    <div>
                      <h3 className="text-base font-semibold text-[#1F1A14]">{group.name}</h3>
                      <p className="text-xs text-[#6B5E4C]">
                        Guest stories feed Sunday Adda episodes
                      </p>
                    </div>
                    <span className="rounded-full bg-[#FAF6EE] px-2.5 py-1 text-xs font-semibold text-[#B85D19]">
                      {group.memberCount} / {group.maxMembers}
                    </span>
                  </div>

                  {group.members.length > 0 ? (
                    <div className="flex flex-wrap gap-1.5">
                      {group.members.map((gm) => (
                        <span
                          key={gm.id}
                          className="rounded-full border border-[#E8DEC8] bg-[#FAF6EE] px-2.5 py-0.5 text-xs text-[#4A3F32]"
                        >
                          {gm.displayName} · {gm.preferredLanguage}
                        </span>
                      ))}
                    </div>
                  ) : (
                    <p className="text-xs text-[#6B5E4C]">
                      No one joined yet — share the invite link below.
                    </p>
                  )}

                  <div className="flex gap-2">
                    <button
                      type="button"
                      onClick={() =>
                        void copyText(joinUrl, () => {
                          setCopiedGroupId(group.id);
                          window.setTimeout(() => setCopiedGroupId(null), 2000);
                        })
                      }
                      className="flex-1 rounded-xl border border-[#E8DEC8] bg-[#FAF6EE] px-3 py-2 text-xs font-semibold text-[#1F1A14]"
                    >
                      {copiedGroupId === group.id ? 'Copied Link!' : 'Copy Join Link'}
                    </button>
                    <a
                      href={waHref}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="flex-1 rounded-xl bg-[#2E6F40] px-3 py-2 text-center text-xs font-semibold text-white"
                    >
                      WhatsApp Invite
                    </a>
                  </div>
                </article>
              );
            })}
          </div>
        )}
      </div>

      {members.length > 0 && (
        <div className="space-y-3 rounded-2xl border border-[#E8DEC8] bg-white p-4">
          <div>
            <h2 className="text-base font-semibold text-[#1F1A14]">1-on-1 Chai Spark Prompt</h2>
            <p className="mt-0.5 text-xs text-[#6B5E4C]">
              Send an elder one warm voice question — their reply auto-refreshes their whisper.
            </p>
          </div>

          <form onSubmit={handleCreateSpark} className="space-y-2">
            <select
              aria-label="Contact for 1-on-1 Chai Spark"
              value={effectiveSparkMemberId}
              onChange={(e) => {
                setSparkMemberId(e.target.value);
                setCreatedSpark(null);
              }}
              className="w-full rounded-xl border border-[#E8DEC8] bg-[#FAF6EE] px-3 py-2 text-xs text-[#1F1A14] outline-none focus:border-[#B85D19]"
            >
              {members.map((m) => (
                <option key={m.id} value={m.id}>
                  {m.name} ({m.relation} · {m.preferredLanguage})
                </option>
              ))}
            </select>
            <input
              value={customQuestion}
              onChange={(e) => setCustomQuestion(e.target.value)}
              placeholder="Optional custom question (leave blank to auto-craft)"
              maxLength={280}
              className="w-full rounded-xl border border-[#E8DEC8] bg-[#FAF6EE] px-3 py-2 text-xs outline-none focus:border-[#B85D19]"
            />
            <button
              type="submit"
              disabled={creatingSpark || !effectiveSparkMemberId}
              className="w-full rounded-xl bg-[#B85D19] px-4 py-2.5 text-xs font-semibold text-white disabled:opacity-50"
            >
              {creatingSpark ? 'Creating Spark Audio...' : 'Generate 1-on-1 Spark Link'}
            </button>
          </form>

          {error && (
            <p
              role="alert"
              className="rounded-lg border border-[#C83E2B]/30 bg-[#FFF5F3] px-3 py-2 text-xs text-[#9B291B]"
            >
              {error}
            </p>
          )}

          {createdSpark && (
            <div className="space-y-2 rounded-xl border border-[#E8DEC8] bg-[#FAF6EE] p-3">
              <p className="text-sm font-medium text-[#1F1A14]">{createdSpark.questionNative}</p>
              {createdSpark.questionEnglish &&
                createdSpark.questionEnglish !== createdSpark.questionNative && (
                  <p className="text-xs text-[#6B5E4C]">{createdSpark.questionEnglish}</p>
                )}
              <div className="flex gap-2 pt-1">
                <button
                  type="button"
                  onClick={() => void copyText(sparkShareUrl, () => setCopiedSpark(true))}
                  className="flex-1 rounded-lg border border-[#E8DEC8] bg-white px-3 py-2 text-xs font-semibold text-[#1F1A14]"
                >
                  {copiedSpark ? 'Copied!' : 'Copy Link'}
                </button>
                <a
                  href={sparkWhatsappHref}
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

      <AddaPanel auth={auth} groups={groups} onAuthError={onAuthError} />
    </section>
  );
}

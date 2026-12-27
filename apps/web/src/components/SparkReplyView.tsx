import { useEffect, useRef, useState } from 'react';
import { fetchSpark, sparkAudioUrl, type SparkDetails, submitSparkReply } from '../lib/api';
import { sparkTextFor } from '../lib/sparkText';
import { VoiceRecorder, type RecordedClip } from './VoiceRecorder';

interface SparkReplyViewProps {
  token: string;
}

export function SparkReplyView({ token }: SparkReplyViewProps) {
  const [spark, setSpark] = useState<SparkDetails | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const [sentReplyText, setSentReplyText] = useState<string | null>(null);
  const audioRef = useRef<HTMLAudioElement | null>(null);
  const text = sparkTextFor(spark?.language);

  useEffect(() => {
    let active = true;
    async function load() {
      try {
        const details = await fetchSpark(token);
        if (active) setSpark(details);
      } catch (err) {
        if (active) {
          setError(err instanceof Error ? err.message : 'Could not load this question.');
        }
      } finally {
        if (active) setLoading(false);
      }
    }
    load();
    return () => {
      active = false;
    };
  }, [token]);

  async function handlePlayQuestion() {
    const el = audioRef.current;
    if (!el) return;
    setError(null);
    try {
      if (el.ended) el.currentTime = 0;
      await el.play();
    } catch {
      setError(text.tryAgain);
    }
  }

  async function handleReplySave(clip: RecordedClip): Promise<boolean> {
    setError(null);
    setSubmitting(true);
    try {
      const res = await submitSparkReply(token, { audio: clip.blob, filename: clip.filename });
      setSentReplyText(res.drop.rawTranscript || res.drop.cleanText);
      setSpark((prev) => (prev ? { ...prev, status: 'answered' } : prev));
      return true;
    } catch (err) {
      console.warn('Spark reply failed', err);
      setError(text.tryAgain);
      return false;
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <div className="min-h-screen bg-[#FAF6EE] px-4 py-8 text-[#1F1A14]">
      <main lang={spark?.language} className="mx-auto max-w-md space-y-5">
        <header className="text-center">
          <h1 className="text-2xl font-bold tracking-tight">Khaana Khaya?</h1>
        </header>

        {loading && (
          <div className="rounded-2xl border border-[#E8DEC8] bg-white p-6 text-center text-sm text-[#6B5E4C]">
            Loading question...
          </div>
        )}

        {!loading && error && !spark && (
          <div className="rounded-2xl border border-[#C83E2B]/30 bg-[#FFF5F3] p-6 text-center text-sm text-[#9B291B]">
            {error}
          </div>
        )}

        {spark && spark.status === 'answered' && (
          <section className="space-y-3 rounded-2xl border border-[#2E6F40]/30 bg-white p-6 text-center">
            <p aria-hidden="true" className="text-6xl">
              ☕
            </p>
            <h2 className="text-3xl font-bold text-[#1F1A14]">{text.thanks}</h2>
            <p className="text-lg leading-relaxed text-[#4A3F32]">{text.thanksDetail}</p>
            {sentReplyText && (
              <p className="rounded-xl bg-[#FAF6EE] p-3 text-base text-[#3B3227]">“{sentReplyText}”</p>
            )}
          </section>
        )}

        {spark && spark.status !== 'answered' && (
          <section className="space-y-5 rounded-2xl border border-[#E8DEC8] bg-white p-5">
            <div className="space-y-2">
              <p className="text-base font-semibold text-[#B85D19]">{text.heading}</p>
              <h2 className="text-2xl font-bold leading-snug text-[#1F1A14]">
                {spark.questionNative}
              </h2>
              {spark.questionEnglish && spark.questionEnglish !== spark.questionNative && (
                <p className="text-sm text-[#6B5E4C]">{spark.questionEnglish}</p>
              )}
            </div>

            <div>
              <button
                type="button"
                onClick={handlePlayQuestion}
                className="w-full rounded-xl bg-[#1F1A14] px-4 py-4 text-lg font-semibold text-white transition active:scale-[0.99]"
              >
                ▶ {text.listen}
              </button>
              <audio ref={audioRef} playsInline preload="auto" src={sparkAudioUrl(token)} />
            </div>

            <VoiceRecorder
              isSaving={submitting}
              buttonLabel={`🎙️ ${text.record}`}
              saveLabel={text.send}
              text={text}
              onSave={handleReplySave}
            />

            {error && (
              <p
                role="alert"
                className="rounded-lg border border-[#C83E2B]/30 bg-[#FFF5F3] px-3 py-2 text-base text-[#9B291B]"
              >
                {error}
              </p>
            )}
          </section>
        )}
      </main>
    </div>
  );
}

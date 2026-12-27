import { Hono, type Context, type MiddlewareHandler } from 'hono';
import { cors } from 'hono/cors';
import {
  type CareStateSummary,
  daysSinceLastCall,
  isSupportedLanguageCode,
  normalizeLanguageCode,
  sortMembersByUrgency,
  type UrgencyChoice,
} from '@khaana/shared';
import {
  type AddaSegmentDraft,
  dictateOrTranscribe,
  extractCareInsights,
  generateAddaEpisodeScript,
  generateSparkQuestion,
  generateWhisperScript,
  scoreCareRadarWithPrism,
  synthesizeWhisperMp3,
  translateText,
} from './lib/sarvam.ts';
import {
  checkRateLimit,
  isValidSparkToken,
  parseByteRange,
  parseJsonSafely,
  parseSegmentIndex,
  type RateBucketEntry,
  validateAddaGenerateInput,
  validateAudioUpload,
  validateCallDropSession,
  validateCallStartInput,
  validateMemberInput,
  validateResolvePromiseInput,
  validateSourceLang,
  validateSparkCreateInput,
} from './lib/validation.ts';

export interface Env {
  DB: D1Database;
  SARVAM_API_KEY: string;
  APP_PASSCODE?: string;
  ALLOWED_ORIGINS?: string;
}

interface MemberRow {
  id: string;
  circle_id: string;
  name: string;
  relation: string;
  phone_number: string;
  preferred_language: string;
  last_called_at: number | null;
  created_at: number;
  whisper_text: string | null;
  has_whisper: number;
  whisper_updated_at: number | null;
  quoted_health_raw: string | null;
  quoted_health_english: string | null;
  pending_promises_json: string | null;
  emotional_tone: number | null;
  urgency_choice: string | null;
  call_now_prob: number | null;
  care_updated_at: number | null;
}

interface MemberBase {
  id: string;
  name: string;
  relation: string;
  preferred_language: string;
  last_called_at: number | null;
}

interface DropRow {
  id: string;
  author_id: string;
  raw_transcript: string;
  clean_text: string;
  source_lang: string;
  english_canonical_text: string;
  kind: string;
  created_at: number;
}

// shortcut: per-isolate in-memory fixed-window limiters reset on cold start; add Cloudflare WAF rate-limiting rules in prod
const mutationBuckets = new Map<string, RateBucketEntry>();
const sparkReadBuckets = new Map<string, RateBucketEntry>();
const sparkReplyBuckets = new Map<string, RateBucketEntry>();
const RATE_LIMIT_WINDOW_MS = 60_000;

function isAllowedOrigin(origin: string, allowedList?: string): boolean {
  if (!origin) return true;
  if (/^https?:\/\/(localhost|127\.0\.0\.1)(:\d+)?$/i.test(origin)) return true;
  if (/^https:\/\/([a-z0-9-]+\.)?pages\.dev$/i.test(origin)) return true;
  if (!allowedList) return false;
  const extras = allowedList.split(',').map((s) => s.trim()).filter(Boolean);
  return extras.includes(origin);
}

function getClientIp(c: Context<{ Bindings: Env }>): string {
  return (
    c.req.header('cf-connecting-ip') ??
    c.req.header('x-forwarded-for')?.split(',')[0]?.trim() ??
    'local'
  );
}

function rateLimitByIp(
  buckets: Map<string, RateBucketEntry>,
  limit: number,
): MiddlewareHandler<{ Bindings: Env }> {
  return async (c, next) => {
    const rate = checkRateLimit(buckets, getClientIp(c), limit, RATE_LIMIT_WINDOW_MS);
    if (!rate.allowed) {
      c.header('Retry-After', String(rate.retryAfterSec));
      return c.json({ error: 'Too many requests. Please wait a moment.' }, 429);
    }
    await next();
  };
}

function checkAppPasscode(c: Context<{ Bindings: Env }>): Response | null {
  const expected = (c.env.APP_PASSCODE ?? '').trim();
  if (expected.length > 0) {
    const provided = (c.req.header('X-App-Passcode') ?? '').trim();
    if (provided !== expected) {
      return c.json({ error: 'Invalid or missing app passcode.' }, 401);
    }
  }
  return null;
}

const requireAppPasscode: MiddlewareHandler<{ Bindings: Env }> = async (c, next) => {
  const rejected = checkAppPasscode(c);
  if (rejected) return rejected;
  await next();
};

const guardRead = requireAppPasscode;
const mutationRateLimit = rateLimitByIp(mutationBuckets, 25);

const guardMutation: MiddlewareHandler<{ Bindings: Env }> = async (c, next) => {
  const rejected = checkAppPasscode(c);
  if (rejected) return rejected;
  return mutationRateLimit(c, next);
};

async function ensureStarterMembers(db: D1Database): Promise<void> {
  const existing = await db.prepare('SELECT id FROM members LIMIT 1').first<{ id: string }>();
  if (existing) return;

  const now = Date.now();
  const dayMs = 86_400_000;
  const starters = [
    {
      id: 'member-maa',
      name: 'Maa',
      relation: 'Mother',
      phone: '+919820000001',
      lang: 'hi-IN',
      lastCalledAt: now - 3 * dayMs,
    },
    {
      id: 'member-dadi',
      name: 'Dadi',
      relation: 'Grandmother',
      phone: '+919820000002',
      lang: 'hi-IN',
      lastCalledAt: now - 6 * dayMs,
    },
    {
      id: 'member-bestie',
      name: 'Best Friend',
      relation: 'Friend',
      phone: '+919820000003',
      lang: 'en-IN',
      lastCalledAt: now - 4 * dayMs,
    },
  ];

  await db.batch(
    starters.map((s) =>
      db
        .prepare(
          'INSERT OR IGNORE INTO members (id, circle_id, name, relation, phone_number, preferred_language, last_called_at, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?)',
        )
        .bind(s.id, 'default', s.name, s.relation, s.phone, s.lang, s.lastCalledAt, now),
    ),
  );
}

function serializeMember(row: MemberRow) {
  const careState: CareStateSummary | null =
    row.care_updated_at != null
      ? {
          quotedHealthRaw: row.quoted_health_raw,
          quotedHealthEnglish: row.quoted_health_english,
          pendingPromises: parseJsonSafely<string[]>(row.pending_promises_json ?? '[]') ?? [],
          emotionalTone: row.emotional_tone,
          urgencyChoice:
            row.urgency_choice === 'today' ||
            row.urgency_choice === 'this_week' ||
            row.urgency_choice === 'can_wait'
              ? (row.urgency_choice as UrgencyChoice)
              : null,
          callNowProb: row.call_now_prob,
          updatedAt: row.care_updated_at,
        }
      : null;

  return {
    id: row.id,
    circleId: row.circle_id,
    name: row.name,
    relation: row.relation,
    phoneNumber: row.phone_number,
    preferredLanguage: row.preferred_language,
    lastCalledAt: row.last_called_at,
    daysSinceLastCall: daysSinceLastCall(row.last_called_at),
    hasWhisper: Boolean(row.has_whisper),
    whisperText: row.whisper_text ?? null,
    whisperUpdatedAt: row.whisper_updated_at ?? null,
    careState,
  };
}

function toUint8Array(raw: unknown): Uint8Array | null {
  if (raw instanceof Uint8Array) return raw;
  if (raw instanceof ArrayBuffer) return new Uint8Array(raw);
  if (Array.isArray(raw)) return new Uint8Array(raw);
  return null;
}

function serveMp3WithRange(bytes: Uint8Array, rangeHeader: string | undefined): Response {
  const baseHeaders: Record<string, string> = {
    'Content-Type': 'audio/mpeg',
    'Accept-Ranges': 'bytes',
    'Cache-Control': 'no-store',
  };

  if (rangeHeader) {
    const range = parseByteRange(rangeHeader, bytes.byteLength);
    if (!range) {
      return new Response(null, {
        status: 416,
        headers: { ...baseHeaders, 'Content-Range': `bytes */${bytes.byteLength}` },
      });
    }
    const slice = bytes.slice(range.start, range.end + 1);
    return new Response(slice, {
      status: 206,
      headers: {
        ...baseHeaders,
        'Content-Length': String(slice.byteLength),
        'Content-Range': `bytes ${range.start}-${range.end}/${bytes.byteLength}`,
      },
    });
  }

  return new Response(bytes, {
    status: 200,
    headers: {
      ...baseHeaders,
      'Content-Length': String(bytes.byteLength),
    },
  });
}

async function refreshWhisperForMember(
  db: D1Database,
  apiKey: string,
  member: { id: string; name: string; relation: string; preferred_language: string },
  targetLang: string,
): Promise<{ whisperText: string; languageCode: string; updatedAt: number } | null> {
  const { results: drops } = await db
    .prepare(
      `SELECT clean_text, english_canonical_text
       FROM voice_drops
       WHERE about_member_id = ?
       ORDER BY created_at DESC
       LIMIT 5`,
    )
    .bind(member.id)
    .all<{ clean_text: string; english_canonical_text: string }>();

  if (drops.length === 0) return null;

  const englishScript = await generateWhisperScript(apiKey, {
    memberName: member.name,
    relation: member.relation,
    drops: drops.map((d) => ({
      cleanText: d.clean_text,
      englishCanonicalText: d.english_canonical_text,
    })),
  });

  const whisperText =
    targetLang === 'en-IN' ? englishScript : await translateText(apiKey, englishScript, targetLang);

  const audioMp3 = await synthesizeWhisperMp3(apiKey, whisperText, targetLang);
  const updatedAt = Date.now();

  await db
    .prepare(
      `INSERT INTO whispers (member_id, whisper_text, audio_mp3, updated_at)
       VALUES (?, ?, ?, ?)
       ON CONFLICT(member_id) DO UPDATE SET
         whisper_text = excluded.whisper_text,
         audio_mp3 = excluded.audio_mp3,
         updated_at = excluded.updated_at`,
    )
    .bind(member.id, whisperText, audioMp3, updatedAt)
    .run();

  return { whisperText, languageCode: targetLang, updatedAt };
}

async function refreshRadarForMember(
  db: D1Database,
  apiKey: string,
  member: MemberBase,
  nowMs: number = Date.now(),
): Promise<CareStateSummary | null> {
  const { results: drops } = await db
    .prepare(
      `SELECT id, kind, raw_transcript, clean_text, english_canonical_text
       FROM voice_drops
       WHERE about_member_id = ?
       ORDER BY created_at DESC
       LIMIT 6`,
    )
    .bind(member.id)
    .all<{
      id: string;
      kind: string;
      raw_transcript: string;
      clean_text: string;
      english_canonical_text: string;
    }>();

  if (drops.length === 0) return null;

  const mappedDrops = drops.map((d) => ({
    id: d.id,
    kind: d.kind,
    rawTranscript: d.raw_transcript,
    cleanText: d.clean_text,
    englishCanonicalText: d.english_canonical_text,
  }));

  const insights = await extractCareInsights(apiKey, {
    memberName: member.name,
    relation: member.relation,
    drops: mappedDrops,
  });

  const scores = await scoreCareRadarWithPrism(apiKey, {
    member: { name: member.name, relation: member.relation },
    daysSinceLastCall: daysSinceLastCall(member.last_called_at, nowMs),
    noteCount: mappedDrops.length,
    recentNotesEnglish: mappedDrops.map((d) => d.englishCanonicalText || d.cleanText),
    hasHealthMention: Boolean(insights.healthQuoteRaw),
    healthMentionEnglish: insights.healthQuoteEnglish,
    pendingPromises: insights.pendingPromises,
  });

  await db
    .prepare(
      `INSERT INTO care_states
         (member_id, quoted_health_raw, quoted_health_english, pending_promises_json, emotional_tone, urgency_choice, call_now_prob, updated_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?)
       ON CONFLICT(member_id) DO UPDATE SET
         quoted_health_raw = excluded.quoted_health_raw,
         quoted_health_english = excluded.quoted_health_english,
         pending_promises_json = excluded.pending_promises_json,
         emotional_tone = excluded.emotional_tone,
         urgency_choice = excluded.urgency_choice,
         call_now_prob = excluded.call_now_prob,
         updated_at = excluded.updated_at`,
    )
    .bind(
      member.id,
      insights.healthQuoteRaw,
      insights.healthQuoteEnglish,
      JSON.stringify(insights.pendingPromises),
      scores.emotionalTone,
      scores.urgencyChoice,
      scores.callNowProb,
      nowMs,
    )
    .run();

  return {
    quotedHealthRaw: insights.healthQuoteRaw,
    quotedHealthEnglish: insights.healthQuoteEnglish,
    pendingPromises: insights.pendingPromises,
    emotionalTone: scores.emotionalTone,
    urgencyChoice: scores.urgencyChoice,
    callNowProb: scores.callNowProb,
    updatedAt: nowMs,
  };
}

function scheduleMemberRefresh(
  c: Context<{ Bindings: Env }>,
  member: MemberBase,
  opts: { whisper: boolean; radar: boolean } = { whisper: true, radar: true },
) {
  const tasks: Promise<unknown>[] = [];
  if (opts.whisper) {
    tasks.push(
      refreshWhisperForMember(
        c.env.DB,
        c.env.SARVAM_API_KEY,
        member,
        normalizeLanguageCode(member.preferred_language),
      ).catch((err) => console.error('Background whisper refresh failed:', err)),
    );
  }
  if (opts.radar) {
    tasks.push(
      refreshRadarForMember(c.env.DB, c.env.SARVAM_API_KEY, member).catch((err) =>
        console.error('Background radar refresh failed:', err),
      ),
    );
  }
  const job = Promise.allSettled(tasks);
  try {
    c.executionCtx.waitUntil(job);
  } catch {
    void job;
  }
}

async function transcribeAndTranslateClip(
  apiKey: string,
  file: Blob,
  filename: string,
  requestedLang: string,
) {
  const stt = await dictateOrTranscribe(apiKey, file, filename, requestedLang);
  if (!stt.cleanText) return null;

  let englishCanonicalText = stt.cleanText;
  if (stt.sourceLang !== 'en-IN') {
    try {
      englishCanonicalText = await translateText(apiKey, stt.cleanText, 'en-IN');
    } catch (err) {
      console.warn('Mayura canonical translation failed, keeping cleanText:', err);
    }
  }

  return {
    rawTranscript: stt.rawTranscript,
    cleanText: stt.cleanText,
    sourceLang: stt.sourceLang,
    englishCanonicalText,
    usedFallback: stt.usedFallback,
  };
}

async function insertVoiceDrop(
  db: D1Database,
  params: {
    id: string;
    authorId: string;
    aboutMemberId: string;
    rawTranscript: string;
    cleanText: string;
    sourceLang: string;
    englishCanonicalText: string;
    kind: string;
    createdAt: number;
  },
) {
  await db
    .prepare(
      `INSERT INTO voice_drops
       (id, author_id, about_member_id, raw_transcript, clean_text, source_lang, english_canonical_text, kind, created_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    )
    .bind(
      params.id,
      params.authorId,
      params.aboutMemberId,
      params.rawTranscript,
      params.cleanText,
      params.sourceLang,
      params.englishCanonicalText,
      params.kind,
      params.createdAt,
    )
    .run();
}

const app = new Hono<{ Bindings: Env }>();

app.use(
  '/api/*',
  cors({
    origin: (origin, c) => (isAllowedOrigin(origin, c.env.ALLOWED_ORIGINS) ? origin : undefined),
    allowMethods: ['GET', 'POST', 'OPTIONS'],
    allowHeaders: ['Content-Type', 'X-App-Passcode'],
    exposeHeaders: ['Content-Length', 'Content-Range', 'Accept-Ranges'],
    maxAge: 86400,
  }),
);

app.get('/api/health', async (c) => {
  await c.env.DB.prepare('SELECT 1').first();
  return c.json({
    ok: true,
    db: 'connected',
    passcodeRequired: Boolean((c.env.APP_PASSCODE ?? '').trim()),
  });
});

app.get('/api/members', guardRead, async (c) => {
  await ensureStarterMembers(c.env.DB);
  const { results } = await c.env.DB.prepare(
    `SELECT
       m.id, m.circle_id, m.name, m.relation, m.phone_number, m.preferred_language,
       m.last_called_at, m.created_at,
       w.whisper_text,
       CASE WHEN w.audio_mp3 IS NOT NULL THEN 1 ELSE 0 END AS has_whisper,
       w.updated_at AS whisper_updated_at,
       cs.quoted_health_raw, cs.quoted_health_english, cs.pending_promises_json,
       cs.emotional_tone, cs.urgency_choice, cs.call_now_prob, cs.updated_at AS care_updated_at
     FROM members m
     LEFT JOIN whispers w ON w.member_id = m.id
     LEFT JOIN care_states cs ON cs.member_id = m.id
     ORDER BY m.created_at ASC`,
  ).all<MemberRow>();

  return c.json({ members: sortMembersByUrgency(results.map(serializeMember)) });
});

app.post('/api/members', guardMutation, async (c) => {
  const body = (await c.req.json().catch(() => null)) as Record<string, unknown> | null;
  if (!body) return c.json({ error: 'Invalid JSON body.' }, 400);

  const parsed = validateMemberInput(body);
  if (!parsed.ok) return c.json({ error: parsed.error }, 400);

  const id = `member-${crypto.randomUUID().slice(0, 8)}`;
  const now = Date.now();
  await c.env.DB.prepare(
    'INSERT INTO members (id, circle_id, name, relation, phone_number, preferred_language, last_called_at, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?)',
  )
    .bind(
      id,
      'default',
      parsed.data.name,
      parsed.data.relation,
      parsed.data.phoneNumber,
      parsed.data.preferredLanguage,
      null,
      now,
    )
    .run();

  return c.json(
    {
      ok: true,
      member: {
        id,
        circleId: 'default',
        ...parsed.data,
        lastCalledAt: null,
        daysSinceLastCall: null,
        hasWhisper: false,
        whisperText: null,
        whisperUpdatedAt: null,
        careState: null,
      },
    },
    201,
  );
});

app.post('/api/demo/seed', guardMutation, async (c) => {
  const now = Date.now();
  const dayMs = 86_400_000;

  const demoMembers = [
    {
      id: 'member-maa',
      name: 'Maa',
      relation: 'Mother',
      phone: '+919820011221',
      lang: 'hi-IN',
      lastCalledAt: now - 2 * dayMs,
      createdAt: now - 10_000,
    },
    {
      id: 'member-dadi',
      name: 'Dadi',
      relation: 'Grandmother',
      phone: '+919820011222',
      lang: 'mr-IN',
      lastCalledAt: now - 6 * dayMs,
      createdAt: now - 9_000,
    },
    {
      id: 'member-papa',
      name: 'Papa',
      relation: 'Father',
      phone: '+919820011223',
      lang: 'hi-IN',
      lastCalledAt: now - 4 * dayMs,
      createdAt: now - 8_000,
    },
    {
      id: 'member-bestie',
      name: 'Best Friend',
      relation: 'Friend',
      phone: '+919820011224',
      lang: 'en-IN',
      lastCalledAt: now - 8 * dayMs,
      createdAt: now - 7_000,
    },
  ];

  const demoDrops = [
    {
      id: 'demo-drop-maa',
      memberId: 'member-maa',
      raw: 'माँ ने नया प्रेशर कुकर मंगवाया था और बालकनी के पौधों के बारे में पूछ रही थीं।',
      clean: 'माँ ने नया प्रेशर कुकर मंगवाया था और बालकनी के पौधों के बारे में पूछ रही थीं।',
      lang: 'hi-IN',
      english: 'Maa asked about getting a new pressure cooker and wanted to talk about the balcony plants.',
      kind: 'note',
      createdAt: now - 6 * 3_600_000,
    },
    {
      id: 'demo-drop-dadi',
      memberId: 'member-dadi',
      raw: 'गुडघ्यात थोडं दुखतंय मंगळवारपासून, पण औषध घेतलंय.',
      clean: 'गुडघ्यात थोडं दुखतंय मंगळवारपासून, पण औषध घेतलंय.',
      lang: 'mr-IN',
      english: 'Knee has been aching a bit since Tuesday, though I took medicine.',
      kind: 'note',
      createdAt: now - 5 * 3_600_000,
    },
    {
      id: 'demo-drop-papa',
      memberId: 'member-papa',
      raw: 'Book Friday Pune train tickets for Papa',
      clean: 'Book Friday Pune train tickets for Papa',
      lang: 'hi-IN',
      english: 'Book Friday Pune train tickets for Papa',
      kind: 'promise',
      createdAt: now - 4 * 3_600_000,
    },
    {
      id: 'demo-drop-bestie',
      memberId: 'member-bestie',
      raw: 'Still need to plan the Lonavala weekend trek and check how the new flat setup is going.',
      clean: 'Still need to plan the Lonavala weekend trek and check how the new flat setup is going.',
      lang: 'en-IN',
      english: 'Still need to plan the Lonavala weekend trek and check how the new flat setup is going.',
      kind: 'note',
      createdAt: now - 3 * 3_600_000,
    },
  ];

  const demoWhispers = [
    {
      memberId: 'member-maa',
      text: 'माँ से पूछो नया प्रेशर कुकर मिल गया क्या। बालकनी के पौधों का हाल भी सुन लेना।',
    },
    {
      memberId: 'member-dadi',
      text: 'आजीला गुडघ्याचे दुखणे आणि औषध वेळेवर घेतले का ते प्रेमाने विचारा. त्यांचा आवाज ऐकून त्यांना खूप छान वाटेल.',
    },
    {
      memberId: 'member-papa',
      text: 'पापा से पुणे ट्रेन टिकट के बारे में बात कर लेना। प्यार से उनका हालचाल भी पूछना।',
    },
    {
      memberId: 'member-bestie',
      text: 'Ask how the new flat setup is settling in. Check if the Lonavala weekend trek is still on.',
    },
  ];

  const demoCareStates = [
    {
      memberId: 'member-dadi',
      healthRaw: 'गुडघ्यात थोडं दुखतंय मंगळवारपासून, पण औषध घेतलंय.',
      healthEnglish: 'Knee has been aching a bit since Tuesday, though I took medicine.',
      promisesJson: '[]',
      tone: 1.8,
      urgency: 'today',
      prob: 0.91,
    },
    {
      memberId: 'member-papa',
      healthRaw: null,
      healthEnglish: null,
      promisesJson: '["Book Friday Pune train tickets for Papa"]',
      tone: 2.3,
      urgency: 'this_week',
      prob: 0.74,
    },
    {
      memberId: 'member-maa',
      healthRaw: null,
      healthEnglish: null,
      promisesJson: '[]',
      tone: 3.4,
      urgency: 'can_wait',
      prob: 0.32,
    },
    {
      memberId: 'member-bestie',
      healthRaw: null,
      healthEnglish: null,
      promisesJson: '[]',
      tone: 3.1,
      urgency: 'today',
      prob: 0.68,
    },
  ];

  const statements: D1PreparedStatement[] = [
    ...demoMembers.map((m) =>
      c.env.DB.prepare(
        `INSERT INTO members (id, circle_id, name, relation, phone_number, preferred_language, last_called_at, created_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?)
         ON CONFLICT(id) DO UPDATE SET
           name = excluded.name,
           relation = excluded.relation,
           phone_number = excluded.phone_number,
           preferred_language = excluded.preferred_language,
           last_called_at = excluded.last_called_at`,
      ).bind(m.id, 'default', m.name, m.relation, m.phone, m.lang, m.lastCalledAt, m.createdAt),
    ),
    ...demoDrops.map((d) =>
      c.env.DB.prepare(
        `INSERT INTO voice_drops (id, author_id, about_member_id, raw_transcript, clean_text, source_lang, english_canonical_text, kind, created_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
         ON CONFLICT(id) DO UPDATE SET
           raw_transcript = excluded.raw_transcript,
           clean_text = excluded.clean_text,
           source_lang = excluded.source_lang,
           english_canonical_text = excluded.english_canonical_text,
           kind = excluded.kind`,
      ).bind(d.id, 'me', d.memberId, d.raw, d.clean, d.lang, d.english, d.kind, d.createdAt),
    ),
    ...demoWhispers.map((w) =>
      c.env.DB.prepare(
        `INSERT INTO whispers (member_id, whisper_text, audio_mp3, updated_at)
         VALUES (?, ?, NULL, ?)
         ON CONFLICT(member_id) DO UPDATE SET
           whisper_text = excluded.whisper_text,
           audio_mp3 = NULL,
           updated_at = excluded.updated_at`,
      ).bind(w.memberId, w.text, now),
    ),
    ...demoCareStates.map((cs) =>
      c.env.DB.prepare(
        `INSERT INTO care_states (member_id, quoted_health_raw, quoted_health_english, pending_promises_json, emotional_tone, urgency_choice, call_now_prob, updated_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?)
         ON CONFLICT(member_id) DO UPDATE SET
           quoted_health_raw = excluded.quoted_health_raw,
           quoted_health_english = excluded.quoted_health_english,
           pending_promises_json = excluded.pending_promises_json,
           emotional_tone = excluded.emotional_tone,
           urgency_choice = excluded.urgency_choice,
           call_now_prob = excluded.call_now_prob,
           updated_at = excluded.updated_at`,
      ).bind(
        cs.memberId,
        cs.healthRaw,
        cs.healthEnglish,
        cs.promisesJson,
        cs.tone,
        cs.urgency,
        cs.prob,
        now,
      ),
    ),
  ];

  await c.env.DB.batch(statements);
  return c.json({ ok: true, seededMembers: demoMembers.length });
});

app.get('/api/members/:id/drops', guardRead, async (c) => {
  const memberId = c.req.param('id');
  const member = await c.env.DB.prepare('SELECT id FROM members WHERE id = ?')
    .bind(memberId)
    .first<{ id: string }>();
  if (!member) return c.json({ error: 'Member not found.' }, 404);

  const { results } = await c.env.DB.prepare(
    `SELECT id, author_id, raw_transcript, clean_text, source_lang, english_canonical_text, kind, created_at
     FROM voice_drops
     WHERE about_member_id = ?
     ORDER BY created_at DESC
     LIMIT 5`,
  )
    .bind(memberId)
    .all<DropRow>();

  return c.json({
    drops: results.map((d) => ({
      id: d.id,
      authorId: d.author_id,
      rawTranscript: d.raw_transcript,
      cleanText: d.clean_text,
      sourceLang: d.source_lang,
      englishCanonicalText: d.english_canonical_text,
      kind: d.kind,
      createdAt: d.created_at,
    })),
  });
});

app.post('/api/drops', guardMutation, async (c) => {
  await ensureStarterMembers(c.env.DB);
  const form = await c.req.formData().catch(() => null);
  if (!form) return c.json({ error: 'Expected multipart/form-data.' }, 400);

  const audioCheck = validateAudioUpload(form.get('audio'));
  if (!audioCheck.ok) return c.json({ error: audioCheck.error }, 400);

  const aboutMemberIdRaw = form.get('aboutMemberId') ?? form.get('memberId');
  const aboutMemberId = typeof aboutMemberIdRaw === 'string' ? aboutMemberIdRaw.trim() : '';
  if (!aboutMemberId) {
    return c.json({ error: 'memberId (or aboutMemberId) is required.' }, 400);
  }

  const sourceLang = validateSourceLang(form.get('sourceLang'));
  if (!sourceLang) {
    return c.json({ error: 'Unsupported sourceLang.' }, 400);
  }

  const kindRaw = form.get('kind');
  const kind = typeof kindRaw === 'string' && kindRaw.trim() ? kindRaw.trim().slice(0, 32) : 'note';
  const callSessionRaw = form.get('callSessionId');
  const callSessionId = typeof callSessionRaw === 'string' ? callSessionRaw.trim() : '';

  const member = await c.env.DB.prepare(
    'SELECT id, name, relation, preferred_language, last_called_at FROM members WHERE id = ?',
  )
    .bind(aboutMemberId)
    .first<MemberBase>();
  if (!member) {
    return c.json({ error: 'Member not found.' }, 404);
  }

  if (kind === 'call_capture') {
    const sessionRow = callSessionId
      ? await c.env.DB.prepare('SELECT member_id, status FROM call_sessions WHERE id = ?')
          .bind(callSessionId)
          .first<{ member_id: string; status: string }>()
      : null;
    const sessionCheck = validateCallDropSession({
      kind,
      callSessionId,
      session: sessionRow,
      aboutMemberId,
    });
    if (!sessionCheck.ok) {
      return c.json({ error: sessionCheck.error }, sessionCheck.status);
    }
  }

  const dropData = await transcribeAndTranslateClip(
    c.env.SARVAM_API_KEY,
    audioCheck.file,
    audioCheck.filename,
    sourceLang,
  );
  if (!dropData) {
    return c.json({ error: 'No speech detected in audio clip. Please try again.' }, 422);
  }

  const id = `drop-${crypto.randomUUID()}`;
  const createdAt = Date.now();
  await insertVoiceDrop(c.env.DB, {
    id,
    authorId: 'me',
    aboutMemberId,
    ...dropData,
    kind,
    createdAt,
  });

  if (kind !== 'call_capture') {
    scheduleMemberRefresh(c, member, { whisper: false, radar: true });
  }

  return c.json(
    {
      ok: true,
      drop: {
        id,
        authorId: 'me',
        aboutMemberId,
        ...dropData,
        kind,
        createdAt,
      },
    },
    201,
  );
});

app.post('/api/calls/start', guardMutation, async (c) => {
  await ensureStarterMembers(c.env.DB);
  const body = (await c.req.json().catch(() => null)) as Record<string, unknown> | null;
  if (!body) return c.json({ error: 'Invalid JSON body.' }, 400);

  const parsed = validateCallStartInput(body);
  if (!parsed.ok) return c.json({ error: parsed.error }, 400);

  const member = await c.env.DB.prepare('SELECT id FROM members WHERE id = ?')
    .bind(parsed.memberId)
    .first<{ id: string }>();
  if (!member) {
    return c.json({ error: 'Registered contact not found.' }, 404);
  }

  const id = `call-${crypto.randomUUID()}`;
  const startedAt = Date.now();
  await c.env.DB.prepare(
    `INSERT INTO call_sessions (id, member_id, status, started_at, ended_at)
     VALUES (?, ?, 'active', ?, NULL)`,
  )
    .bind(id, member.id, startedAt)
    .run();

  return c.json(
    {
      ok: true,
      session: {
        id,
        memberId: member.id,
        status: 'active',
        startedAt,
      },
    },
    201,
  );
});

app.post('/api/calls/:sessionId/end', guardMutation, async (c) => {
  const sessionId = c.req.param('sessionId').trim();
  if (!sessionId) return c.json({ error: 'Invalid session ID.' }, 400);

  const session = await c.env.DB.prepare(
    `SELECT cs.id, cs.member_id, cs.status, cs.started_at, m.name, m.relation, m.preferred_language
     FROM call_sessions cs
     JOIN members m ON m.id = cs.member_id
     WHERE cs.id = ?`,
  )
    .bind(sessionId)
    .first<{
      id: string;
      member_id: string;
      status: string;
      started_at: number;
      name: string;
      relation: string;
      preferred_language: string;
    }>();

  if (!session) return c.json({ error: 'Call session not found.' }, 404);

  const contentType = (c.req.header('Content-Type') ?? '').toLowerCase();
  let audioFile: Blob | null = null;
  let audioFilename = 'clip.webm';
  let sourceLang = 'auto';
  let notes = '';

  if (contentType.includes('multipart/form-data')) {
    const form = await c.req.formData().catch(() => null);
    if (!form) return c.json({ error: 'Expected valid multipart/form-data.' }, 400);

    const rawAudio = form.get('audio');
    if (rawAudio !== null) {
      const audioCheck = validateAudioUpload(rawAudio);
      if (!audioCheck.ok) return c.json({ error: audioCheck.error }, 400);
      audioFile = audioCheck.file;
      audioFilename = audioCheck.filename;
    }

    const parsedLang = validateSourceLang(form.get('sourceLang'));
    if (!parsedLang) return c.json({ error: 'Unsupported sourceLang.' }, 400);
    sourceLang = parsedLang;

    const rawNotes = form.get('notes');
    if (typeof rawNotes === 'string') notes = rawNotes.trim().slice(0, 1000);
  } else if (contentType.includes('application/json')) {
    const body = (await c.req.json().catch(() => null)) as { notes?: unknown } | null;
    if (body && typeof body.notes === 'string') {
      notes = body.notes.trim().slice(0, 1000);
    }
  }

  let savedDrop: {
    id: string;
    authorId: string;
    aboutMemberId: string;
    rawTranscript: string;
    cleanText: string;
    sourceLang: string;
    englishCanonicalText: string;
    kind: string;
    createdAt: number;
    usedFallback?: boolean;
  } | null = null;

  const now = Date.now();
  if (audioFile) {
    const dropData = await transcribeAndTranslateClip(
      c.env.SARVAM_API_KEY,
      audioFile,
      audioFilename,
      sourceLang,
    );
    if (!dropData) {
      return c.json({ error: 'No speech detected in debrief audio.' }, 422);
    }
    const id = `drop-${crypto.randomUUID()}`;
    await insertVoiceDrop(c.env.DB, {
      id,
      authorId: 'me',
      aboutMemberId: session.member_id,
      ...dropData,
      kind: 'debrief',
      createdAt: now,
    });
    savedDrop = {
      id,
      authorId: 'me',
      aboutMemberId: session.member_id,
      ...dropData,
      kind: 'debrief',
      createdAt: now,
    };
  } else if (notes) {
    let englishCanonicalText = notes;
    try {
      englishCanonicalText = await translateText(c.env.SARVAM_API_KEY, notes, 'en-IN');
    } catch (err) {
      console.warn('Mayura canonical translation failed for text debrief:', err);
    }
    const detectedLang =
      englishCanonicalText !== notes
        ? normalizeLanguageCode(session.preferred_language)
        : 'en-IN';
    const id = `drop-${crypto.randomUUID()}`;
    await insertVoiceDrop(c.env.DB, {
      id,
      authorId: 'me',
      aboutMemberId: session.member_id,
      rawTranscript: notes,
      cleanText: notes,
      sourceLang: detectedLang,
      englishCanonicalText,
      kind: 'debrief',
      createdAt: now,
    });
    savedDrop = {
      id,
      authorId: 'me',
      aboutMemberId: session.member_id,
      rawTranscript: notes,
      cleanText: notes,
      sourceLang: detectedLang,
      englishCanonicalText,
      kind: 'debrief',
      createdAt: now,
    };
  }

  await c.env.DB.batch([
    c.env.DB.prepare(
      `UPDATE call_sessions SET status = 'ended', ended_at = COALESCE(ended_at, ?) WHERE id = ?`,
    ).bind(now, session.id),
    c.env.DB.prepare('UPDATE members SET last_called_at = ? WHERE id = ?').bind(
      now,
      session.member_id,
    ),
  ]);

  const hasCapturedDrops = savedDrop
    ? true
    : Boolean(
        await c.env.DB.prepare(
          `SELECT id FROM voice_drops WHERE about_member_id = ? AND kind = 'call_capture' AND created_at >= ? LIMIT 1`,
        )
          .bind(session.member_id, session.started_at)
          .first<{ id: string }>(),
      );

  if (hasCapturedDrops) {
    scheduleMemberRefresh(c, {
      id: session.member_id,
      name: session.name,
      relation: session.relation,
      preferred_language: session.preferred_language,
      last_called_at: now,
    });
  }

  return c.json({
    ok: true,
    memberId: session.member_id,
    lastCalledAt: now,
    ...(savedDrop ? { drop: savedDrop } : {}),
  });
});

app.post('/api/members/:id/whisper/refresh', guardMutation, async (c) => {
  const memberId = c.req.param('id');
  const member = await c.env.DB.prepare(
    'SELECT id, name, relation, preferred_language FROM members WHERE id = ?',
  )
    .bind(memberId)
    .first<{ id: string; name: string; relation: string; preferred_language: string }>();

  if (!member) return c.json({ error: 'Member not found.' }, 404);

  const body = (await c.req.json().catch(() => ({}))) as { briefingLang?: string } | null;
  let targetLang = normalizeLanguageCode(member.preferred_language);
  if (body?.briefingLang) {
    if (!isSupportedLanguageCode(body.briefingLang)) {
      return c.json({ error: 'Unsupported briefingLang.' }, 400);
    }
    targetLang = normalizeLanguageCode(body.briefingLang);
  }

  const refreshed = await refreshWhisperForMember(c.env.DB, c.env.SARVAM_API_KEY, member, targetLang);
  if (!refreshed) {
    return c.json({ error: 'Record at least one voice drop for this contact first.' }, 400);
  }

  return c.json({
    ok: true,
    ...refreshed,
  });
});

app.get('/api/members/:id/whisper/audio', guardRead, async (c) => {
  const memberId = c.req.param('id');
  const row = await c.env.DB.prepare('SELECT audio_mp3 FROM whispers WHERE member_id = ?')
    .bind(memberId)
    .first<{ audio_mp3: unknown }>();

  const bytes = row ? toUint8Array(row.audio_mp3) : null;
  if (!bytes || bytes.byteLength === 0) {
    return c.json({ error: 'No whisper audio cached yet.' }, 404);
  }

  return serveMp3WithRange(bytes, c.req.header('Range'));
});

app.post('/api/sparks', guardMutation, async (c) => {
  const body = (await c.req.json().catch(() => null)) as Record<string, unknown> | null;
  if (!body) return c.json({ error: 'Invalid JSON body.' }, 400);

  const parsed = validateSparkCreateInput(body);
  if (!parsed.ok) return c.json({ error: parsed.error }, 400);

  const member = await c.env.DB.prepare(
    'SELECT id, name, relation, preferred_language FROM members WHERE id = ?',
  )
    .bind(parsed.data.memberId)
    .first<{ id: string; name: string; relation: string; preferred_language: string }>();

  if (!member) return c.json({ error: 'Member not found.' }, 404);

  let questionEnglish = parsed.data.customQuestion ?? '';
  if (!questionEnglish) {
    const { results: drops } = await c.env.DB.prepare(
      `SELECT clean_text, english_canonical_text
       FROM voice_drops
       WHERE about_member_id = ?
       ORDER BY created_at DESC
       LIMIT 5`,
    )
      .bind(member.id)
      .all<{ clean_text: string; english_canonical_text: string }>();

    questionEnglish = await generateSparkQuestion(c.env.SARVAM_API_KEY, {
      memberName: member.name,
      relation: member.relation,
      drops: drops.map((d) => ({
        cleanText: d.clean_text,
        englishCanonicalText: d.english_canonical_text,
      })),
    });
  }

  const targetLang = normalizeLanguageCode(member.preferred_language);
  const questionNative =
    targetLang === 'en-IN'
      ? questionEnglish
      : await translateText(c.env.SARVAM_API_KEY, questionEnglish, targetLang);

  const questionAudio = await synthesizeWhisperMp3(c.env.SARVAM_API_KEY, questionNative, targetLang);
  const id = `spark-${crypto.randomUUID()}`;
  const token = crypto.randomUUID();
  const createdAt = Date.now();

  await c.env.DB.prepare(
    `INSERT INTO sparks (id, member_id, token, question_native, question_english, question_audio, status, reply_drop_id, created_at)
     VALUES (?, ?, ?, ?, ?, ?, 'pending', NULL, ?)`,
  )
    .bind(id, member.id, token, questionNative, questionEnglish, questionAudio, createdAt)
    .run();

  return c.json(
    {
      ok: true,
      token,
      sparkPath: `/spark/${token}`,
      questionNative,
      questionEnglish,
    },
    201,
  );
});

app.get('/api/sparks/:token', rateLimitByIp(sparkReadBuckets, 60), async (c) => {
  const token = c.req.param('token');
  if (!isValidSparkToken(token)) return c.json({ error: 'Spark not found.' }, 404);

  const row = await c.env.DB.prepare(
    `SELECT s.question_native, s.question_english, s.status, m.name AS member_name, m.preferred_language AS language
     FROM sparks s
     JOIN members m ON m.id = s.member_id
     WHERE s.token = ?`,
  )
    .bind(token)
    .first<{
      question_native: string;
      question_english: string;
      status: string;
      member_name: string;
      language: string;
    }>();

  if (!row) return c.json({ error: 'Spark not found.' }, 404);

  return c.json({
    memberName: row.member_name,
    language: row.language,
    questionNative: row.question_native,
    questionEnglish: row.question_english,
    status: row.status,
  });
});

app.get('/api/sparks/:token/audio', rateLimitByIp(sparkReadBuckets, 60), async (c) => {
  const token = c.req.param('token');
  if (!isValidSparkToken(token)) return c.json({ error: 'Spark audio not found.' }, 404);

  const row = await c.env.DB.prepare('SELECT question_audio FROM sparks WHERE token = ?')
    .bind(token)
    .first<{ question_audio: unknown }>();

  const bytes = row ? toUint8Array(row.question_audio) : null;
  if (!bytes || bytes.byteLength === 0) {
    return c.json({ error: 'Spark audio not found.' }, 404);
  }

  return serveMp3WithRange(bytes, c.req.header('Range'));
});

app.post('/api/sparks/:token/reply', rateLimitByIp(sparkReplyBuckets, 5), async (c) => {
  const token = c.req.param('token');
  if (!isValidSparkToken(token)) return c.json({ error: 'Spark not found.' }, 404);

  const spark = await c.env.DB.prepare(
    `SELECT s.id, s.member_id, s.status, m.name, m.relation, m.preferred_language, m.last_called_at
     FROM sparks s
     JOIN members m ON m.id = s.member_id
     WHERE s.token = ?`,
  )
    .bind(token)
    .first<{
      id: string;
      member_id: string;
      status: string;
      name: string;
      relation: string;
      preferred_language: string;
      last_called_at: number | null;
    }>();

  if (!spark) return c.json({ error: 'Spark not found.' }, 404);
  if (spark.status !== 'pending') {
    return c.json({ error: 'This Chai Spark has already been answered.' }, 409);
  }

  const form = await c.req.formData().catch(() => null);
  if (!form) return c.json({ error: 'Expected multipart/form-data.' }, 400);

  const audioCheck = validateAudioUpload(form.get('audio'));
  if (!audioCheck.ok) return c.json({ error: audioCheck.error }, 400);

  const dropData = await transcribeAndTranslateClip(
    c.env.SARVAM_API_KEY,
    audioCheck.file,
    audioCheck.filename,
    spark.preferred_language,
  );
  if (!dropData) {
    return c.json({ error: 'No speech detected in reply. Please try speaking again.' }, 422);
  }

  const dropId = `drop-${crypto.randomUUID()}`;
  const createdAt = Date.now();

  const lockResult = await c.env.DB.prepare(
    "UPDATE sparks SET status = 'answered', reply_drop_id = ? WHERE id = ? AND status = 'pending'",
  )
    .bind(dropId, spark.id)
    .run();

  if ((lockResult.meta?.changes ?? 0) === 0) {
    return c.json({ error: 'This Chai Spark has already been answered.' }, 409);
  }

  await insertVoiceDrop(c.env.DB, {
    id: dropId,
    authorId: spark.member_id,
    aboutMemberId: spark.member_id,
    ...dropData,
    kind: 'chai_spark',
    createdAt,
  });

  scheduleMemberRefresh(c, {
    id: spark.member_id,
    name: spark.name,
    relation: spark.relation,
    preferred_language: spark.preferred_language,
    last_called_at: spark.last_called_at,
  });

  return c.json(
    {
      ok: true,
      status: 'answered',
      drop: {
        id: dropId,
        rawTranscript: dropData.rawTranscript,
        cleanText: dropData.cleanText,
        sourceLang: dropData.sourceLang,
        englishCanonicalText: dropData.englishCanonicalText,
        createdAt,
      },
    },
    201,
  );
});

app.post('/api/members/:id/radar/refresh', guardMutation, async (c) => {
  const memberId = c.req.param('id');
  const member = await c.env.DB.prepare(
    'SELECT id, name, relation, preferred_language, last_called_at FROM members WHERE id = ?',
  )
    .bind(memberId)
    .first<MemberBase>();

  if (!member) return c.json({ error: 'Member not found.' }, 404);

  const careState = await refreshRadarForMember(c.env.DB, c.env.SARVAM_API_KEY, member);
  if (!careState) {
    return c.json({ error: 'Record at least one voice drop for this contact first.' }, 400);
  }

  return c.json({ ok: true, careState });
});

app.post('/api/members/:id/promises/resolve', guardMutation, async (c) => {
  const memberId = c.req.param('id');
  const body = (await c.req.json().catch(() => null)) as Record<string, unknown> | null;
  if (!body) return c.json({ error: 'Invalid JSON body.' }, 400);

  const parsed = validateResolvePromiseInput(body);
  if (!parsed.ok) return c.json({ error: parsed.error }, 400);

  const member = await c.env.DB.prepare(
    'SELECT id, name, relation, preferred_language, last_called_at FROM members WHERE id = ?',
  )
    .bind(memberId)
    .first<MemberBase>();
  if (!member) return c.json({ error: 'Member not found.' }, 404);

  const existing = await c.env.DB.prepare(
    `SELECT quoted_health_raw, quoted_health_english, pending_promises_json, emotional_tone, urgency_choice, call_now_prob
     FROM care_states WHERE member_id = ?`,
  )
    .bind(memberId)
    .first<{
      quoted_health_raw: string | null;
      quoted_health_english: string | null;
      pending_promises_json: string;
      emotional_tone: number | null;
      urgency_choice: string | null;
      call_now_prob: number | null;
    }>();

  if (!existing) return c.json({ error: 'No pending promises found.' }, 400);

  const currentList = parseJsonSafely<string[]>(existing.pending_promises_json) ?? [];
  let nextPromises: string[];
  if (parsed.index !== undefined) {
    if (parsed.index >= currentList.length) {
      return c.json({ error: 'Promise index out of range.' }, 400);
    }
    nextPromises = currentList.filter((_, idx) => idx !== parsed.index);
  } else {
    const target = (parsed.promise ?? '').toLowerCase();
    const foundIdx = currentList.findIndex((p) => p.trim().toLowerCase() === target);
    if (foundIdx < 0) return c.json({ error: 'Promise not found.' }, 400);
    nextPromises = currentList.filter((_, idx) => idx !== foundIdx);
  }

  let emotionalTone = existing.emotional_tone ?? 2;
  let urgencyChoice: UrgencyChoice =
    existing.urgency_choice === 'today' ||
    existing.urgency_choice === 'this_week' ||
    existing.urgency_choice === 'can_wait'
      ? (existing.urgency_choice as UrgencyChoice)
      : 'this_week';
  let callNowProb = existing.call_now_prob ?? 0.5;

  const { results: drops } = await c.env.DB.prepare(
    `SELECT clean_text, english_canonical_text
     FROM voice_drops WHERE about_member_id = ? ORDER BY created_at DESC LIMIT 6`,
  )
    .bind(memberId)
    .all<{ clean_text: string; english_canonical_text: string }>();

  const now = Date.now();
  try {
    const scores = await scoreCareRadarWithPrism(c.env.SARVAM_API_KEY, {
      member: { name: member.name, relation: member.relation },
      daysSinceLastCall: daysSinceLastCall(member.last_called_at, now),
      noteCount: drops.length,
      recentNotesEnglish: drops.map((d) => d.english_canonical_text || d.clean_text),
      hasHealthMention: Boolean(existing.quoted_health_raw),
      healthMentionEnglish: existing.quoted_health_english,
      pendingPromises: nextPromises,
    });
    emotionalTone = scores.emotionalTone;
    urgencyChoice = scores.urgencyChoice;
    callNowProb = scores.callNowProb;
  } catch (err) {
    console.warn('Prism re-score on promise resolve failed, keeping prior scores:', err);
  }

  await c.env.DB.prepare(
    `UPDATE care_states
     SET pending_promises_json = ?, emotional_tone = ?, urgency_choice = ?, call_now_prob = ?, updated_at = ?
     WHERE member_id = ?`,
  )
    .bind(JSON.stringify(nextPromises), emotionalTone, urgencyChoice, callNowProb, now, memberId)
    .run();

  return c.json({
    ok: true,
    careState: {
      quotedHealthRaw: existing.quoted_health_raw,
      quotedHealthEnglish: existing.quoted_health_english,
      pendingPromises: nextPromises,
      emotionalTone,
      urgencyChoice,
      callNowProb,
      updatedAt: now,
    },
  });
});

app.get('/api/adda/latest', guardRead, async (c) => {
  const row = await c.env.DB.prepare(
    'SELECT id, target_lang, title, segments_json, created_at FROM adda_episodes ORDER BY created_at DESC LIMIT 1',
  ).first<{
    id: string;
    target_lang: string;
    title: string;
    segments_json: string;
    created_at: number;
  }>();

  if (!row) return c.json({ episode: null });

  const drafts = parseJsonSafely<AddaSegmentDraft[]>(row.segments_json) ?? [];
  const { results: prepared } = await c.env.DB.prepare(
    `SELECT idx, text_native, CASE WHEN audio_mp3 IS NOT NULL THEN 1 ELSE 0 END AS has_audio
     FROM adda_segments WHERE episode_id = ? ORDER BY idx ASC`,
  )
    .bind(row.id)
    .all<{ idx: number; text_native: string; has_audio: number }>();

  const preparedMap = new Map(prepared.map((p) => [p.idx, p]));
  const segments = drafts.map((seg, idx) => {
    const prep = preparedMap.get(idx);
    return {
      idx,
      speakerLabel: seg.speakerLabel,
      memberName: seg.memberName,
      textEnglish: seg.textEnglish,
      textNative: prep?.text_native ?? null,
      hasAudio: Boolean(prep?.has_audio),
    };
  });

  return c.json({
    episode: {
      id: row.id,
      targetLang: row.target_lang,
      title: row.title,
      createdAt: row.created_at,
      segments,
    },
  });
});

app.post('/api/adda/generate', guardMutation, async (c) => {
  const body = (await c.req.json().catch(() => ({}))) as Record<string, unknown> | null;
  const parsed = validateAddaGenerateInput(body);
  if (!parsed.ok) return c.json({ error: parsed.error }, 400);

  const { results: notes } = await c.env.DB.prepare(
    `SELECT vd.english_canonical_text, vd.kind, m.name AS member_name, m.relation
     FROM voice_drops vd
     JOIN members m ON m.id = vd.about_member_id
     ORDER BY vd.created_at DESC
     LIMIT 12`,
  ).all<{
    english_canonical_text: string;
    kind: string;
    member_name: string;
    relation: string;
  }>();

  if (notes.length === 0) {
    return c.json({ error: 'Record a voice drop or load Demo Family first.' }, 400);
  }

  const script = await generateAddaEpisodeScript(
    c.env.SARVAM_API_KEY,
    notes.map((n) => ({
      memberName: n.member_name,
      relation: n.relation,
      englishCanonicalText: n.english_canonical_text,
      kind: n.kind,
    })),
  );

  const id = `adda-${crypto.randomUUID()}`;
  const createdAt = Date.now();
  await c.env.DB.prepare(
    'INSERT INTO adda_episodes (id, target_lang, title, segments_json, created_at) VALUES (?, ?, ?, ?, ?)',
  )
    .bind(id, parsed.targetLang, script.title, JSON.stringify(script.segments), createdAt)
    .run();

  return c.json(
    {
      ok: true,
      episode: {
        id,
        targetLang: parsed.targetLang,
        title: script.title,
        createdAt,
        segments: script.segments.map((seg, idx) => ({
          idx,
          ...seg,
          textNative: null,
          hasAudio: false,
        })),
      },
    },
    201,
  );
});

app.post('/api/adda/:episodeId/segment/:idx/prepare', guardMutation, async (c) => {
  const episodeId = c.req.param('episodeId').trim();
  const rawIdx = c.req.param('idx').trim();

  const episode = await c.env.DB.prepare(
    'SELECT id, target_lang, segments_json FROM adda_episodes WHERE id = ?',
  )
    .bind(episodeId)
    .first<{ id: string; target_lang: string; segments_json: string }>();

  if (!episode) return c.json({ error: 'Adda episode not found.' }, 404);

  const segments = parseJsonSafely<AddaSegmentDraft[]>(episode.segments_json) ?? [];
  const idx = parseSegmentIndex(rawIdx, segments.length);
  if (idx === null) return c.json({ error: 'Invalid segment index.' }, 400);

  const existing = await c.env.DB.prepare(
    `SELECT text_native, CASE WHEN audio_mp3 IS NOT NULL THEN 1 ELSE 0 END AS has_audio
     FROM adda_segments WHERE episode_id = ? AND idx = ?`,
  )
    .bind(episodeId, idx)
    .first<{ text_native: string; has_audio: number }>();

  if (existing && existing.has_audio) {
    return c.json({ ok: true, idx, textNative: existing.text_native, cached: true });
  }

  const seg = segments[idx];
  const targetLang = normalizeLanguageCode(episode.target_lang);
  const textNative =
    targetLang === 'en-IN'
      ? seg.textEnglish
      : await translateText(c.env.SARVAM_API_KEY, seg.textEnglish, targetLang);

  const audioMp3 = await synthesizeWhisperMp3(c.env.SARVAM_API_KEY, textNative, targetLang);
  const updatedAt = Date.now();

  await c.env.DB.prepare(
    `INSERT INTO adda_segments (episode_id, idx, text_native, audio_mp3, updated_at)
     VALUES (?, ?, ?, ?, ?)
     ON CONFLICT(episode_id, idx) DO UPDATE SET
       text_native = excluded.text_native,
       audio_mp3 = excluded.audio_mp3,
       updated_at = excluded.updated_at`,
  )
    .bind(episodeId, idx, textNative, audioMp3, updatedAt)
    .run();

  return c.json({ ok: true, idx, textNative, cached: false });
});

app.get('/api/adda/:episodeId/segment/:idx/audio', guardRead, async (c) => {
  const episodeId = c.req.param('episodeId').trim();
  const rawIdx = c.req.param('idx').trim();
  if (!/^\d+$/.test(rawIdx)) return c.json({ error: 'Invalid segment index.' }, 400);
  const idx = Number(rawIdx);

  const row = await c.env.DB.prepare(
    'SELECT audio_mp3 FROM adda_segments WHERE episode_id = ? AND idx = ?',
  )
    .bind(episodeId, idx)
    .first<{ audio_mp3: unknown }>();

  const bytes = row ? toUint8Array(row.audio_mp3) : null;
  if (!bytes || bytes.byteLength === 0) {
    return c.json({ error: 'Segment audio not prepared yet.' }, 404);
  }

  return serveMp3WithRange(bytes, c.req.header('Range'));
});

app.onError((err, c) => {
  console.error('API error:', err);
  return c.json({ error: err.message || 'Internal server error' }, 500);
});

export default app;

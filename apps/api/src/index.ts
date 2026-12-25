import { Hono, type MiddlewareHandler } from 'hono';
import { cors } from 'hono/cors';
import { daysSinceLastCall, isSupportedLanguageCode, normalizeLanguageCode } from '@khaana/shared';
import {
  dictateOrTranscribe,
  generateWhisperScript,
  synthesizeWhisperMp3,
  translateText,
} from './lib/sarvam.ts';
import {
  checkRateLimit,
  parseByteRange,
  type RateBucketEntry,
  validateAudioUpload,
  validateMemberInput,
  validateSourceLang,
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
}

// shortcut: per-isolate in-memory fixed-window limiter resets on cold start; add Cloudflare WAF rate-limiting rule in prod
const rateBuckets = new Map<string, RateBucketEntry>();
const RATE_LIMIT_MAX = 25;
const RATE_LIMIT_WINDOW_MS = 60_000;

function isAllowedOrigin(origin: string, allowedList?: string): boolean {
  if (!origin) return true;
  if (/^https?:\/\/(localhost|127\.0\.0\.1)(:\d+)?$/i.test(origin)) return true;
  if (/^https:\/\/([a-z0-9-]+\.)?pages\.dev$/i.test(origin)) return true;
  if (!allowedList) return false;
  const extras = allowedList.split(',').map((s) => s.trim()).filter(Boolean);
  return extras.includes(origin);
}

const guardMutation: MiddlewareHandler<{ Bindings: Env }> = async (c, next) => {
  const expected = (c.env.APP_PASSCODE ?? '').trim();
  if (expected.length > 0) {
    const provided = (c.req.header('X-App-Passcode') ?? '').trim();
    if (provided !== expected) {
      return c.json({ error: 'Invalid or missing app passcode.' }, 401);
    }
  }

  const ip =
    c.req.header('cf-connecting-ip') ??
    c.req.header('x-forwarded-for')?.split(',')[0]?.trim() ??
    'local';
  const rate = checkRateLimit(rateBuckets, ip, RATE_LIMIT_MAX, RATE_LIMIT_WINDOW_MS);
  if (!rate.allowed) {
    c.header('Retry-After', String(rate.retryAfterSec));
    return c.json({ error: 'Too many requests. Please wait a moment.' }, 429);
  }

  await next();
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
  };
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

app.get('/api/members', async (c) => {
  await ensureStarterMembers(c.env.DB);
  const { results } = await c.env.DB.prepare(
    `SELECT
       m.id, m.circle_id, m.name, m.relation, m.phone_number, m.preferred_language,
       m.last_called_at, m.created_at,
       w.whisper_text,
       CASE WHEN w.audio_mp3 IS NOT NULL THEN 1 ELSE 0 END AS has_whisper,
       w.updated_at AS whisper_updated_at
     FROM members m
     LEFT JOIN whispers w ON w.member_id = m.id
     ORDER BY m.created_at ASC`,
  ).all<MemberRow>();

  return c.json({ members: results.map(serializeMember) });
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
      },
    },
    201,
  );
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

  const member = await c.env.DB.prepare('SELECT id FROM members WHERE id = ?')
    .bind(aboutMemberId)
    .first<{ id: string }>();
  if (!member) {
    return c.json({ error: 'Member not found.' }, 404);
  }

  const stt = await dictateOrTranscribe(
    c.env.SARVAM_API_KEY,
    audioCheck.file,
    audioCheck.filename,
    sourceLang,
  );
  if (!stt.cleanText) {
    return c.json({ error: 'No speech detected in audio clip. Please try again.' }, 422);
  }

  let englishCanonicalText = stt.cleanText;
  if (stt.sourceLang !== 'en-IN') {
    try {
      englishCanonicalText = await translateText(c.env.SARVAM_API_KEY, stt.cleanText, 'en-IN');
    } catch (err) {
      console.warn('Mayura canonical translation failed, keeping cleanText:', err);
    }
  }

  const id = `drop-${crypto.randomUUID()}`;
  const createdAt = Date.now();
  await c.env.DB.prepare(
    `INSERT INTO voice_drops
     (id, author_id, about_member_id, raw_transcript, clean_text, source_lang, english_canonical_text, kind, created_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
  )
    .bind(
      id,
      'me',
      aboutMemberId,
      stt.rawTranscript,
      stt.cleanText,
      stt.sourceLang,
      englishCanonicalText,
      kind,
      createdAt,
    )
    .run();

  return c.json(
    {
      ok: true,
      drop: {
        id,
        authorId: 'me',
        aboutMemberId,
        rawTranscript: stt.rawTranscript,
        cleanText: stt.cleanText,
        sourceLang: stt.sourceLang,
        englishCanonicalText,
        kind,
        createdAt,
        usedFallback: stt.usedFallback,
      },
    },
    201,
  );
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

  const { results: drops } = await c.env.DB.prepare(
    `SELECT clean_text, english_canonical_text
     FROM voice_drops
     WHERE about_member_id = ?
     ORDER BY created_at DESC
     LIMIT 5`,
  )
    .bind(memberId)
    .all<{ clean_text: string; english_canonical_text: string }>();

  if (drops.length === 0) {
    return c.json({ error: 'Record at least one voice drop for this contact first.' }, 400);
  }

  const englishScript = await generateWhisperScript(c.env.SARVAM_API_KEY, {
    memberName: member.name,
    relation: member.relation,
    drops: drops.map((d) => ({
      cleanText: d.clean_text,
      englishCanonicalText: d.english_canonical_text,
    })),
  });

  const whisperText =
    targetLang === 'en-IN'
      ? englishScript
      : await translateText(c.env.SARVAM_API_KEY, englishScript, targetLang);

  const audioMp3 = await synthesizeWhisperMp3(c.env.SARVAM_API_KEY, whisperText, targetLang);
  const updatedAt = Date.now();

  await c.env.DB.prepare(
    `INSERT INTO whispers (member_id, whisper_text, audio_mp3, updated_at)
     VALUES (?, ?, ?, ?)
     ON CONFLICT(member_id) DO UPDATE SET
       whisper_text = excluded.whisper_text,
       audio_mp3 = excluded.audio_mp3,
       updated_at = excluded.updated_at`,
  )
    .bind(memberId, whisperText, audioMp3, updatedAt)
    .run();

  return c.json({
    ok: true,
    whisperText,
    languageCode: targetLang,
    updatedAt,
  });
});

app.get('/api/members/:id/whisper/audio', async (c) => {
  const memberId = c.req.param('id');
  const row = await c.env.DB.prepare('SELECT audio_mp3 FROM whispers WHERE member_id = ?')
    .bind(memberId)
    .first<{ audio_mp3: unknown }>();

  if (!row || row.audio_mp3 == null) {
    return c.json({ error: 'No whisper audio cached yet.' }, 404);
  }

  const raw = row.audio_mp3;
  const bytes =
    raw instanceof Uint8Array
      ? raw
      : raw instanceof ArrayBuffer
        ? new Uint8Array(raw)
        : Array.isArray(raw)
          ? new Uint8Array(raw)
          : null;

  if (!bytes || bytes.byteLength === 0) {
    return c.json({ error: 'Cached whisper audio is empty.' }, 404);
  }

  const rangeHeader = c.req.header('Range');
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
});

app.onError((err, c) => {
  console.error('API error:', err);
  return c.json({ error: err.message || 'Internal server error' }, 500);
});

export default app;

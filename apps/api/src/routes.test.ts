import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { DatabaseSync } from 'node:sqlite';
import app, { type Env } from './index.ts';

function createD1FromSqlite(): D1Database {
  const sqlite = new DatabaseSync(':memory:');
  const schema = fs.readFileSync(new URL('../schema.sql', import.meta.url), 'utf8');
  sqlite.exec(schema);

  const makeBound = (sql: string, params: unknown[]) => ({
    async first<T = Record<string, unknown>>(col?: string): Promise<T | null> {
      const row = sqlite.prepare(sql).get(...(params as [])) as
        | Record<string, unknown>
        | undefined;
      if (!row) return null;
      if (col) return (row[col] as T) ?? null;
      return row as T;
    },
    async all<T = Record<string, unknown>>() {
      const results = sqlite.prepare(sql).all(...(params as [])) as T[];
      return { results, success: true, meta: {} };
    },
    async run() {
      const info = sqlite.prepare(sql).run(...(params as []));
      return {
        results: [],
        success: true,
        meta: { changes: Number(info.changes ?? 0) },
      };
    },
    _execSync() {
      const info = sqlite.prepare(sql).run(...(params as []));
      return {
        results: [],
        success: true,
        meta: { changes: Number(info.changes ?? 0) },
      };
    },
  });

  const db = {
    prepare(sql: string) {
      return {
        bind(...params: unknown[]) {
          return makeBound(sql, params);
        },
        first<T = Record<string, unknown>>(col?: string) {
          return makeBound(sql, []).first<T>(col);
        },
        all<T = Record<string, unknown>>() {
          return makeBound(sql, []).all<T>();
        },
        run() {
          return makeBound(sql, []).run();
        },
      };
    },
    async batch(stmts: Array<{ _execSync?: () => unknown; run: () => Promise<unknown> }>) {
      const results = [];
      sqlite.exec('BEGIN');
      try {
        for (const stmt of stmts) {
          results.push(stmt._execSync ? stmt._execSync() : await stmt.run());
        }
        sqlite.exec('COMMIT');
      } catch (err) {
        sqlite.exec('ROLLBACK');
        throw err;
      }
      return results;
    },
  };

  return db as unknown as D1Database;
}

function makeEnv(overrides: Partial<Env> = {}): Env {
  return {
    DB: createD1FromSqlite(),
    SARVAM_API_KEY: '',
    ...overrides,
  };
}

test('CORS preflight allows PATCH and DELETE from Pages origin', async () => {
  const env = makeEnv();
  const res = await app.request(
    'http://localhost/api/members/member-maa',
    {
      method: 'OPTIONS',
      headers: {
        Origin: 'https://khaana-khaya.pages.dev',
        'Access-Control-Request-Method': 'PATCH',
      },
    },
    env,
  );
  assert.equal(res.status, 204);
  assert.equal(res.headers.get('access-control-allow-origin'), 'https://khaana-khaya.pages.dev');
  const allowMethods = res.headers.get('access-control-allow-methods') ?? '';
  assert.match(allowMethods, /\bPATCH\b/);
  assert.match(allowMethods, /\bDELETE\b/);
});

test('PATCH /api/members/:id validates input, isolates circles, and updates contact details', async () => {
  const env = makeEnv();
  await app.request('http://localhost/api/members', {}, env);

  const badRes = await app.request(
    'http://localhost/api/members/member-maa',
    {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ name: '', relation: 'Mother', phoneNumber: '+9198', preferredLanguage: 'hi-IN' }),
    },
    env,
  );
  assert.equal(badRes.status, 400);

  const missingRes = await app.request(
    'http://localhost/api/members/member-does-not-exist',
    {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        name: 'Maa Ji',
        relation: 'Mother',
        phoneNumber: '+919820000099',
        preferredLanguage: 'mr-IN',
      }),
    },
    env,
  );
  assert.equal(missingRes.status, 404);

  const okRes = await app.request(
    'http://localhost/api/members/member-maa',
    {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        name: 'Aai',
        relation: 'Mother',
        phoneNumber: '+919820000099',
        preferredLanguage: 'or-IN',
      }),
    },
    env,
  );
  assert.equal(okRes.status, 200);
  const okBody = (await okRes.json()) as { ok: boolean; member: { name: string; preferredLanguage: string; phoneNumber: string } };
  assert.equal(okBody.ok, true);
  assert.equal(okBody.member.name, 'Aai');
  assert.equal(okBody.member.phoneNumber, '+919820000099');
  assert.equal(okBody.member.preferredLanguage, 'od-IN');
});

test('POST /api/calls/:sessionId/end is idempotent on already-ended sessions (H2)', async () => {
  const env = makeEnv();
  await app.request('http://localhost/api/members', {}, env);

  const startRes = await app.request(
    'http://localhost/api/calls/start',
    {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ memberId: 'member-maa' }),
    },
    env,
  );
  assert.equal(startRes.status, 201);
  const { session } = (await startRes.json()) as { session: { id: string } };

  const end1 = await app.request(
    `http://localhost/api/calls/${encodeURIComponent(session.id)}/end`,
    { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: '{}' },
    env,
  );
  assert.equal(end1.status, 200);
  const body1 = (await end1.json()) as { alreadyEnded?: boolean; lastCalledAt: number };
  assert.equal(body1.alreadyEnded, undefined);

  const end2 = await app.request(
    `http://localhost/api/calls/${encodeURIComponent(session.id)}/end`,
    { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: '{}' },
    env,
  );
  assert.equal(end2.status, 200);
  const body2 = (await end2.json()) as {
    ok: boolean;
    alreadyEnded?: boolean;
    memberId: string;
    lastCalledAt: number;
    clearedCount: number;
    cueLimitBlocked: boolean;
  };
  assert.equal(body2.ok, true);
  assert.equal(body2.alreadyEnded, true);
  assert.equal(body2.memberId, 'member-maa');
  assert.equal(body2.lastCalledAt, body1.lastCalledAt);
  assert.equal(body2.clearedCount, 0);
  assert.equal(body2.cueLimitBlocked, false);
});

test('DELETE /api/drops/:id clears stale whispers and care_states when 0 drops remain (M1)', async () => {
  const env = makeEnv();
  await app.request('http://localhost/api/demo/seed', { method: 'POST' }, env);

  // Dadi starts seeded with drops, whisper_text, and care_state.
  const membersBeforeRes = await app.request('http://localhost/api/members', {}, env);
  const membersBefore = (await membersBeforeRes.json()) as {
    members: Array<{ id: string; whisperText: string | null; careState: unknown | null }>;
  };
  const dadiBefore = membersBefore.members.find((m) => m.id === 'member-dadi');
  assert.ok(dadiBefore?.whisperText);
  assert.ok(dadiBefore?.careState);

  const dropsRes = await app.request('http://localhost/api/members/member-dadi/drops', {}, env);
  const { drops } = (await dropsRes.json()) as { drops: Array<{ id: string }> };
  assert.ok(drops.length >= 1);

  for (const drop of drops) {
    const del = await app.request(`http://localhost/api/drops/${encodeURIComponent(drop.id)}`, {
      method: 'DELETE',
    }, env);
    assert.equal(del.status, 200);
  }

  const membersAfterRes = await app.request('http://localhost/api/members', {}, env);
  const membersAfter = (await membersAfterRes.json()) as {
    members: Array<{ id: string; hasWhisper: boolean; whisperText: string | null; careState: unknown | null }>;
  };
  const dadiAfter = membersAfter.members.find((m) => m.id === 'member-dadi');
  assert.equal(dadiAfter?.hasWhisper, false);
  assert.equal(dadiAfter?.whisperText, null);
  assert.equal(dadiAfter?.careState, null);
});

test('Guest /api/join/:token routes strictly isolate group Adda episodes from circle-wide episodes (H4)', async () => {
  const env = makeEnv();
  const groupsRes = await app.request('http://localhost/api/groups', {}, env);
  const { groups } = (await groupsRes.json()) as {
    groups: Array<{ id: string; joinToken: string; groupType: string }>;
  };
  const familyGroup = groups.find((g) => g.groupType === 'family')!;
  const now = Date.now();

  // Insert a circle-wide episode (group_id IS NULL) and verify guest route hides & blocks it.
  await env.DB.prepare(
    'INSERT INTO adda_episodes (id, circle_id, group_id, target_lang, title, segments_json, created_at) VALUES (?, ?, NULL, ?, ?, ?, ?)',
  )
    .bind(
      'ep-circle-private',
      'default',
      'hi-IN',
      'Private Circle Notes',
      JSON.stringify([{ speakerLabel: 'Host', memberName: 'Maa', textEnglish: 'Private note' }]),
      now,
    )
    .run();
  await env.DB.prepare(
    'INSERT INTO adda_segments (episode_id, idx, text_native, audio_mp3, updated_at) VALUES (?, 0, ?, ?, ?)',
  )
    .bind('ep-circle-private', 'Private', new Uint8Array([1, 2, 3]), now)
    .run();

  const joinRes1 = await app.request(`http://localhost/api/join/${familyGroup.joinToken}`, {}, env);
  assert.equal(joinRes1.status, 200);
  const joinData1 = (await joinRes1.json()) as { latestEpisode: unknown };
  assert.equal(joinData1.latestEpisode, null);

  const prepBlocked = await app.request(
    `http://localhost/api/join/${familyGroup.joinToken}/adda/ep-circle-private/0/prepare`,
    { method: 'POST' },
    env,
  );
  assert.equal(prepBlocked.status, 404);

  const audioBlocked = await app.request(
    `http://localhost/api/join/${familyGroup.joinToken}/adda/audio/ep-circle-private/0`,
    {},
    env,
  );
  assert.equal(audioBlocked.status, 404);

  // Now insert a group-scoped episode for familyGroup.id and verify guest sees and plays ONLY it.
  await env.DB.prepare(
    'INSERT INTO adda_episodes (id, circle_id, group_id, target_lang, title, segments_json, created_at) VALUES (?, ?, ?, ?, ?, ?, ?)',
  )
    .bind(
      'ep-group-public',
      'default',
      familyGroup.id,
      'hi-IN',
      'Family Sunday Adda',
      JSON.stringify([{ speakerLabel: 'Host', memberName: 'Buaji', textEnglish: 'Group hello' }]),
      now + 10,
    )
    .run();
  await env.DB.prepare(
    'INSERT INTO adda_segments (episode_id, idx, text_native, audio_mp3, updated_at) VALUES (?, 0, ?, ?, ?)',
  )
    .bind('ep-group-public', 'Group hello', new Uint8Array([9, 8, 7]), now + 10)
    .run();

  const joinRes2 = await app.request(`http://localhost/api/join/${familyGroup.joinToken}`, {}, env);
  const joinData2 = (await joinRes2.json()) as { latestEpisode: { id: string } | null };
  assert.equal(joinData2.latestEpisode?.id, 'ep-group-public');

  const groupAudioRes = await app.request(
    `http://localhost/api/join/${familyGroup.joinToken}/adda/audio/ep-group-public/0`,
    {},
    env,
  );
  assert.equal(groupAudioRes.status, 200);
});

test('Deleting all demo starter members does not resurrect starters on subsequent reads (L1)', async () => {
  const env = makeEnv();
  const initialRes = await app.request('http://localhost/api/members', {}, env);
  const initial = (await initialRes.json()) as { members: Array<{ id: string }> };
  assert.equal(initial.members.length, 3);

  for (const m of initial.members) {
    const del = await app.request(`http://localhost/api/members/${m.id}`, { method: 'DELETE' }, env);
    assert.equal(del.status, 200);
  }

  const afterRes = await app.request('http://localhost/api/members', {}, env);
  const after = (await afterRes.json()) as { members: Array<{ id: string }> };
  assert.equal(after.members.length, 0);
});

test('Unexpected internal DB errors return generic 500 without leaking raw exception messages (L2)', async () => {
  const brokenDb = {
    prepare() {
      throw new Error('SQLITE_CONSTRAINT_SECRET_SCHEMA_DETAIL');
    },
  } as unknown as D1Database;

  const res = await app.request('http://localhost/api/health', {}, makeEnv({ DB: brokenDb }));
  assert.equal(res.status, 500);
  const body = (await res.json()) as { error: string };
  assert.equal(body.error, 'Internal server error. Please try again.');
  assert.equal(body.error.includes('SQLITE'), false);
});

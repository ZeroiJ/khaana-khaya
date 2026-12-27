# Changelog

## [0.4.0] - 2026-12-26 (Day 3–4 Feature Freeze — Sarvam Prism Care Radar & Sunday Adda)

### Added & Changed
- **Schema & Migration (`apps/api/schema.sql`, `apps/api/migrations/0004_radar_and_adda.sql`):**
  - Added `adda_episodes` and `adda_segments` tables for per-segment cached weekly audio digests.
- **Sarvam Prism Care Radar (`apps/api/src/lib/sarvam.ts`, `apps/api/src/lib/validation.ts`, `apps/api/src/index.ts`):**
  - Added `extractCareInsights` (`sarvam-105b-conversations`) with strict `verifyQuotedHealthRaw` grounding so health quotes come verbatim from actual transcripts and never hallucinate or diagnose.
  - Added `scoreCareRadarWithPrism` (`POST /v2/systemone`, `model: "sarvam-prism"`) with English canonical state + TypeScript `daysSinceLastCall` (`call_now` `noul`, `urgency` `choice`, `emotional_tone` `score`).
  - Added `POST /api/members/:id/radar/refresh`, `POST /api/members/:id/promises/resolve`, background `scheduleMemberRefresh` (`waitUntil`), `careState` join on `GET /api/members` (sorted by urgency), and seeded `care_states` inside `POST /api/demo/seed`.
- **Sunday Adda Weekly Recap (`apps/api/src/index.ts`, `apps/web/src/components/AddaPanel.tsx`):**
  - Added `generateAddaEpisodeScript`, `GET /api/adda/latest`, `POST /api/adda/generate`, `POST /api/adda/:episodeId/segment/:idx/prepare` (1 segment per request: `Mayura` + `Bulbul` MP3 cached in D1), and `GET /api/adda/:episodeId/segment/:idx/audio` (`serveMp3WithRange`).
- **PWA Tabs & Radar UI (`apps/web/src/App.tsx`, `apps/web/src/components/RadarPanel.tsx`):**
  - Added **Wingman** | **Family Radar** | **Sunday Adda** navigation, urgency dots & sorting on contact pills, inline **Care Insights** card with verbatim health quote + `(Translated)` + 1-tap `Done` promise resolution, ranked `RadarPanel`, and sequential `AddaPanel` player.

## [0.2.1] - 2026-12-26 (Verified Call Sessions, Rolling 20s Capture & Quick Debrief)

### Added & Changed
- **Call Session Schema & Migration (`apps/api/schema.sql`, `apps/api/migrations/0003_call_sessions.sql`):**
  - Added `call_sessions` table (`id`, `member_id`, `status`, `started_at`, `ended_at`).
- **Server Call Session Guards & Endpoints (`apps/api/src/index.ts`, `apps/api/src/lib/validation.ts`):**
  - Added `POST /api/calls/start` (verifies `memberId` exists in `members`, rejects unregistered contacts with `404`, starts `'active'` call session).
  - Updated `POST /api/drops` so `kind='call_capture'` requires a valid `'active'` `callSessionId` matching `aboutMemberId` before calling Sarvam.
  - Added `POST /api/calls/:sessionId/end` supporting empty body, JSON `{ notes }`, or `multipart/form-data` `{ audio }` debrief, updating `call_sessions.status = 'ended'` + `members.last_called_at` and refreshing whispers via `waitUntil`.
- **Initiated-Only Rolling Capture & `localStorage` Sync (`apps/web/src/components/CallSessionBar.tsx`, `apps/web/src/lib/audio.ts`, `apps/web/src/App.tsx`):**
  - Shared Chrome/iOS Safari MIME detection in `apps/web/src/lib/audio.ts` across `VoiceRecorder` and `CallSessionBar`.
  - Built explicit opt-in **Live Call Listen (Speakerphone)** using clean 20s header-valid `MediaRecorder` stop/restart segments (zero timeslice header corruption), OS mic-steal detection (`track.onended` + `visibilitychange`), capped `localStorage` buffer (`khaya_call_log_<memberId>`), offline chunk retry flush before call end, and inline Quick Debrief.

## [0.2.0] - 2026-12-25 (Day 2 — Chai Spark, Demo Family Seed & Whisper-First Call)

### Added & Changed
- **Schema & Shared Audio Range Helper (`apps/api/schema.sql`, `apps/api/migrations/0002_spark_audio.sql`, `apps/api/src/index.ts`):**
  - Added `question_audio BLOB` to `sparks` in `schema.sql` plus incremental migration `0002_spark_audio.sql` for existing remote D1 databases.
  - Extracted shared `serveMp3WithRange`, `toUint8Array`, and `refreshWhisperForMember` helpers for whisper & spark MP3 playback with iOS Safari `206` `Range` support.
- **Demo Family Seed & Recent Drops (`POST /api/demo/seed`, `GET /api/members/:id/drops`):**
  - Seeded 4 Indian family/friend profiles (*Maa*, *Dadi* in `mr-IN`, *Papa*, *Best Friend*) with realistic `+91` numbers, staggered `last_called_at`, sample drops (including Dadi's Marathi knee drop and Papa's Pune train ticket promise), and timeless `whisper_text` in 1 D1 batch without chaining Sarvam calls.
- **Chai Spark Flow (`apps/api/src/lib/sarvam.ts`, `apps/api/src/index.ts`, `apps/web/src/components/SparkReplyView.tsx`):**
  - Added `generateSparkQuestion` (`sarvam-105b-conversations`, `max_tokens: 140`), `POST /api/sparks`, public IP-rate-limited `GET /api/sparks/:token` & `/audio`, and atomic single-reply `POST /api/sparks/:token/reply` (`status === 'pending'` check + background `waitUntil` whisper refresh).
  - Built `/spark/:token` elder-friendly reply page in `App.tsx` + `SparkReplyView.tsx` and added `navigateFallbackDenylist: [/^\/api\//]` to `vite.config.ts` Workbox config.
- **Wingman UI (`apps/web/src/App.tsx`, `apps/web/src/lib/api.ts`):**
  - Added **Load Demo**, **Call `{Name}`** (plays pre-cached 10s whisper first with Skip, then reveals `tel:` dial button), **Send Chai Spark** (native question preview + Copy Link + WhatsApp share), and **Recent Notes** showing raw text + `(Translated)` English line.

## [0.1.0] - 2026-12-25 (Day 1 MVP — Sujal)

Shipped the end-to-end Day-1 vertical slice for **Khaana Khaya?** (`Khaya?`): record a `<=25s` Hindi/Hinglish or English voice note, fast-save it with instant transcription, generate a timeless 2-sentence whisper in the background, and play cached MP3 audio.

### Added
- **Workspace & Shared Language Map (`packages/shared/src/languages.ts`):**
  - Added all 11 Sarvam languages (`hi-IN`, `en-IN`, `mr-IN`, `ta-IN`, `bn-IN`, `gu-IN`, `kn-IN`, `ml-IN`, `od-IN`, `pa-IN`, `te-IN`) with native labels.
  - Added `getLanguageCode(lang, api)` to map Odia (`or-IN` for `dictate`/`realtime_stt`, `od-IN` for `stt_rest`/`tts`/`translate`/`cloning`) and `daysSinceLastCall` for dynamic call-gap calculation.
- **D1 Schema (`apps/api/schema.sql`):**
  - Locked the 5 core tables upfront (`members`, `voice_drops`, `sparks`, `whispers`, `care_states`) with `audio_mp3 BLOB` isolated in `whispers`.
  - Added auto-seeding for starter contacts (`Maa`, `Dadi`, `Best Friend`) on first load when `members` is empty.
- **Sarvam REST Client (`apps/api/src/lib/sarvam.ts`):**
  - Implemented native `fetch` + `FormData` client (zero Node-only deps, zero base64 decode):
    - `dictateClip` (`/v2/dictate`) with automatic fallback to `transcribeClip` (`saaras:v4`, `mode="codemix"`) when Dictate degrades or returns empty.
    - `translateText` (`mayura:v1`, `modern-colloquial`, `<=1000` chars) for canonical English drop text and whisper localization.
    - `generateWhisperScript` (`sarvam-105b-conversations`) constrained to 2 timeless spoken sentences (`~25` words max, no relative time words).
    - `synthesizeWhisperMp3` (`bulbul:v4-flash` via `/text-to-speech/stream`, raw `Uint8Array` MP3 cached in D1).
- **Cloudflare Worker API (`apps/api/src/index.ts`, `apps/api/src/lib/validation.ts`):**
  - Implemented Day-1 endpoints: `GET /api/health`, `GET /api/members`, `POST /api/members`, `POST /api/drops` (returns `201` immediately after STT + English translation), `POST /api/members/:id/whisper/refresh`, and `GET /api/members/:id/whisper/audio` (`audio/mpeg` + HTTP `206` `Range` support for Safari).
  - Added `X-App-Passcode` guard, per-IP fixed-window rate limiter on mutation routes, `<= 5 MB` upload checks, and Pages/localhost CORS.
- **React PWA (`apps/web`):**
  - Built mobile-first UI with passcode prompt (`localStorage`), rotating multilingual header, contact pills + inline `+ Add`, `VoiceRecorder` (`25s` countdown + auto-stop, `audio/webm;codecs=opus` on Chrome and `audio/mp4`/`audio/aac` on iOS Safari), fast `"Saved!"` card, background `/whisper/refresh`, and `<audio controls playsInline>` whisper player.
  - Configured `vite-plugin-pwa` (`name: "Khaana Khaya?"`, `short_name: "Khaya?"`) with generated PNG icons.
- **Docs & Tests:**
  - Added `.gitignore`, `.env.example`, `apps/api/.dev.vars.example`, `README.md`, and unit tests (`packages/shared/src/languages.test.ts`, `apps/api/src/validation.test.ts`).

### Verified
- `npm test` (8/8 passing), `npm run typecheck`, `npm run build` (Vite + PWA bundle), `wrangler deploy --dry-run`, local D1 schema apply, and `wrangler dev --local` smoke test on `/api/health` and `/api/members`.
- Kept `05-task-split-sujal-archi.md` intact and skipped Day 2–4 Spark/Prism/Adda routes for now.

### Next (Archi iPhone Check + Day 2)
- Verify live `<=25s` Hinglish mic recording and MP3 whisper playback end-to-end on Archi's iPhone Safari (`https://khaana-khaya.pages.dev`).
- Day 2: Demo family seed (`POST /api/demo/seed`), shareable Chai Spark links (`/spark/:token`), and whisper-first → `tel:` Call button.

## [0.1.1] - 2026-12-25 (Live Cloudflare Deployment)

### Changed & Deployed
- Switched `generateWhisperScript` in `apps/api/src/lib/sarvam.ts` from `sarvam-105b` (`max_tokens: 180`) to `sarvam-105b-conversations` (`max_tokens: 220`, reasoning off by default) so short spoken scripts never truncate inside thinking tokens.
- Provisioned remote Cloudflare D1 (`khaana-khaya-db`), applied `apps/api/schema.sql`, uploaded `SARVAM_API_KEY` secret, and deployed Worker to `https://khaana-khaya-api.zeroij.workers.dev`.
- Built `apps/web` with `VITE_API_URL=https://khaana-khaya-api.zeroij.workers.dev` and deployed Cloudflare Pages to `https://khaana-khaya.pages.dev` (removed duplicate `-pwa` test project).

### Verified
- `https://khaana-khaya.pages.dev` returns `HTTP 200`.
- `https://khaana-khaya-api.zeroij.workers.dev/api/health` and `/api/members` return `200` with `db: "connected"` and `Access-Control-Allow-Origin: https://khaana-khaya.pages.dev`.
- Verified `SARVAM_API_KEY` live against `POST /v2/chat/completions` (`sarvam-105b-conversations`, `HTTP 200`).

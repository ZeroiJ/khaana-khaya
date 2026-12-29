# Changelog

## [0.5.7] - 2026-12-29 (Day 5 Final Polish: Fictional Demo Numbers, Respectful Pronouns, Adda Prefetch & Seeded Demo Episode)

### Fixed & Changed
- **Fictional Demo Phone Numbers (`apps/api/src/index.ts`):** `POST /api/demo/seed` now uses `+910000000001`..`+910000000004` so judges tapping Dial can never reach a real stranger.
- **Respectful Elder Pronouns (`apps/api/src/lib/sarvam.ts`):** `buildWhisperPrompts` and `buildSparkPrompts` share a strict grammar rule — consistent respectful/plural forms (Marathi `तुम्ही / त्यांना / त्यांचे`, Hindi `आप / उन्हें / उनके`), never mixing casual `तू / तिला / तुझा / उसे`.
- **Sunday Adda Prefetch (`apps/web/src/components/AddaPanel.tsx`, `JoinGroupView.tsx`):** playing a segment quietly prepares segment `idx+1` in the background (no `preparingIdx` UI, silent failure) for zero dead-air between parts.
- **Warm Demo Adda (`apps/api/src/index.ts`):** `POST /api/demo/seed` now replaces stale `demo-adda-%` episodes and seeds `demo-adda-1` (“Sunday Family Adda”, 3 segments: Dadi’s knee + ginger tea, Papa’s Friday Pune train, Maa’s balcony plants & Lonavala trek); segment audio is cached via `/prepare` during warm-up.

## [0.5.6] - 2026-12-28 (Clear End Call vs Finish Without a Note)

### Changed
- **Call Finish Buttons (`apps/web/src/components/CallSessionBar.tsx`):**
  - Secondary **`Finish Without a Note`** now ends the call with zero notes saved and 0 Sarvam credits (local speech clips/pending chunks discarded, no transcription), while primary **`End Call`** directly below runs the full flow (transcribes Companion clips and/or saves the typed/debrief note as 1 cue), with a hint line when a note or clips are ready to save.
  - **`We didn’t talk` / Cancel** is now visible even while Live Listen is active and stops the mic (`releaseStream`) before discarding everything.

## [0.5.5] - 2026-12-28 (Zero-Credit Companion Calls & Single-Cue Debrief)

### Fixed & Changed
- **Silent-Audio Double Billing (`apps/api/src/lib/sarvam.ts`):** `dictateOrTranscribe` now returns immediately on non-degraded empty Dictate text (real silence) instead of also calling `saaras:v4`; STT fallback only runs when Dictate throws or is degraded.
- **Transcribe-on-End Only (`apps/api/src/lib/sarvam.ts`, `apps/api/src/index.ts`):**
  - Added single-credit `transcribeSpeechOnly` (`saaras:v4`, `codemix`, `unknown` for `auto`) and `POST /api/calls/:sessionId/transcribe` (404 missing / 403 ended, no drop insert/translation/refresh, empty transcript is 200).
  - `POST /api/calls/:sessionId/end` accepts `callTranscript` (<=8000 chars): when no manual notes/audio debrief was sent, it matches covered cues against the transcript and distills the whole call into **1 `debrief` cue** via `summarizeCallToSingleCue` (clipped fallback on parse failure), respecting the 5/5 cap flow.
- **Local-Only Live Listen (`apps/web/src/components/CallSessionBar.tsx`, `apps/web/src/lib/api.ts`):**
  - Companion/Live Listen no longer uploads mid-call: 24s segments are buffered in RAM (`MAX_CAPTURED_CLIPS = 15`, FIFO), a shared RMS monitor discards whole-segment silence (`peakRms < 0.012`) on-device, and Cancel discards everything — **0 Sarvam credits while talking**. Status line shows clips ready / discarded silently.
  - On End Call, buffered clips are transcribed sequentially (`sourceLang: 'auto'`, `Transcribing call part i/N...`, cached so retries don't re-spend) and sent as one `callTranscript`; single-phone **Quick Debrief** is untouched and wins over clips when used.

## [0.5.4] - 2026-12-28 (Chai Spark Second-Person Addressing & Demo Circle Cleanup)

### Fixed & Changed
- **Chai Spark Addressing (`apps/api/src/lib/sarvam.ts`, `apps/api/src/index.ts`):**
  - Extracted `buildSparkPrompts({ relation, drops })` mirroring `buildWhisperPrompts`: sparks are now written directly to the recipient in second person ("you") with `Relation:` for context only — `memberName` is never placed in the prompt or fallback, so Mayura can no longer turn "Dadi" into "दादा" or "Maa" into "Ma'am".
  - `POST /api/sparks` now translates non-English questions with `translateText(..., 'classic-colloquial')` for natural Marathi/Hindi with fewer English loanwords.
- **Shared Demo Circle (`default`):** Cleaned non-demo members/drops/sparks from remote D1, reseeded the 4 demo contacts, and re-warmed all 4 cached whispers.

## [0.5.3] - 2026-12-27 (1-Tap Companion Call Auto-Listen & Pause Whisper)

### Added & Changed
- **Companion Call Flow (`apps/web/src/components/CallSessionBar.tsx`, `apps/web/src/App.tsx`):**
  - Added `autoStartCompanion?: boolean` to `CallSessionBar` to automatically turn on **🎧 Earbud Pause Whisper** (when saved cues exist) and launch continuous 20s speakerphone/laptop call capture in one tap, with clean UI unlock if browser autoplay blocks the first pause whisper.
  - Added secondary **`💻 Companion Call (Auto-Listen + In-Call Whisper)`** button under **`📞 Call [Name]`** while keeping the existing single-phone `WhisperScreen` → `Dial` → Debrief flow untouched.

## [0.5.2] - 2026-12-27 (Edit Contact + DeepSeek Audit Fixes + PR #2 Polish Merge)

### Added & Changed
- **Edit Contact (`PATCH /api/members/:id`, `apps/web/src/lib/api.ts`, `apps/web/src/App.tsx`):**
  - Enabled `PATCH` in Worker CORS preflight and added `PATCH /api/members/:id` (`guardMutation`) validating via `validateMemberInput`, updating contact details, and scheduling whisper re-synthesis when `preferredLanguage` changes with saved drops.
  - Added inline **Edit** form next to **Delete Contact** in the Contacts tab and added Creator Key confirmation before switching back to Demo Circle (`handleUseDemoCircle`).
- **iOS Safari Audio & Call Reliability (`WhisperScreen.tsx`, `App.tsx`, `index.ts`):**
  - Removed `AudioContext` / `createMediaElementSource` from `WhisperScreen.tsx` (retaining smooth CSS breathing animation & word highlight) and guarded `readyState >= 1` before setting `currentTime = 0` so iOS Safari never mutes playback or throws `InvalidStateError`.
  - Preserved all of PR #2 (`sparkText.ts`, native-language `SparkReplyView` / `VoiceRecorder`, dialed-only `CallSessionBar` debrief & `Cancel` flow).
- **Security, Quotas & Cache Hygiene (`apps/api/src/index.ts`, `apps/api/src/routes.test.ts`):**
  - **H4 & H3:** Isolated `/api/join/:token*` exclusively to `group_id = group.id` (no circle-wide episode leak), added a `25/24h` D1 cap on `POST /api/join/:token/story`, and gave `/api/join/:token/adda/.../prepare` its own `10/min` IP rate-limit bucket.
  - **H2, M1, M2, M4, M5, L1, L2:** Made `POST /api/calls/:sessionId/end` idempotent (`alreadyEnded: true`), capped `call_capture` to `6` chunks per call with post-debrief cleanup & 5-cue trim, cleared `whispers` & `care_states` when `0` drops remain, rolled back `sparks` on DB insert failure, kept at most `5` `adda_episodes` per circle, prevented `ensureStarterMembers` resurrection after deleting all demo contacts, masked unexpected 500s in `app.onError`, and added SQLite-backed Worker route tests (`routes.test.ts`).

## [0.5.1] - 2026-12-27 (User-Directed Whisper Prompt, Classic-Colloquial & Delete Contact)

### Added & Changed
- **User-Directed Whisper Prompt & Natural Marathi (`apps/api/src/lib/sarvam.ts`, `apps/api/src/index.ts`):**
  - Updated `translateText` to accept optional `MayuraMode` (`'modern-colloquial' | 'classic-colloquial' | 'formal' | 'code-mixed'`) and passed `'classic-colloquial'` in `refreshWhisperForMember` for natural native-language whispers with fewer English loanwords.
  - Updated `generateWhisperScript` via `buildWhisperPrompts` to pass `Relation: your <relation>` without `memberName` (preventing `"Dadi"` -> `"दादा"` corruption and ensuring whispers speak TO THE USER about `'your grandmother'` -> `आजी`).
- **Delete Contact Endpoint & UI (`apps/api/src/index.ts`, `apps/web/src/lib/api.ts`, `apps/web/src/App.tsx`):**
  - Added `DELETE /api/members/:id` (`guardMutation`) verifying circle ownership and cleanly deleting associated `voice_drops`, `whispers`, `care_states`, `call_sessions`, `sparks`, and `members` rows in a single D1 batch.
  - Added `deleteMember` client helper and confirmed **Delete Contact** button in the **Contacts** tab clearing `khaya_call_log_<id>` and freeing slots under the 5-contact limit.

## [0.5.0] - 2026-12-27 (Creator Accounts, Guest Groups, 5-Cue Lifecycle & 3-Tab Phone UI)

### Added & Changed
- **Schema & Incremental Migration (`apps/api/schema.sql`, `apps/api/migrations/0005_circles_groups_cues.sql`):**
  - Added `circles`, `spark_groups`, `group_members`, `voice_drops.group_id`, and `adda_episodes.circle_id` / `group_id`.
- **Lightweight Creator Accounts & Quotas (`apps/api/src/index.ts`, `apps/api/src/lib/validation.ts`):**
  - Added `resolveCircleContext` supporting `X-Circle-Key` (SHA-256 hashed via WebCrypto in D1) alongside `X-App-Passcode` for the `default` Demo Circle.
  - Added `POST /api/auth/create` (gated by `APP_PASSCODE` when set, auto-seeding `Family Group` and `Friends Group`) and `POST /api/auth/login`, plus circle-prefixed demo IDs in `POST /api/demo/seed`.
  - Enforced server-side quotas: `MAX_CONTACTS_PER_CIRCLE = 5`, `MAX_GROUPS_PER_CIRCLE = 2`, `MAX_GROUP_MEMBERS = 12`, and `MAX_CUES_PER_MEMBER = 5`.
- **Guest Groups & Public Sunday Adda Scoping (`/api/groups`, `/api/join/:token*`):**
  - Added `GET /api/groups` (`guardRead`) and account-free link-scoped endpoints (`GET /api/join/:token`, `POST /api/join/:token` capped at 12, `POST /api/join/:token/story`, `POST /api/join/:token/adda/:episodeId/:idx/prepare`, `GET /api/join/:token/adda/audio/:episodeId/:idx`).
- **Bounded 5-Cue Memory Queue & Earbud Pause Whisper (`apps/api/src/lib/sarvam.ts`, `apps/api/src/index.ts`, `apps/web/src/components/CallSessionBar.tsx`):**
  - Enforced `409` on `POST /api/drops` when all 5 cue slots are full before calling Sarvam; added `DELETE /api/drops/:id`, `POST /api/drops/:id/speak` (calm Bulbul MP3 response), and `POST /api/members/:id/cues/replace`.
  - Added `matchCoveredCues` (`sarvam-105b-conversations` + `validateCoveredCueIds`) inside `POST /api/calls/:sessionId/end` to clear prior cues clearly discussed during the call (`clearedCueIds`, `clearedCount`, or `cueLimitBlocked` + `pendingDropDraft`).
  - Added opt-in **🎧 Earbud Pause Whisper** in `CallSessionBar.tsx` using Web Audio `AnalyserNode` RMS (`rms < 0.015` for `>=2.5s`, `35s` cooldown, `0.35` volume, pauses on `rms > 0.045`).
- **Phone-App 3-Tab Frontend (`apps/web/src/App.tsx`, `ChaiSparkTab.tsx`, `JoinGroupView.tsx`, `AddaPanel.tsx`, `RadarPanel.tsx`, `WhisperScreen.tsx`):**
  - Reorganized app into **`Calls` | `Contacts` | `Chai Spark`** with a top Creator Account bar, `5 / 5` contact & cue management (`🗑️ Delete`, post-call `Cleared X` & `Replace & Save Call Note`), Family & Friends invite cards, and `/join/:token` guest screen.

## [0.4.1] - 2026-12-27 (Passcode-Protected Reads/Audio, Freshness Sorting & Signature UI)

### Added & Changed
- **Calm Natural Bulbul Voices (`apps/api/src/lib/sarvam.ts`, `apps/api/src/validation.test.ts`):**
  - Added `getCalmSpeaker(lang)` mapping all 11 Sarvam languages (e.g. `hi-IN` → `shubh_enhi_companion`, `en-IN` → `simran_en_conversation`, `mr-IN` → `ishita_mr_conversational`, `od-IN`/`or-IN` → `rashmita_or_companion`) with `temperature: 0.25` and `pace: 0.98` instead of the default ad-style voice.
- **Call Flow & Cellular Mic Fixes (`apps/web/src/components/CallSessionBar.tsx`, `apps/web/src/components/WhisperScreen.tsx`, `apps/web/src/App.tsx`):**
  - Contacts without cached whisper audio go straight to **Dial + Quick Debrief** on **Call `[Name]`** without an empty whisper screen.
  - Synchronous `audio.play()` inside the tap gesture when launching `WhisperScreen`, plus consecutive `422` chunk-silence auto-stop after 2 empty segments (`Live Call Listen`) and persistent **How was the call? (Quick Debrief — saved as text only)** on return from `tel:`.
- **Shared Freshness Sorting (`packages/shared/src/languages.ts`, `packages/shared/src/languages.test.ts`):**
  - Ported Archi's `hasFreshCareState(member)` check into `sortMembersByUrgency`, `RadarPanel.tsx`, and `App.tsx` so stale pre-call Prism urgency scores are ignored once a call is logged until a fresh voice drop or `/radar/refresh` updates `care_states`.
- **Full Circle Read & Audio Protection (`apps/api/src/index.ts`, `apps/web/src/lib/audio.ts`, `apps/web/src/lib/api.ts`, `apps/web/src/components/AddaPanel.tsx`, `apps/web/src/App.tsx`):**
  - Extracted shared `requireAppPasscode` reused by both `guardMutation` and `guardRead`, locking `GET /api/members`, `GET /api/members/:id/drops`, `GET /api/members/:id/whisper/audio`, `GET /api/adda/latest`, and `GET /api/adda/:episodeId/segment/:idx/audio` behind `X-App-Passcode` when `APP_PASSCODE` is set.
  - Kept `GET /api/health` and elder link-scoped Chai Spark routes (`/api/sparks/:token`, `/audio`, `/reply`) accessible without `APP_PASSCODE`.
  - Added `loadProtectedAudioUrl` in `apps/web/src/lib/audio.ts` to fetch Whisper and Sunday Adda MP3s via `X-App-Passcode` into revocable Blob URLs (never putting passcodes in URLs), and wired automatic unlock re-fetches when passcode changes.
- **Archi's 3 Signature UI Upgrades (`apps/web/src/App.tsx`, `apps/web/src/components/WhisperScreen.tsx`, `apps/web/src/components/RadarPanel.tsx`):**
  - Upgraded header to a responsive 11-language big-script `"Khaana khaya?"` opening cycling across all 11 Sarvam languages.
  - Built full-screen warm-dark `WhisperScreen` with Web Audio `AnalyserNode` pulsing aura (plus CSS breath fallback), progressive word-by-word highlight, smooth transition to centered **`📞 Dial`** (`tel:`), and handoff into `CallSessionBar`.
  - Added circular **Orbiting Family Radar** at the top of `RadarPanel` positioning members dynamically by `daysSinceLastCall` and fresh urgency with smooth `700ms` transitions.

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

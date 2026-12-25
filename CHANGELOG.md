# Changelog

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

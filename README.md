# Khaana Khaya? (`Khaya?`)

> Sarvam Year-End Hackathon · Track: **Resolution 06 — Call Family More** · Team: **Sujal & Archi**
> **Live App (PWA):** https://khaana-khaya.pages.dev · **Live API:** https://khaana-khaya-api.zeroij.workers.dev

A mobile-first PWA that cures the 45-second *"Khaana khaya? Haan."* freeze on family calls without ever making you read a screen mid-call. Capture `<=25s` Hindi/Hinglish and English voice drops during your day and listen to a pre-cached, timeless 10-second audio whisper right before you dial.

**Current Status (Day 1):** Backend Worker, D1 schema, Sarvam pipelines, and PWA frontend are wired and deployed live; real-human iPhone Safari mic/playback QA and Day-2 features (Chai Sparks, Demo Family seed, Prism Radar) are up next.

## Architecture

- `packages/shared/src/languages.ts` — Single source of truth for all 11 Sarvam languages (`hi-IN`, `en-IN`, `mr-IN`, `ta-IN`, `bn-IN`, `gu-IN`, `kn-IN`, `ml-IN`, `od-IN`, `pa-IN`, `te-IN`), Odia API mapper (`or-IN` for `dictate`/`realtime_stt`, `od-IN` for `stt_rest`/`tts`/`translate`/`cloning`), and `daysSinceLastCall`.
- `apps/api/` — Cloudflare Workers + Hono (TypeScript) + Cloudflare D1 (`schema.sql`), passcode + per-IP rate limiting on mutation endpoints, and direct MP3 range streaming.
- `apps/web/` — React + Vite + Tailwind CSS v4 + `vite-plugin-pwa` deployed to Cloudflare Pages, featuring cross-browser 25s `MediaRecorder` (`audio/webm;codecs=opus` on Chrome/Android, `audio/mp4` / `audio/aac` on iPhone Safari).

## Sarvam AI Products Used

| Capability | Endpoint & Model | Purpose |
|---|---|---|
| Speech Dictation | `POST /v2/dictate` | Primary cleanup + transcription for <=25s voice drops |
| Speech Fallback | `POST /speech-to-text` (`saaras:v4`, `mode="codemix"`) | Automatic fallback when Dictate degrades or returns empty |
| Translation | `POST /translate` (`mayura:v1`, `modern-colloquial`) | Canonical English drop text & whisper localization |
| Reasoning | `POST /v2/chat/completions` (`sarvam-105b-conversations`) | Timeless 2-sentence pre-call whisper script (no stale relative dates) |
| Voice Synthesis | `POST /text-to-speech/stream` (`bulbul:v4-flash`, `mp3`) | Raw binary MP3 stream cached directly in D1 `whispers` |

## Local Development

1. **Install dependencies:**
   ```bash
   npm install
   ```

2. **Configure environment files:**
   ```bash
   cp .env.example apps/web/.env
   cp apps/api/.dev.vars.example apps/api/.dev.vars
   # Add your SARVAM_API_KEY in apps/api/.dev.vars (leave APP_PASSCODE empty for local bypass)
   ```

3. **Initialize local D1 database:**
   ```bash
   npm --workspace=apps/api run db:migrate:local
   ```

4. **Start API and Web dev servers (two terminals):**
   ```bash
   npm run dev:api
   npm run dev:web
   ```

5. **Run tests & typechecks:**
   ```bash
   npm test
   npm run typecheck
   npm run build
   ```

## Cloudflare Deploy (Workers + D1 + Pages)

1. Create D1 database and update `database_id` in `apps/api/wrangler.toml`:
   ```bash
   npx wrangler d1 create khaana-khaya-db
   ```
2. Apply schema to remote D1:
   ```bash
   npx wrangler d1 execute khaana-khaya-db --remote --file=apps/api/schema.sql
   ```
3. Set Worker secrets and deploy API:
   ```bash
   cd apps/api
   npx wrangler secret put SARVAM_API_KEY
   npx wrangler secret put APP_PASSCODE
   npx wrangler deploy
   ```
4. Deploy PWA (`apps/web`) to Cloudflare Pages with `VITE_API_URL` pointing to your deployed Worker URL:
   ```bash
   VITE_API_URL=https://khaana-khaya-api.zeroij.workers.dev npm run build
   cd apps/web && npx wrangler pages deploy dist --project-name=khaana-khaya --branch=main
   ```

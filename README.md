# Khaana Khaya? (`Khaya?`)

> Sarvam Year-End Hackathon · Track: **Resolution 06 — Call Family More** · Team: **ChaiStack** (**Sujal & Archi**)
> **Live App (PWA):** https://khaana-khaya.pages.dev · **Live API:** https://khaana-khaya-api.zeroij.workers.dev

A mobile-first PWA that cures the 45-second *"Khaana khaya? Haan."* freeze on family calls without ever making you read a screen mid-call. Capture `<=25s` voice drops during your day, triage who needs a call with **Sarvam Prism**, listen to a pre-cached 10-second whisper before dialing, send 1-tap **Chai Spark** questions to elders, and play a weekly **Sunday Adda** family radio recap.

**Current Status (Feature Freeze · v0.4.1):** Core Wingman (`VoiceRecorder`, `WhisperScreen`, `CallSessionBar`, pre-cached whispers, Chai Sparks, Sarvam Prism Orbiting Radar, promise tracking) and Sunday Adda weekly audio recap are implemented end-to-end with passcode-protected circle reads/audio and calm language-matched voices (`17/17` tests passing). Verified across Hindi/Hinglish (`hi-IN`), Marathi (`mr-IN`), and English (`en-IN`), with all 11 Sarvam languages wired via `@khaana/shared`.

## How It Works (User Flow)

```mermaid
flowchart TD
    Start["You open Khaana Khaya?"] --> Tabs{"3 Core Flows"}

    Tabs -->|"1. Calls (Wingman)"| Calls["See Who to Call Next (Family Radar)"]
    Calls --> Whisper["Tap Call -> Hear 10s Calm Whisper"]
    Whisper --> Dial["Tap Dial -> Talk on Phone"]
    Dial --> Debrief["Quick 25s Debrief After Hanging Up (Saved as text only)"]
    Debrief --> NextCall["Next Call Whisper & Radar Get Smarter"]

    Tabs -->|"2. Contacts & Notes"| Contacts["Family Directory (+ Add Contact, Language, Notes)"]
    Contacts --> Note["Record 25s Voice Note Anytime (Saved as text only)"]
    Note --> NextCall

    Tabs -->|"3. Chai Spark & Podcast"| Spark["Send 1-Tap Question Link to Maa or Dadi"]
    Spark --> Elder["Elder opens WhatsApp link & sends 25s voice reply"]
    Elder --> Adda["Sunday Adda: Play Weekly Family Podcast"]
```

## Architecture

- `packages/shared/src/languages.ts` — Single source of truth for all 11 Sarvam languages (`hi-IN`, `en-IN`, `mr-IN`, `ta-IN`, `bn-IN`, `gu-IN`, `kn-IN`, `ml-IN`, `od-IN`, `pa-IN`, `te-IN`), Odia API mapper (`or-IN` for `dictate`/`realtime_stt`, `od-IN` for `stt_rest`/`tts`/`translate`/`cloning`), `daysSinceLastCall`, and `sortMembersByUrgency`.
- `apps/api/` — Cloudflare Workers + Hono (TypeScript) + Cloudflare D1 (`members`, `voice_drops`, `sparks`, `whispers`, `care_states`, `call_sessions`, `adda_episodes`, `adda_segments`), `APP_PASSCODE` header guard across read/write circle endpoints & MP3 streams (while `/api/health` and link-scoped `/spark/:token` elder routes stay public with IP rate limits + atomic single-reply locks), and `206` `Range` MP3 streaming (`serveMp3WithRange`).
- `apps/web/` — React + Vite + Tailwind CSS v4 + `vite-plugin-pwa` deployed to Cloudflare Pages (`khaana-khaya`), featuring an 11-language hero opening, full-screen warm-dark `WhisperScreen` with word-by-word highlight, interactive Orbiting `RadarPanel`, `AddaPanel`, `/spark/:token` elder reply view, and cross-browser 25s `MediaRecorder` (`audio/webm;codecs=opus` on Chrome/Android, `audio/mp4` / `audio/aac` on iPhone Safari).

## Sarvam AI Products Used (6 Endpoints)

| Capability | Endpoint & Model | Purpose |
|---|---|---|
| Speech Dictation | `POST /v2/dictate` | Primary cleanup + transcription for <=25s voice drops & call chunks |
| Speech Fallback | `POST /speech-to-text` (`saaras:v4`, `mode="codemix"`) | Automatic fallback when Dictate degrades or returns empty |
| Translation | `POST /translate` (`mayura:v1`, `modern-colloquial`) | Canonical English drops, Spark prompts, whispers & Adda localization (`<=1000` chars) |
| Conversational Reasoning | `POST /v2/chat/completions` (`sarvam-105b-conversations`) | Timeless whispers, Chai Spark questions, verbatim care extraction & Adda scripts |
| System-1 Triage Scoring | `POST /v2/systemone` (`sarvam-prism`) | Sub-second urgency (`today` / `this_week` / `can_wait`), `call_now` probability & tone |
| Voice Synthesis | `POST /text-to-speech/stream` (`bulbul:v4-flash`, `mp3`) | Calm language-matched conversational voices (`temperature: 0.25`, `pace: 0.98`) cached in D1 |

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
2. Apply schema to remote D1 (or apply incremental migrations if upgrading an existing DB):
   ```bash
   npx wrangler d1 execute khaana-khaya-db --remote --file=apps/api/schema.sql
   # Existing DB upgrades:
   # npx wrangler d1 execute khaana-khaya-db --remote --file=apps/api/migrations/0002_spark_audio.sql
   # npx wrangler d1 execute khaana-khaya-db --remote --file=apps/api/migrations/0003_call_sessions.sql
   # npx wrangler d1 execute khaana-khaya-db --remote --file=apps/api/migrations/0004_radar_and_adda.sql
   ```
3. Set Worker secrets and deploy API:
   ```bash
   cd apps/api
   npx wrangler secret put SARVAM_API_KEY
   npx wrangler secret put APP_PASSCODE
   npx wrangler deploy
   ```
4. Deploy PWA (`apps/web`) to Cloudflare Pages (`khaana-khaya`) with `VITE_API_URL` pointing to your deployed Worker URL:
   ```bash
   VITE_API_URL=https://khaana-khaya-api.zeroij.workers.dev npm run build
   cd apps/web && npx wrangler pages deploy dist --project-name=khaana-khaya --branch=main
   ```

# Khaana Khaya? (`Khaya?`)

> Sarvam Year-End Hackathon · Track: **Resolution 06 — Call Family More** · Team: **ChaiStack** (**Sujal & Archi**)
> **Live App (PWA):** https://khaana-khaya.pages.dev · **Live API:** https://khaana-khaya-api.zeroij.workers.dev

A mobile-first PWA that cures the 45-second *"Khaana khaya? Haan."* freeze on family calls without ever making you read a screen mid-call. Capture `<=25s` voice drops during your day, triage who needs a call with **Sarvam Prism**, listen to a pre-cached 10-second whisper before dialing, send 1-tap **Chai Spark** questions to elders, and play a weekly **Sunday Adda** family radio recap.

**Current Status (v0.5.6 · PWA Bottom-Tab App, Zero-Credit Companion Call & 11-Language Guest Flow):** Clean 3-tab mobile bottom-bar PWA (`Calls` | `Contacts` | `Chai Spark`) installable directly on Android & iPhone with zero APK sideloading:
- **Calls Tab:** `Orbiting Radar` (**Sarvam Prism** urgency) + warm-dark `WhisperScreen` (iOS Safari WebKit-safe MP3 playback) -> `📞 Dial` + **Quick Debrief** or **`💻 Companion Call`** (captures 24s speech clips locally in RAM at **0 Sarvam credits during the call**, discards silence on-device via shared RMS monitor, then transcribes spoken bilingual clips once on **`End Call`** via `saaras:v4` `unknown` + `codemix` and distills the whole call into **1 concise cue**, while secondary **`Finish Without a Note`** exits at 0 extra credits).
- **Contacts Tab:** Full CRUD (**Add / Edit / Delete**), `5` close contacts per circle, `5` active voice cues per contact (`🗑️ Delete`, Speak-1-of-5 auto-clear), and verbatim **Care Insights** (`rawTranscript` quote + `(Translated)` line, never diagnoses).
- **Chai Spark Tab:** 1-on-1 second-person prompts (`/spark/:token` in all 11 scripts, `classic-colloquial` native Marathi/Hindi) + `2` private groups (`Family` & `Friends`, max `12` account-free guests at `/join/:token` with 11-language UI via `joinText.ts`) + **Sunday Adda** weekly recap podcast.
- **Auth & Quotas:** Lightweight Creator Circles (`X-Circle-Key` SHA-256) alongside the shared Demo Circle (`4` fake demo contacts with `hasWhisper: true`; optional `APP_PASSCODE` demo lock), IP rate limits, `25/24h` guest story cap, and `32/32` passing tests (`npm test`).

## How It Works (User Flow)

```mermaid
flowchart TD
    Start["You open Khaana Khaya? (Khaya? PWA)"] --> Tabs{"Bottom Tabs"}

    Tabs -->|"1. Calls"| Calls["Orbiting Radar (Sarvam Prism) + Call Card Above Fold"]
    Calls --> Whisper["Tap Call -> 10s WhisperScreen -> Dial + Quick Debrief"]
    Calls --> Comp["Or Companion Call -> 0-Credit Local Capture + Earbud Whisper"]
    Comp --> EndCall["Tap End Call -> Transcribe Speech Once -> 1 Distilled Cue"]
    Whisper --> Clear["Auto-clears Covered Cues (1 of 5)"]
    EndCall --> Clear

    Tabs -->|"2. Contacts (X / 5)"| Contacts["Add / Edit / Delete Contact + 5-Cue Queue"]
    Contacts --> Note["Record <=25s Voice Cue + Verbatim Care Insights"]

    Tabs -->|"3. Chai Spark"| Spark["1-on-1 Elder Prompt (/spark/:token) + 2x12 Groups (/join/:token)"]
    Spark --> Guest["11-Language Guest Page -> Drop <=25s Voice Stories"]
    Guest --> Adda["Sunday Adda: Play Weekly Podcast"]
```

## Architecture

- `packages/shared/src/languages.ts` — Single source of truth for all 11 Sarvam languages (`hi-IN`, `en-IN`, `mr-IN`, `ta-IN`, `bn-IN`, `gu-IN`, `kn-IN`, `ml-IN`, `od-IN`, `pa-IN`, `te-IN`), Odia API mapper (`or-IN` for `dictate`/`realtime_stt`, `od-IN` for `stt_rest`/`tts`/`translate`/`cloning`), `daysSinceLastCall`, `hasFreshCareState`, and `sortMembersByUrgency`.
- `apps/api/` — Cloudflare Workers + Hono (TypeScript) + Cloudflare D1 (`11` tables: `circles`, `members`, `voice_drops`, `sparks`, `whispers`, `care_states`, `call_sessions`, `spark_groups`, `group_members`, `adda_episodes`, `adda_segments`), dual circle auth (`X-Circle-Key` SHA-256 creator keys + optional `APP_PASSCODE` gate while `/api/health`, `/spark/:token`, and `/join/:token` stay link-scoped with IP rate limits), per-circle quotas (`5` contacts, `2` groups x `12` members, `5` cues per contact), single-cue call distillation (`summarizeCallToSingleCue` + `/api/calls/:sessionId/transcribe`), and `206` `Range` MP3 streaming (`serveMp3WithRange`).
- `apps/web/` — React + Vite + Tailwind CSS v4 + `vite-plugin-pwa` deployed to Cloudflare Pages (`khaana-khaya`), featuring an 11-language hero opening, top Creator Account switcher, fixed 3-tab bottom bar (`Calls | Contacts | Chai Spark`), full-screen warm-dark `WhisperScreen`, interactive Orbiting `RadarPanel`, zero-mid-call-credit `CallSessionBar` with **Earbud Pause Whisper**, `JoinGroupView` (`/join/:token` + `joinText.ts`), `SparkReplyView` (`/spark/:token` + `sparkText.ts`), and cross-browser 25s `MediaRecorder` (`audio/webm;codecs=opus` on Chrome/Android, `audio/mp4` / `audio/aac` on iPhone Safari).

## Sarvam AI Products Used (6 Endpoints)

| Capability | Endpoint & Model | Purpose |
|---|---|---|
| Speech Dictation | `POST /v2/dictate` | Primary cleanup + transcription for <=25s voice drops & debriefs (non-degraded silence returns immediately with 0 fallback spend) |
| Bilingual / Fallback STT | `POST /speech-to-text` (`saaras:v4`, `mode="codemix"`) | Auto-detect (`language_code="unknown"`) end-of-call speech transcription across Hindi/Marathi/English + Dictate error/degraded fallback |
| Translation | `POST /translate` (`mayura:v1`, `modern-colloquial` & `classic-colloquial`) | Canonical English drops + natural native whispers, second-person Chai Sparks & Adda localization (`<=1000` chars) |
| Conversational Reasoning | `POST /v2/chat/completions` (`sarvam-105b-conversations`) | Timeless whispers (`Relation:`), second-person Chai Spark prompts, call transcript-to-1-cue distillation, verbatim care extraction & Adda scripts |
| System-1 Triage Scoring | `POST /v2/systemone` (`sarvam-prism`) | Sub-second urgency (`today` / `this_week` / `can_wait`), `call_now` probability & emotional tone |
| Voice Synthesis | `POST /text-to-speech/stream` (`bulbul:v4-flash`, `mp3`) | Calm language-matched conversational voices (`temperature: 0.25`, `pace: 0.98`) streamed with zero base64 decode & cached in D1 |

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
   # npx wrangler d1 execute khaana-khaya-db --remote --file=apps/api/migrations/0005_circles_groups_cues.sql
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

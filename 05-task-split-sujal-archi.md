# Khaana Khaya? — Team Execution & Task Split (Sujal & Archi)

> **Track:** Resolution 06 · *Call Family More*
> **Team Name:** `ChaiStack` *(use this exact spelling on every `#uForm` & submission)* · **Product:** **Khaana Khaya?** *(Primary: Call Wingman · Day-4 Optional Pick: Adda OR Voice Cloning)*
> **Stack:** React + Vite + Tailwind + PWA (Cloudflare Pages) · Hono TypeScript (Cloudflare Workers) · Cloudflare D1
> **Window:** **Dec 25, 7:25 PM IST → Dec 29, 8:00 PM IST Target Submit** *(Hard close: Dec 30, 12:00 AM IST)*

---

## 1. Team Ownership & Parallel Boundaries

| Owner | Domain | Core Responsibilities |
|---|---|---|
| **Sujal** | **Backend, Sarvam Pipelines & Edge Infra (`apps/api`, `packages/shared`)** | Cloudflare Workers + Hono + D1 schema (`members`, `voice_drops`, `sparks`, `whispers`, `care_states`), `sarvam.ts` REST client (`Dictate`, `Saaras v4`, `Mayura`, `Sarvam 105B`, `Bulbul /stream`, `Sarvam Prism`), fast Drop save + separate `/whisper/refresh`, Demo Seed (Dec 26), token & rate-limit security. |
| **Archi** | **PWA Frontend, iOS/Mobile Audio, UX & Leaderboard Growth (`apps/web`)** | React + Vite + Tailwind + PWA (`short_name: "Khaya?"`), cross-browser `MediaRecorder` (`25s` cap), **iPhone Safari testing**, Family Radar UI (raw quote + labeled translation), Chai Spark page, Whisper-first → Call button flow, Demo Video, daily `#uForm` updates & `@SarvamAI` `@SarvamForDevs` posts. |

---

## 2. Locked Schema & Engineering Rules (Read Before Writing Code)

### D1 Schema Fixes
1. **`members`:** `{ id, circleId, name, relation, phoneNumber, preferredLanguage, lastCalledAt }` — `phoneNumber` required for the `tel:` call button.
2. **`voice_drops`:** `{ id, authorId, aboutMemberId, rawTranscript, cleanText, sourceLang, englishCanonicalText, kind, createdAt }` — `aboutMemberId` ensures your daytime ramble about Dadi reaches Dadi's whisper and radar.
3. **`sparks` (separate table):** `{ id, memberId, token, questionNative, questionEnglish, status, replyDropId?, createdAt }` — high-entropy unguessable `token` (`crypto.randomUUID()` / 24-byte random), single-reply (`status: "pending" | "answered"`).
4. **`whispers` (separate table):** `{ memberId, whisperText, audioMp3Blob, updatedAt }` — keeps MP3 bytes out of `members` so loading the Radar never downloads audio blobs.
5. **`care_states`:** `{ memberId, quotedHealthRaw?, quotedHealthEnglish?, pendingPromisesJson, emotionalTone, urgencyChoice, callNowProb, updatedAt }` — `daysSinceLastCall` is always computed dynamically in code, never cached in audio!

### Flow & Safety Guardrails
1. **Exact Health Quotes:** Extract health mentions from **`rawTranscript`** (her actual spoken words), and display the English translation underneath explicitly labeled **`(Translated)`** — never claim a translation is her exact quote, and never diagnose.
2. **Whisper First, Then Dial:** Opening `tel:` can kill browser audio. Play the pre-cached 10s whisper *first*, then reveal/highlight the **"📞 Call [Name]"** `tel:` button.
3. **Never Bake Relative Days Into Whisper Audio:** Never say *"it's been 5 days"* in cached MP3 audio (it goes stale tomorrow). Put timeless reminders in the audio; show `daysSinceLastCall` dynamically on the card.
4. **Non-Blocking Drop Save (`Save` Fast → Background `/whisper/refresh`):** `POST /api/drops` only runs transcription + canonical English + D1 insert and immediately returns `201 Saved`. The browser triggers `POST /api/members/:id/whisper/refresh` separately so users never wait on 6 chained Sarvam calls.
5. **Public Link & Credit Protection:**
   - Guard app mutations (`/drops`, `/sparks` create, `/whisper/refresh`, `/demo/seed`) with a lightweight Circle Passcode / Demo session check + per-IP rate limit on Worker endpoints.
   - Parent `/spark/:token` endpoints validate high-entropy tokens, cap audio at **25s**, enforce `status === "pending"` (1 reply per link), and rate-limit by IP so strangers can't drain hackathon credits.
6. **Recording, Audio & Limits:**
   - **Hard `25s` mic cap** (`Dictate` & `Saaras` REST both max out at `30s`).
   - **iPhone Safari `MediaRecorder`:** Detect `isTypeSupported` (`audio/webm` vs `audio/mp4`/`aac`), preserve matching filename extension in `FormData`, serve MP3 via **`POST /text-to-speech/stream`** (zero base64 decode on Workers `10 ms` CPU cap).
   - **Odia Mapper (`packages/shared/languages.ts`):** `od-IN` (REST STT, Bulbul, Mayura, Cloning) vs `or-IN` (`Dictate`, Realtime STT).
7. **Scope Cuts (Locked):**
   - **Cut `Voice Agents`** (low demo payoff vs full day of integration risk).
   - **Cut Capacitor `.apk`** (PWA already installs cleanly on phones).
   - **Languages:** Keep all `10+1` Indian languages in `languages.ts`, **test & demo only the 3–4 languages you two can verify yourselves** (e.g., Hindi/Hinglish, Marathi, English, + 1 demo check).

---

## 3. Adjusted Day-by-Day Plan (Dec 25, 7:25 PM → Dec 29, 8:00 PM IST)

### Tonight — Dec 25 (7:25 PM → 11:30 PM IST)
> **Goal:** `Drop -> text -> whisper audio` in **Hindi/Hinglish and English**, deployed on a **live Cloudflare link**, tested on a **real iPhone**, with Day-1 `#uForm` (`Started`) submitted.

- **Shared (7:25 – 7:50 PM):** Init public GitHub repo (`khaana-khaya`), `.gitignore`, `packages/shared/languages.ts`, and empty Cloudflare Pages + Worker + D1 projects.
- **Sujal (`apps/api`):**
  - [ ] Write `schema.sql` (`members`, `voice_drops`, `sparks`, `whispers`, `care_states`) & apply to D1.
  - [ ] Build `sarvam.ts` (`dictateClip`, `transcribeClip` `saaras:v4`, `translateSegment` `mayura:v1`, `generateChat` `sarvam-105b`, `streamTts` `/text-to-speech/stream` raw MP3 pass-through).
  - [ ] Ship tonight's endpoints: `POST /api/drops` (fast save), `POST /api/members/:id/whisper/refresh` (generates timeless 2-sentence whisper + caches MP3 in `whispers`), `GET /api/members/:id/whisper/audio` (streams MP3).
  - [ ] Deploy Worker + configure secrets & basic rate limiting.
- **Archi (`apps/web` + Real iPhone QA + Day-1 Submit):**
  - [ ] Scaffold **React + Vite + Tailwind + `vite-plugin-pwa`** (`short_name: "Khaya?"`) + deploy to Cloudflare Pages.
  - [ ] Build quick Day-1 vertical slice UI: contact selector + Hindi/Hinglish/English picker + `VoiceRecorder` (`25s` cap, `isTypeSupported` for Chrome & iOS Safari) → `"Saved"` toast → background `/whisper/refresh` → playable whisper MP3.
  - [ ] **Real iPhone Safari test tonight:** Record Hinglish clip on iPhone, verify `Dictate`/`Saaras` transcript + MP3 whisper playback.
  - [ ] Push clean `README.md`, submit **`#uForm` (`Started`)** by ~10:30 PM IST, and post Day-1 build update (`@SarvamAI` `@SarvamForDevs`).

---

### Dec 26 (Day 2) — Chai Spark, Saved Whisper, Call Button & Demo Family Data
> **Goal:** Load realistic demo family data early so both of you build with real data, complete the **Chai Spark** link flow, and ship **Whisper-first → Call Dadi**.

- **Sujal (`apps/api`):**
  - [ ] **`POST /api/demo/seed` (Built TODAY, not Day 4!):** Seed realistic circle (*Maa — Marathi/Hindi*, *Dadi — Hindi*, *Papa — Hindi/English*, *Best Friend — English*) with phone numbers, sample drops (`aboutMemberId` properly linked), sample raw health quotes, pending promises, and pre-cached MP3 whispers.
  - [ ] **Chai Spark API:** `POST /api/sparks` (creates unguessable token + question audio), `GET /api/sparks/:token` (streams question MP3), `POST /api/sparks/:token/reply` (`<=25s`, `status === "pending"` single-use check, IP rate limit, saves drop + triggers refresh).
- **Archi (`apps/web` + Growth):**
  - [ ] **1-Click "Load Demo Family"** button in dev/demo UI so both builders test against rich realistic profiles immediately.
  - [ ] **Parent Chai Spark Page (`/spark/:token`):** Minimal 1-tap screen in parent's language (big Play button + 25s Record Reply button; verified on iPhone).
  - [ ] **Whisper-First → Call Flow:** Tap contact → plays pre-cached whisper MP3 first → reveals **"📞 Call [Name]"** (`tel:phoneNumber`) button once done (plus Skip/Dial anytime).
  - [ ] Commit, update `#uForm` (`Building`), post Day-2 social updates (`@SarvamAI` `@SarvamForDevs`).

---

### Dec 27 (Day 3) — Prism Radar & Post-Call Note → Core Wingman Finished!
> **Goal:** Complete `Sarvam Prism` Care Radar + post-call 25s debrief so the **entire Core Wingman product is finished** at the end of Day 3.

- **Sujal (`apps/api`):**
  - [ ] **`Sarvam Prism` Care Radar (`POST /api/members/:id/radar/refresh`):** Compute `daysSinceLastCall` and promise age in TypeScript; extract health mentions from **`rawTranscript`** (`105B`) alongside labeled English translation; call `POST /v2/systemone` (`sarvam-prism`) with English canonical state (`health_or_stress_cue`, `promise_overdue`, `emotional_tone`, `next_action`).
  - [ ] **Post-Call Debrief (`POST /api/debrief`):** `<=25s` wrap-up updates `lastCalledAt`, resolves promises, refreshes care state + pre-cached whisper.
- **Archi (`apps/web` + Growth):**
  - [ ] **Family Radar UI:** Cards sorted by Prism urgency showing dynamic `daysSinceLastCall`, pending promises, and **exact raw-transcript quote + labeled `(Translated)` line** (zero diagnoses).
  - [ ] **Post-Call Debrief UI:** 25s quick wrap-up modal after tapping Call + PWA icon/install polish.
  - [ ] End-to-end Core Wingman QA across both phones/desktops; push Day-3 commits + `#uForm` + social posts.

---

### Dec 28 (Day 4) — Pick ONE Bonus (Adda OR Voice Cloning, NOT Both) + Feature Freeze
> **Goal:** Add **one** cleanly scoped standout bonus, then **freeze features** by tonight.

- **Decision Gate (Morning Dec 28 — Pick ONE):**
  - **Path A — Sunday Adda (Weekly Family Recap Tab):** `105B` plans `<=500`-char segments; `GET /api/adda/:id/segment/:idx/audio` translates (`Mayura <=1,000` chars) & streams MP3 **1 segment per Worker request**; Archi builds sequential player tab.
  - **Path B — `Content Studio` Voice Cloning:** Upload 10–15s reference sample (`POST /voices/create`) so Chai Sparks / whispers play in your/family's cloned voice via `/voices/clone/stream` (fallback to `bulbul:v4-flash`).
- **Both (Evening Dec 28):** **FEATURE FREEZE.** No new features after tonight—only bug fixes and polish on Day 5. Push Day-4 commits + `#uForm` + social posts.

---

### Dec 29 (Day 5) — Testing, Video, README & Submit by 8:00 PM IST
> **Goal:** Zero-stress verification, crisp demo video (`+10 pts`), Tally feedback (`+10 pts`), `Shipped` (`+50 pts`), and final Discord submission by **8:00 PM IST** (4 hours ahead of the midnight cutoff).

- **Morning – 4:00 PM IST (Both):**
  - [ ] Full QA on Desktop Chrome, Android PWA, and **iPhone Safari** across your **3–4 verified languages** (Hindi/Hinglish, Marathi, English, + 1 demo check).
  - [ ] Verify zero secrets in git, clean `README.md` with exact setup steps, live URL, and Sarvam products list.
- **4:00 – 7:00 PM IST (Archi + Sujal):**
  - [ ] Record & edit **60–90s Demo Video** showing: *"Khaana khaya?"* problem → 25s Hinglish drop (`Saved` instantly) → Parent Chai Spark reply on phone → Prism Radar showing raw quote + translation → Pre-cached 10s Whisper → `📞 Call` button → Day-4 bonus.
  - [ ] Submit **Tally Product Feedback Form** (`https://tally.so/r/EqK2bo`, `+10 pts`) with `sujalbirwadkar19@gmail.com`.
- **7:00 – 8:00 PM IST (Hard Submit Target):**
  - [ ] Push final Day-5 commit (`5/5` streak + `15 pt` bonus).
  - [ ] Submit final **`Shipped` (`+50`)** `#uForm` update (with Live URL, Demo Video URL, README, and verified Sarvam products).
  - [ ] Submit **Official Final Submission Form + Team Registration Form** on Discord (`Resolution 06 · Call Family More`).

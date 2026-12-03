# Meeting Intelligence (AINoteMeeting)

**Record a meeting on your phone and turn it into structured, searchable, shareable knowledge.**

Meeting Intelligence is an AI note-taking app. A React Native mobile app records the meeting. A Node.js API transcribes it, splits it by speaker, pulls out summaries, decisions, action items and risks, and indexes everything so you can chat with your meetings through an AI assistant called **Patrick**.

> **Status:** early MVP (`v0.1.0`). Core features work end to end, but the project is still in active development. See [Known limitations](#known-limitations--roadmap).

---

## Table of contents

- [Features](#features)
- [How it works](#how-it-works)
- [Tech stack](#tech-stack)
- [Repository structure](#repository-structure)
- [Getting started](#getting-started)
- [Environment variables](#environment-variables)
- [API reference](#api-reference)
- [Data model](#data-model)
- [Deployment](#deployment)
- [Known limitations & roadmap](#known-limitations--roadmap)

---

## Features

**Capture**
- 🎙️ High-quality recording in the app (48 kHz stereo AAC, `.m4a`)
- 📤 Upload audio from past meetings in one step
- 🌐 Language hint per meeting: English, Spanish or mixed (auto-detect)
- 🏷️ Meeting channel (in-person, virtual, hybrid), folders and consent notes

**Transcription**
- ⚡ Groq Whisper (`whisper-large-v3`) by default; files over 25 MB are split into 20-minute chunks with ffmpeg and transcribed in parallel
- 🗣️ Optional Deepgram engine with native **speaker diarization**
- ✏️ Rename speakers; speakers you have confirmed are never overwritten by the AI

**AI extraction** (Groq LLM, `llama-3.3-70b-versatile` by default)
- Summary and executive summary
- Key takeaways, topics and entity mentions
- **Decisions** (category, owner)
- **Action items** (owner, priority, due date)
- **Risks** (severity, suggested mitigation)
- Speaker roles and what each speaker contributed

**Ask your meetings: "Patrick" chat**
- Chat with one meeting or **across every meeting** in your organization
- Retrieval-augmented generation (RAG) using local `all-MiniLM-L6-v2` embeddings stored in **pgvector**, with keyword search as a fallback
- Detects what kind of question you're asking (greeting briefing, questions about your meeting stats, or questions about meeting content)
- Re-ranks results, sets confidence thresholds, uses follow-up context and suggests next questions

**Search, share & export**
- 🔎 Full-text search over transcripts and summaries (Postgres `tsvector` + GIN indexes)
- 🔗 Public share links (`/s/:shareToken`) that render a clean HTML meeting summary
- 📄 Export to **Coda**
- 🧾 Audit log of AI jobs and user actions

**Accounts & monetization**
- JWT auth with access and refresh tokens, organizations and roles (owner, admin, member, viewer)
- Free tier limited to **2 meetings**; Pro tier unlocked through **RevenueCat** in-app purchases

## How it works

```mermaid
flowchart LR
    A[📱 Expo app<br/>record / upload] -->|audio| B[API<br/>Express]
    B --> S[(Supabase Storage<br/>meeting-audio)]
    B -->|transcribe| T{Engine}
    T -->|default| G[Groq Whisper<br/>+ ffmpeg chunking]
    T -->|diarization| D[Deepgram]
    G & D --> DB[(Postgres<br/>transcripts + segments)]
    DB -->|extract| L[Groq LLM<br/>JSON extraction]
    L --> N[(Notes, decisions,<br/>actions, risks)]
    N --> E[Embeddings<br/>MiniLM-L6-v2]
    E --> V[(pgvector<br/>knowledge_chunks)]
    V --> C[Patrick chat<br/>RAG]
    C --> A
```

1. The app creates a meeting, records audio and uploads it to the API, which stores it in a private Supabase Storage bucket.
2. `POST /meetings/:id/transcribe` produces a transcript with timestamped segments and speakers.
3. `POST /meetings/:id/extract` runs the LLM over the speaker-labeled transcript, in chunks for long meetings, and saves the structured notes.
4. Summaries, decisions, actions, risks and transcript windows become **knowledge chunks** with embeddings, ready for search and chat.

The mobile app runs steps 2 and 3 one after the other and shows a processing screen while they run.

## Tech stack

| Layer | Technology |
|---|---|
| Monorepo | pnpm workspaces + Turborepo |
| Mobile | Expo SDK 54, React Native 0.81 (New Architecture), Expo Router, Zustand, expo-audio, expo-secure-store, FlashList, RevenueCat |
| API | Node.js 20+, Express 4, TypeScript, Zod, Pino, Helmet, express-rate-limit, Multer |
| Database | PostgreSQL on Supabase, Drizzle ORM + drizzle-kit, pgvector, full-text search |
| Storage | Supabase Storage |
| AI | Groq (Whisper STT + Llama LLM), Deepgram (optional diarization), Hugging Face Transformers.js for local embeddings |
| Media | ffmpeg (`@ffmpeg-installer/ffmpeg`, `fluent-ffmpeg`) |
| Hosting | Railway (API), EAS Build (mobile) |

## Repository structure

```
.
├── apps/
│   ├── api/                      # Express + TypeScript backend
│   │   ├── drizzle/              # SQL migrations
│   │   ├── create-bucket.ts      # One-off: creates the Supabase audio bucket
│   │   └── src/
│   │       ├── config/env.ts     # Zod-validated environment
│   │       ├── core/             # errors, logger, middleware
│   │       ├── db/schema/        # core, meetings, intelligence, knowledge, operations
│   │       ├── features/         # auth, meetings, audio, transcription, extraction,
│   │       │                     # chat, search, folders, share, export, audit, billing
│   │       ├── services/         # groq, deepgram, embeddings
│   │       ├── fix-db.ts         # Manual schema patch script (legacy)
│   │       └── index.ts          # Server entry point
│   └── mobile/                   # Expo / React Native app
│       ├── app/                  # Expo Router screens
│       │   ├── (auth)/           # login, register
│       │   ├── (tabs)/           # Meetings, Patrick (chat), Settings
│       │   ├── meeting/[id].tsx  # Meeting detail
│       │   ├── recording/[id].tsx
│       │   ├── processing/[id].tsx
│       │   ├── new-meeting.tsx
│       │   └── paywall.tsx
│       └── src/                  # components, API client, stores, theme, audio config
├── packages/
│   └── shared-types/             # Enums and types shared by API and app
├── .env.example
├── railway.json
└── turbo.json
```

## Getting started

### Prerequisites

- **Node.js ≥ 20** and **pnpm ≥ 9**
- A **Supabase** project (the free tier works) with the `vector` extension available
- A **Groq** API key
- Optional: a **Deepgram** key (diarization), a **Coda** API key and doc (export), a **RevenueCat** project (paywall)
- To run the app: the **Expo Go** app or a development build, or an iOS/Android simulator

### 1. Install

```bash
git clone https://github.com/jamorett/AINoteMeeting.git
cd AINoteMeeting
pnpm install
```

### 2. Configure environment

```bash
cp .env.example apps/api/.env
```

Fill in the values (see [Environment variables](#environment-variables)). The API reads `.env` from the directory it runs in, so keep it in `apps/api/`.

### 3. Set up storage and database

```bash
# Create the private audio bucket in Supabase Storage
cd apps/api && npx tsx create-bucket.ts && cd ../..

# Apply migrations (enables pgvector, creates tables, FTS indexes)
pnpm db:migrate
```

> In development, the API also runs migrations automatically on startup. In production they are skipped.

### 4. Run the API

```bash
pnpm dev:api
```

The API listens on `http://localhost:3000`. Check `GET /health`: it reports database status, whether embeddings are ready (the MiniLM model downloads on first start), and the active transcription engine.

### 5. Run the mobile app

The API URL is currently set in `apps/mobile/src/services/api.ts`:

```ts
const USE_RAILWAY_IN_DEV = true; // set to false to use your local API
```

With `false`, the app connects to `http://<your-dev-machine-ip>:3000`, detected from Expo's host. Your phone and computer must be on the same network. Then:

```bash
pnpm dev:mobile          # or: cd apps/mobile && pnpm ios / pnpm android
```

> RevenueCat in-app purchases need a development build (`eas build --profile development`); they don't work in Expo Go.

## Environment variables

| Variable | Required | Default | Description |
|---|:---:|---|---|
| `PORT` | | `3000` | API port |
| `NODE_ENV` | | `development` | `development` / `production` / `test` |
| `SUPABASE_URL` | ✅ | | Supabase project URL |
| `SUPABASE_ANON_KEY` | ✅ | | Supabase anon key |
| `SUPABASE_SERVICE_ROLE_KEY` | ✅ | | Service role key (storage access); keep it secret |
| `DATABASE_URL` | ✅ | | Postgres connection string |
| `GROQ_API_KEY` | ✅ | | Groq key for speech-to-text and the LLM |
| `TRANSCRIPTION_ENGINE` | | `groq` | `groq` or `deepgram` |
| `DEEPGRAM_API_KEY` | | | Needed if the engine is `deepgram` |
| `JWT_SECRET` / `JWT_REFRESH_SECRET` | ✅ | | At least 32 characters each |
| `JWT_EXPIRES_IN` / `JWT_REFRESH_EXPIRES_IN` | | `15m` / `7d` | Token lifetimes |
| `CODA_API_KEY` / `CODA_DOC_ID` | | | Coda export |
| `AUDIO_STORAGE_BUCKET` | | `meeting-audio` | Supabase Storage bucket |
| `MAX_AUDIO_FILE_SIZE_MB` | | `500` | Upload size limit |
| `TRANSCRIPTION_MODEL` | | `whisper-large-v3` | Groq STT model |
| `LLM_MODEL` | | `llama-3.3-70b-versatile` | Preferred Groq LLM (the API falls back to available models) |
| `LLM_TEMPERATURE` / `LLM_MAX_TOKENS` | | `0.1` / `4096` | LLM settings |
| `RETENTION_*_DAYS` | | `90` / `365` / `365` | Retention for raw audio, transcripts and summaries (configured only, not yet enforced) |
| `DISABLE_EMBEDDINGS` | | | Set to `true` to skip loading the embedding model (keyword search only) |

The server validates these at startup and exits with a clear error if a required one is missing.

## API reference

All routes except auth, health, share and the billing webhook need `Authorization: Bearer <accessToken>`.

| Method | Route | Description |
|---|---|---|
| GET | `/health` | Service, database and embeddings status |
| POST | `/auth/register` · `/auth/login` · `/auth/refresh` | Authentication |
| POST / GET | `/meetings` | Create (enforces the free-tier limit) / list meetings |
| GET · PATCH · DELETE | `/meetings/:id` | Meeting detail / update / delete |
| POST | `/meetings/:id/start` · `/meetings/:id/stop` | Recording lifecycle |
| POST | `/meetings/:id/audio` | Upload audio for a meeting |
| POST | `/meetings/upload` | Create a meeting and upload its audio in one step |
| POST | `/meetings/:id/transcribe` | Start transcription (runs in the background, rate-limited) |
| POST | `/meetings/:id/extract` | Start AI extraction (runs in the background, rate-limited) |
| PATCH | `/meetings/:id/speakers/:speakerId` | Rename or verify a speaker |
| POST | `/meetings/:id/share` | Create a public share token |
| GET | `/s/:shareToken` | Public HTML summary page |
| POST | `/meetings/:id/export/coda` | Export to Coda |
| POST / GET | `/meetings/:id/chat` | Chat within one meeting / its threads |
| POST / GET | `/chat` | Chat across the organization / its threads |
| GET | `/chat/:threadId` · `/chat-examples` | Thread detail / suggested questions |
| POST | `/search` | Search meetings, transcripts and notes |
| POST / GET / DELETE | `/folders` · `/folders/:id` | Folder management |
| GET | `/audit` | Audit log |
| POST | `/billing/webhook` | RevenueCat webhook (upgrades or downgrades the plan) |

Rate limits: chat allows 20 requests per minute; transcription and extraction allow 5 per minute.

## Data model

The Drizzle schema in `apps/api/src/db/schema/` is split into five areas:

- **core**: `organizations` (plan tier, RevenueCat ID), `users`, `org_memberships`, `devices`
- **meetings**: `meetings`, `folders`, `meeting_participants`, `audio_assets`, `consent_events`
- **intelligence**: `transcripts`, `transcript_segments`, `speakers`, `meeting_notes`, `decisions`, `action_items`, `risk_items`, `topics`, `entity_mentions`, `citation_spans`
- **knowledge**: `knowledge_chunks` (384-dimension pgvector embeddings), `chat_threads`, `chat_messages`, `retrieval_hits`, `chat_answers`
- **operations**: `ai_jobs`, `model_configs`, `export_destinations`, `sync_jobs`, `audit_logs`, `feedback`

## Deployment

**API on Railway.** `railway.json` builds with Nixpacks (`pnpm run build:api`) and starts `node --dns-result-order=ipv4first dist/index.js`, forcing IPv4 because Railway doesn't support IPv6 outbound. Set the environment variables in Railway, and run `pnpm db:migrate` against production yourself, since the server skips migrations when `NODE_ENV=production`.

**Mobile with EAS.** `apps/mobile/eas.json` defines `development`, `preview` (internal Android APK) and `production` profiles:

```bash
cd apps/mobile
eas build --profile preview --platform android
```

Before a production build, point the API URL in `src/services/api.ts` at your deployment and replace the RevenueCat **test** key in `app/_layout.tsx` with your production keys.

## Known limitations & roadmap

- [ ] **Background jobs** run in-process (fire-and-forget). `pg-boss` is installed but not wired up yet, so jobs are lost if the server restarts mid-run.
- [ ] **Billing webhook** doesn't verify RevenueCat's `Authorization` header yet. This is required before production.
- [ ] **Retention** settings are defined but no cleanup job enforces them.
- [ ] **CORS** is open (`origin: '*'`). Restrict it for production.
- [ ] **Mobile configuration**: the API URL and RevenueCat key are hardcoded. Move them to `EXPO_PUBLIC_*` environment variables.
- [ ] **Share page** call-to-action points to a placeholder domain (`yourdomain.com`).
- [ ] **Notion export** is shown on the paywall but only Coda export exists so far.
- [ ] **Search** mixes `ILIKE` and Postgres full-text search; unify it with vector search for hybrid ranking.
- [ ] **Tests and CI** don't exist yet.
- [ ] `fix-db.ts` is a legacy manual patch script. Prefer Drizzle migrations.

---

*Built with Expo, Express, Supabase, Groq and Deepgram.*

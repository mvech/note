# docWiz

CLI-first local knowledge capture tool (pivot in progress), with a longer-term goal of connected topics/themes and optional AI summarization.

## Current Direction (CLI Pivot)

The current implementation focus is a fast command-line note workflow:

- capture notes/tasks/questions/reminders quickly via `note <text> #tags`
- recall notes via list/search/show commands
- preserve local history for later theme/topic summarization with LLMs

### CLI v1 (current iteration)

- `note <text>`: capture a note with free text and hashtags
- `note -`: capture a note from stdin (pipe/heredoc friendly)
- `note ls [limit] [filters...]`: list recent notes, optionally filtered by text and/or hashtags
- `note ls ... --since <duration>`: time-window filtering (`30m`, `2h`, `7d`, `1w`)
- `note ls ... --kind <note|task|reminder|question>`: filter by inferred kind
- `note ls ... --long` / `--json`: human-detailed or script-friendly output
- `note find <query>`: search by text and/or hashtags
- `note find ... --since <duration> --kind <kind>`: filtered search
- `note find ... --long` / `--json`: human-detailed or script-friendly output
- `note show <id|prefix>`: show full note details
- `note show <id|prefix> --json`: machine-readable note output
- `note tags [--json]`: list known tags
- `note summarize ...`: summarize selected notes via an LLM backend (provider-switchable)

Example:

```bash
npm run note -- I need to remember to write an email to AWS #infra #reminder #admin
npm run note -- - <<'EOF'
Need to revisit IAM policy for staging deploys #infra #security
EOF
```

Notes are stored locally in SQLite (using the system `sqlite3` binary). The CLI UX remains the priority while the schema/query layer evolves.

### Use `note` directly (optional local setup)

For local development, you can install the CLI command into your shell path from this repo:

```bash
npm link --workspace @docwiz/notes-cli
note help
echo "Quick piped note #ops" | note
note - <<'EOF'
Multiline note via stdin #journal
EOF
```

This uses a dev-friendly wrapper and does not require a prebuild step.

## Legacy / Earlier Prototype Direction

The sections below describe the earlier web-editor and document-sync prototype architecture. They remain as reference context while the CLI pivot is implemented and the README is revised incrementally.

## Scope and Decisions (v1)

- Deployment model: single tenant.
- Editing model: mirror-first.
- Source connectors: start with Google Drive, then add OneDrive.
- Realtime collaboration: out of scope for v1.
- Compliance hardening: out of scope for v1 (keep audit-friendly logs).
- Frontend stack: React + TypeScript.
- Backend stack: TypeScript.
- Runtime: Dockerized for local development and CI.

## Product Direction

The system is intentionally information-first, not file-first:

- Keep source files in user cloud storage.
- Normalize documents into a canonical block/entity graph.
- Build AI operations (search, summarize, generalize, edit) on top of that graph.
- Allow controlled write-back to source providers after human review.

## High-Level Architecture

```mermaid
flowchart LR
  UI[React Web App] --> BFF[API/BFF Service]
  BFF --> DOC[Document Service]
  BFF --> KB[Knowledge Service]
  BFF --> SYNC[Sync Service]
  BFF --> ASYNC[In-Process Async Runner]

  SYNC --> CLOUD[Google Drive API / OneDrive API]
  DOC --> PG[(Postgres)]
  KB --> PG
  KB --> VEC[(pgvector)]
  DOC --> FS[(Local Filesystem Storage)]
```

## Core Services

- `frontend` (React + TypeScript):
  - Notion-like block editor UI.
  - Search, topic pages, AI assistant panel.
  - Diff/approve/publish workflows.
- `api` (TypeScript):
  - API gateway/BFF.
  - Auth/session handling.
  - Coordinates document, sync, and knowledge operations.
- `in-process async runner` (TypeScript, within API for v1):
  - Lightweight background tasks for sync, chunking, embedding, summarization.
- `postgres`:
  - System of record + `pgvector` extension.
- `local filesystem storage`:
  - Raw source snapshots and artifacts under `./data`.

## Data Model (Minimum)

- `sources`: connected provider accounts + sync cursor state.
- `sync_mappings`: provider file IDs mapped to internal documents.
- `documents`: logical documents in app namespace.
- `document_versions`: immutable revisions (source sync, human edits, AI edits).
- `blocks`: normalized block tree per version.
- `chunks`: retrieval chunks derived from blocks.
- `embeddings`: vectors linked to chunks with model metadata.
- `entities`: extracted topics/concepts.
- `relations`: entity-to-entity and entity-to-document links.
- `jobs`: async processing state.
- `audit_events`: edit, summarize, publish, conflict actions.

## Key Workflows

### 1. Ingest and Index

1. Sync service detects source changes (webhook/poll).
2. Import file and normalize into canonical blocks.
3. Create new `document_version`.
4. Chunk and embed content.
5. Refresh entity extraction and relation graph.

### 2. Knowledge Query

1. User asks a question from selected scope.
2. Retrieve relevant chunks/entities.
3. Generate answer grounded in retrieved context.
4. Return citations linked to source version/chunk.

### 3. AI Edit (Mirror-First)

1. User requests edit/rewrite.
2. System creates draft `document_version`.
3. UI shows block-level diff.
4. User approves draft.
5. Optional publish-back to cloud provider.

### 4. Publish Back with Conflict Handling

1. Check source revision token.
2. If unchanged, push update.
3. If changed, mark conflict and require merge/rebase in app.

## Repository Layout (Target)

```text
.
├── README.md
├── docker-compose.yml
├── .env.example
├── apps/
│   ├── frontend/           # React + TypeScript
│   ├── api/                # TypeScript BFF/API
│   ├── workers/            # Optional local worker process (no Redis required)
│   └── notes-cli/          # CLI note capture/retrieval tool (pivot in progress)
├── packages/
│   ├── shared-types/       # shared TS types/contracts
│   ├── eslint-config/
│   └── tsconfig/
├── infra/
│   ├── postgres/
│   └── migrations/
└── scripts/
    ├── dev-check.sh
    └── ci-check.sh
```

## Dockerization Strategy

Use a single `docker-compose.yml` for local development:

- `frontend`: React dev server.
- `api`: TypeScript API server.
- `postgres`: with `pgvector`.
- Local file artifacts are stored under `./data` on disk.

All services run in containers so local, CI, and teammate environments are consistent.

## Getting Started

## CLI Quick Start (Current Pivot)

```bash
npm run note -- I need to remember to write an email to AWS #infra #reminder #admin
npm run note -- - <<'EOF'
Capture from stdin #ideas
EOF
npm run note -- ls
npm run note -- ls #infra
npm run note -- ls 5 aws #infra
npm run note -- ls --kind reminder --since 7d
npm run note -- ls --long --kind reminder
npm run note -- find aws #infra
npm run note -- find deploy #infra --kind question
npm run note -- find aws --json
npm run note -- summarize #infra --since 7d --provider ollama
```

Default local storage path:

- `workspace/notes/notes.sqlite` (override with `DOCWIZ_NOTE_STORE_PATH`)

Kind inference (from tags):

- `#task` -> `task`
- `#reminder` -> `reminder`
- `#question` -> `question`
- otherwise -> `note`

## LLM Summarization (Provider-Switchable)

LLM commands (current):

- `note summarize [limit] [filters...] [--since Nd] [--kind K] [--provider P] [--model M] [--preset PRESET] [--prompt TEXT] [--save] [--json]`
- `note summaries [limit] [--json]`
- `note summary <id|prefix> [--json]`
- `note themes [limit] [filters...] [--since Nd] [--kind K] [--provider P] [--model M] [--prompt TEXT] [--save] [--json]`
- `note llm doctor [--provider P] [--model M] [--json]`

Supported providers:

- `ollama` (local)
- `openai`
- `gemini`

Provider selection:

- set `DOCWIZ_LLM_PROVIDER`
- or pass `--provider ollama|openai|gemini`

Examples:

```bash
# Local ollama
DOCWIZ_LLM_PROVIDER=ollama npm run note -- summarize #infra --since 7d

# Override provider/model per command
npm run note -- summarize --provider ollama --model llama3.1:8b #infra

# JSON output for scripting
npm run note -- summarize #infra --since 7d --provider ollama --json

# Persist a summary and recall it later
npm run note -- summarize #infra --since 7d --provider gemini --save --json
npm run note -- summaries
npm run note -- summary <id>

# Extract themes (JSON requested from model; parser tolerates fenced ```json blocks)
npm run note -- themes #infra --provider gemini --save --json

# Check provider connectivity/config
npm run note -- llm doctor --provider gemini --json
```

CLI env loading:

- The CLI auto-loads repo-local `.env` and `.env.local` (without overriding already-exported shell vars).
- This makes `GEMINI_API_KEY` / `OPENAI_API_KEY` available to `note` without manually sourcing files in normal local use.

Environment variables by provider:

- Ollama:
  - `DOCWIZ_LLM_PROVIDER=ollama`
  - `OLLAMA_BASE_URL` (optional, default `http://127.0.0.1:11434`)
  - `DOCWIZ_LLM_MODEL` or `DOCWIZ_OLLAMA_MODEL` (optional)
- OpenAI:
  - `DOCWIZ_LLM_PROVIDER=openai`
  - `OPENAI_API_KEY` (required)
  - `OPENAI_BASE_URL` (optional)
  - `DOCWIZ_LLM_MODEL` or `OPENAI_MODEL` (optional)
- Gemini:
  - `DOCWIZ_LLM_PROVIDER=gemini`
  - `GEMINI_API_KEY` (required)
  - `GEMINI_BASE_URL` (optional)
  - `DOCWIZ_LLM_MODEL` or `GEMINI_MODEL` (optional)

## 1) Prerequisites

- Docker Desktop (or Docker Engine + Compose plugin).
- Node.js only if you want to run host-side lint/test commands; not required for containerized flow.

## 2) Environment

Create `.env` from `.env.example` and set at least:

```bash
GOOGLE_CLIENT_ID=...
GOOGLE_CLIENT_SECRET=...
SESSION_SECRET=...
POSTGRES_DB=docwiz
POSTGRES_USER=postgres
POSTGRES_PASSWORD=...
DATABASE_URL=postgres://postgres:...@postgres:5432/docwiz
LOCAL_STORAGE_PATH=/workspace/data
LLM_API_KEY=...
```

## 3) Boot the Stack

```bash
docker compose up --build
```

## 4) Apply Migrations

```bash
docker compose exec api npm run db:migrate
```

## 5) Run Seed/Smoke Checks

```bash
docker compose exec api npm run db:seed
docker compose exec api npm run test:smoke
```

## Testability and Closed Feedback Loop

A closed feedback loop means every change can be validated quickly and repeatedly before merge.

Required feedback loop gates:

1. Type checking.
2. Unit tests.
3. Integration tests (API + DB).
4. End-to-end smoke tests (UI + API happy path).
5. Lint/format checks.

Recommended command contract:

```bash
# Run inside containers for consistency
npm run typecheck
npm run lint
npm run test
npm run test:integration
npm run test:e2e
```

Single-command local gate (example):

```bash
./scripts/dev-check.sh
```

Expected `dev-check.sh` behavior:

1. Fail fast on first error.
2. Run typecheck/lint/unit tests for all TS packages.
3. Run API integration tests against dockerized Postgres.
4. Run frontend e2e smoke test against running stack.
5. Exit non-zero on any failure.

CI gate should mirror local checks exactly (`./scripts/ci-check.sh`) to avoid "works locally" drift.

## Initial API Surface (v1)

- `POST /auth/google/connect`
- `POST /sync/google/run`
- `GET /documents`
- `GET /documents/:id`
- `POST /documents/:id/ai/summarize`
- `POST /documents/:id/ai/edit-draft`
- `POST /documents/:id/publish`
- `GET /knowledge/search?q=...`
- `POST /knowledge/ask`

## Frontend UX Modules (v1)

- Document editor (block-based).
- Knowledge search with citations.
- Topic cards (auto-generated concept pages).
- AI panel for summarize/Q&A/edit draft.
- Review queue for draft approval and publish conflicts.

## Non-Goals (v1)

- Multi-tenant architecture.
- Full enterprise policy/audit controls.
- Realtime multi-user collaboration.
- Deep provider parity beyond first connector.

## Next Implementation Milestones

1. Scaffold monorepo and Docker services.
2. Implement Google Drive OAuth + pull sync.
3. Canonical block model and document rendering.
4. Retrieval pipeline (chunk + embed + search + citations).
5. AI summarize/Q&A.
6. AI draft edit + diff approval.
7. Publish-back + conflict handling.
8. Add OneDrive connector via same sync interface.

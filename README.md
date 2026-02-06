# docWiz

Information-first document intelligence platform with a Notion-like web editor, cloud document sync, and an AI knowledge layer.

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

  SYNC --> CLOUD[Google Drive API / OneDrive API]
  DOC --> PG[(Postgres)]
  KB --> PG
  KB --> VEC[(pgvector)]
  DOC --> OBJ[(Object Storage)]

  SYNC --> Q[Queue]
  KB --> Q
  DOC --> Q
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
- `workers` (TypeScript):
  - Background jobs for sync, chunking, embedding, summarization.
- `postgres`:
  - System of record + `pgvector` extension.
- `redis`:
  - Queue backend.
- `object storage` (S3-compatible):
  - Raw source snapshots and artifacts.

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
│   └── workers/            # TypeScript background jobs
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
- `workers`: queue consumers.
- `postgres`: with `pgvector`.
- `redis`: queue broker.
- `minio` (optional): S3-compatible storage for local artifacts.

All services run in containers so local, CI, and teammate environments are consistent.

## Getting Started

## 1) Prerequisites

- Docker Desktop (or Docker Engine + Compose plugin).
- Node.js only if you want to run host-side lint/test commands; not required for containerized flow.

## 2) Environment

Create `.env` from `.env.example` and set at least:

```bash
GOOGLE_CLIENT_ID=...
GOOGLE_CLIENT_SECRET=...
SESSION_SECRET=...
DATABASE_URL=postgres://postgres:postgres@postgres:5432/docwiz
REDIS_URL=redis://redis:6379
S3_ENDPOINT=http://minio:9000
S3_ACCESS_KEY=minio
S3_SECRET_KEY=minio123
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
3. Integration tests (API + DB + queue).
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
3. Run API integration tests against dockerized Postgres/Redis.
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


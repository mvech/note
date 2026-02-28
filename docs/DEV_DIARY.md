# Development Diary

Agent-facing log of work performed, decisions made, and rationale.

## 2026-02-28 - Markdown-First Knowledge Hub Indexing (Minimal UX v1)

### Tasks

- Created feature branch `codex/markdown-first-indexing-v1` from `develop`.
- Added markdown indexing module for headings, links, and task list extraction.
- Wired markdown indexing into:
  - `note <text>` capture
  - `note import md`
  - `note edit`
- Added link resolution for:
  - `note://<item-id>#anchor`
  - relative/absolute markdown path links against imported `sourceUri`
- Added new command: `note links <id|prefix> [--json]`.
- Added unit + integration tests for markdown indexing and link/backlink behavior.
- Updated README and CHANGELOG to reflect markdown-first linking model and command usage.

### Decisions

- Kept UX minimal by adding exactly one new command (`note links`) while leaving existing `show/ls/find` behavior unchanged.
- Stored markdown graph data in `items.metadata_json` under `markdownIndex` (versioned) to avoid schema/table expansion.
- Re-resolved markdown links after each `import md` batch so references between files imported in the same run are captured.

### Tradeoffs

- Backlinks are currently computed at query-time by scanning workspace item metadata. This avoids migration complexity now, at the cost of linear scan overhead as item counts grow.
- Markdown parsing uses resilient pattern-based extraction (no strict validation). This keeps capture/import fast and non-blocking but does not enforce template correctness.

### Verification

- Ran full gate:
  - `npm run typecheck` ✅
  - `npm run lint` ✅
  - `npm run test` ✅
  - `npm run build` ✅
- Confirmed new integration scenarios:
  - path-link backlinks across imported docs
  - `note://` backlinks after edit
  - `note links` ambiguity and not-found parity with `note show`

## 2026-02-25 - Process Rules + CLI Pivot Start

### Tasks

- Added repo workflow rules in `AGENTS.md`.
- Added `CHANGELOG.md` (human-readable develop history scaffold).
- Started CLI notes pivot planning and implementation branch.

### Decisions

- New direction is a CLI-first note-taking tool with fast capture UX (`note <text> #tags`).
- v1 scope (agreed): capture, list, find, show, hashtag parsing, local storage, tests.
- Preserve feature plans and decisions in repo docs/diary for future recall.
- Continue using feature branches and keep `develop` clean via squash + explicit merge workflow.

### Constraints / Observations

- Runtime does not provide built-in `node:sqlite` (`ERR_UNKNOWN_BUILTIN_MODULE`).
- SQLite may require adding a dependency; if blocked by environment/package availability, use a local-file storage fallback behind a storage abstraction and revisit SQLite in the next iteration.

### Planned Implementation (CLI v1)

1. Create a new CLI workspace package (TypeScript).
2. Implement `note <text>` capture with hashtag parsing.
3. Implement `note ls`, `note find <query>`, `note show <id>`.
4. Add unit tests (parser) and integration tests (CLI + storage).
5. Update `README.md` to document CLI usage and pivot context.

### Progress Update (same day)

- Created `apps/notes-cli` workspace package (TypeScript CLI).
- Implemented commands:
  - `note <text>`
  - `note ls [limit]`
  - `note find <query>`
  - `note show <id|prefix>`
  - `note tags`
- Added hashtag parsing and local file-backed storage abstraction (`workspace/notes/notes.json` by default).
- Added unit tests (parser) and integration tests (CLI capture/list/find/show flow).
- Added root script shortcut: `npm run note -- ...`
- Updated `README.md` to reflect CLI pivot and quick start commands.

### Test Results

- `npm run typecheck --workspace @docwiz/notes-cli` ✅
- `npm run lint --workspace @docwiz/notes-cli` ✅
- `npm run test --workspace @docwiz/notes-cli` ✅
- `npm run note -- help` (smoke) ✅

### Follow-up Decisions for Next Iteration

- Keep the CLI UX stable while iterating on storage internals.
- Revisit SQLite after validating package/runtime options in this environment.
- Next UX iteration should likely refine output formatting and query/filter ergonomics.

## 2026-02-25 - CLI UX Iteration (Recall + Direct Command)

### Tasks

- Improved `note ls` to support text/tag filters with optional leading limit.
- Added direct CLI wrapper (`bin/note.mjs`) so local `npm link` provides `note` without prebuild.
- Updated README with `npm link` setup and expanded CLI examples.

### Decisions

- Keep `find` command for explicit search, but allow lightweight filtered recall through `ls`.
- Use a dev wrapper that launches `src/index.ts` via `tsx` for local usability; keep this as a development convenience while iterating.

### Test Results

- Added integration coverage for:
  - `note ls #tag`
  - `note ls <limit> <text> #tag`
  - wrapper binary help invocation

## 2026-02-25 - CLI UX Iteration (Stdin Capture)

### Tasks

- Added stdin capture support for shell-native workflows:
  - `note -`
  - `echo \"...\" | note` (no args + piped stdin)
- Updated CLI usage/help text and README examples.
- Added integration coverage for stdin capture through the real wrapper binary.

### Decisions

- Implement stdin capture in `src/index.ts` (entrypoint), not in `runCli`, to keep command logic focused on parsed argv behavior.
- Preserve existing `note <text>` capture path as the primary UX while adding stdin as an ergonomic complement.

### Test Results

- Added wrapper integration test for piped stdin + `note -` capture and subsequent `ls #tag` recall.

## 2026-02-25 - Phase 1 + 2 Slice (Filters, Kinds, SQLite Backend)

### Tasks

- Added Phase 1 CLI recall improvements:
  - `--since` filters for `ls` and `find`
  - `--kind` filters for `ls` and `find`
  - kind display in list/show output
  - explicit ambiguous prefix handling in `show`
- Added kind inference from tags (`#task`, `#reminder`, `#question`).
- Implemented Phase 2 storage abstraction with two backends:
  - file-backed JSON store (existing, retained)
  - SQLite-backed store using system `sqlite3` CLI (new default path `.sqlite`)
- Added SQLite integration coverage and real wrapper CLI smoke runs.
- Updated README for new flags, kind inference, and default storage backend.

### Decisions

- Use system `sqlite3` binary instead of npm SQLite dependency to avoid dependency/network friction in this environment.
- Keep JSON backend available for compatibility and testing, with backend selection inferred from file extension (`.json` vs `.sqlite`) or `DOCWIZ_NOTE_STORE_BACKEND`.
- Apply `--since`/`--kind` filtering in the CLI layer after store retrieval to keep the store interface simple while iterating.

### Notes / Follow-ups

- `show` now reports ambiguity and lists candidates instead of failing silently on non-unique prefixes.
- SQLite backend currently performs text/tag filtering in-process (via `listAll` + filter); can move more filtering into SQL later if needed.

### Test Results

- `notes-cli` typecheck/lint/tests all pass after the Phase 1 + 2 changes.
- Real CLI commands executed successfully against SQLite-backed storage:
  - capture
  - `ls --kind`
  - `ls --since ... #tag`
  - `find ... --kind`

## 2026-02-25 - Simplification Decision (SQLite Only) + Output Modes

### Tasks

- Removed JSON backend support and backend-selection logic.
- Simplified storage layer to SQLite-only (`SqliteNoteStore`).
- Added output modes for recall commands:
  - `--long` for `ls` / `find`
  - `--json` for `ls` / `find` / `show` / `tags`
- Updated tests to SQLite-only and added output mode coverage.
- Updated README to reflect SQLite-only development mode and output flags.

### Decisions

- During active development, supporting multiple backends is unnecessary overhead and increases ambiguity.
- SQLite-only is now the single source of truth for notes storage in this phase.
- Keep filtering in the CLI layer for now; optimize query pushdown later if performance becomes a problem.

### Notes

- Added SQLite busy timeout (`.timeout 2000`) to reduce transient lock errors from near-concurrent CLI invocations.
- Real CLI smoke testing surfaced duplicate-tag display in list output; formatter was adjusted to avoid showing inline hashtags twice.

### Test Results

- `notes-cli` typecheck/lint/tests pass after SQLite-only simplification and output-mode additions.

## 2026-02-25 - LLM Provider Switching + `note summarize`

### Tasks

- Added provider abstraction for:
  - `ollama`
  - `openai`
  - `gemini`
- Implemented provider/config resolution from env plus CLI overrides (`--provider`, `--model`).
- Added first LLM command: `note summarize`
  - reuses note selection filters (`--since`, `--kind`, query/tags, optional limit)
  - supports `--json` output
- Added provider-layer tests with mocked `fetch` for Ollama/OpenAI/Gemini request flows.
- Added CLI integration tests for summarize:
  - missing provider error path
  - mocked ollama summarization path
- Updated README with LLM setup and usage examples.

### Decisions

- Start with a single high-value LLM command (`summarize`) before adding themes/related/embeddings.
- Keep provider selection in a dedicated module so future commands reuse the same backend switching logic.
- Use env vars as the baseline configuration and allow per-command overrides for experimentation.

### Notes / Follow-ups

- Provider tests are mocked; real OpenAI/Gemini smoke tests are not run in this environment (requires credentials/network).
- Ollama is installed locally on this machine, so a local smoke test may be possible if a model is available and the service is running.

### Test Results

- `notes-cli` typecheck/lint/tests pass with new LLM provider layer and summarize command.

## 2026-02-25 - LLM Persistence, Themes, Doctor, and Local Env Autoload

### Tasks

- Added persisted summary storage in SQLite:
  - `summaries`
  - `summary_notes`
- Implemented summary persistence and recall commands:
  - `note summarize ... --save`
  - `note summaries`
  - `note summary <id|prefix>`
- Added theme extraction command:
  - `note themes ... [--save]`
  - stores theme runs in SQLite (`theme_runs`, `theme_run_notes`) when parseable
- Added provider health command:
  - `note llm doctor`
- Added prompt presets for summaries:
  - `summary`
  - `weekly-review`
  - `action-items`
- Added CLI auto-loading for repo-local `.env` and `.env.local` in `src/index.ts`.
- Expanded integration coverage for:
  - `summarize --save` + `summaries` + `summary`
  - `themes --save` with fenced JSON output

### Decisions

- Persist LLM outputs in SQLite now (before embeddings/related-notes) to make summaries/themes queryable and reproducible.
- Keep theme storage as "theme runs" (raw output + parsed themes + linked notes) rather than a normalized long-lived taxonomy at this stage.
- Make the themes JSON parser tolerant of fenced markdown code blocks because real Gemini responses may wrap JSON in ```json fences even when prompted otherwise.
- Auto-load `.env` / `.env.local` in the CLI entrypoint, but never override already-exported shell env vars.

### Notes

- Live Gemini smoke runs validated:
  - `note llm doctor --provider gemini --json`
  - `note summarize '#infra' --since 7d --provider gemini --save --json`
  - `note summaries --json`
  - `note summary <id> --json`
  - `note themes '#infra' --provider gemini --save --json`
- A live smoke run exposed a security issue where `llm doctor --json` returned the Gemini endpoint with the API key in the query string; this was fixed by redacting the displayed endpoint (request still includes key internally).
- A live smoke run also exposed fenced JSON output from Gemini; parser was updated and re-verified live.

### Test Results

- `npm run typecheck --workspace @docwiz/notes-cli` passed
- `npm run lint --workspace @docwiz/notes-cli` passed
- `npm run test --workspace @docwiz/notes-cli` passed (17 tests)

## 2026-02-25 - Hard Cleanup After CLI Pivot

### Tasks

- Removed legacy web-stack code and infrastructure:
  - `apps/api`
  - `apps/frontend`
  - `apps/workers`
  - `packages/*`
  - `infra/*`
  - `docker-compose.yml`
  - legacy tracked `.env`
  - legacy `data/.gitkeep`
- Simplified root workspace configuration to CLI-only (`apps/notes-cli`).
- Removed obsolete root scripts for frontend/API/dev-db flows.
- Simplified `scripts/dev-check.sh` to CLI-only gate (`typecheck`, `lint`, `test`).
- Rebuilt `package-lock.json` after workspace deletion (`npm install`).
- Rewrote `README.md` and `.env.example` for the CLI product.

### Decisions

- Do a hard delete instead of archiving the old stack to reduce confusion and maintenance overhead after the pivot.
- Keep the existing repo/workflow files (`AGENTS.md`, `CHANGELOG.md`, `docs/DEV_DIARY.md`) and root TypeScript base config, but remove legacy path aliases tied to deleted packages.
- Keep `scripts/ci-check.sh` and `scripts/dev-check.sh`, but make them CLI-focused so the testing loop remains stable and explicit.

### Notes

- `.env.local` remains ignored and is the preferred place for local LLM provider keys.
- `README.md` no longer documents the old web editor architecture or Docker setup.

### Follow-up

- If we add packaging/distribution next (npm global install, binary packaging), revisit root `build` and `ci-check.sh` to include those artifacts explicitly.

## 2026-02-25 - Housekeeping Commands (`note rm`, `note edit`)

### Tasks

- Added `note rm <id|prefix>` with:
  - prefix resolution / ambiguity handling
  - confirmation prompt by default
  - `--yes` / `-y` for non-interactive use
  - optional `--json` output
- Added `note edit <id|prefix>` with:
  - `$VISUAL` / `$EDITOR` editor workflow (fallback `vi`)
  - temp-file edit roundtrip
  - no-op detection
  - empty-edit rejection
  - tag/kind re-parsing and `updatedAt` update on save
- Added SQLite store mutations:
  - `updateNote(...)`
  - `deleteNote(...)`
- Added integration coverage for delete and edit command behavior.

### Decisions

- Keep delete confirmation in the CLI (not store layer) so storage remains non-interactive and reusable.
- Add small dependency injection seams in `runCli(...)` for confirmation/editor behavior to keep integration tests deterministic without spawning real editors.
- On delete, also remove rows from `note_tags`, `summary_notes`, and `theme_run_notes`; summaries/theme runs remain as historical artifacts, but note links are cleaned up.

### Test Results

- `npm run typecheck --workspace @docwiz/notes-cli` passed
- `npm run lint --workspace @docwiz/notes-cli` passed
- `npm run test --workspace @docwiz/notes-cli` passed (21 tests)

## 2026-02-26 - Items Foundation (Parallel to Notes) + Markdown Import

### Tasks

- Added parallel `items` storage foundation in SQLite:
  - `items`
  - `item_tags`
- Added item store methods:
  - `addItem(...)`
  - `listItems()`
  - `findItems(query)`
  - `getItemById(...)`
- Added CLI commands:
  - `note import md <file|dir> [--json]`
  - `note items ls ...`
  - `note items show <id|prefix>`
- Added markdown import behavior:
  - recursive directory import for `*.md`
  - item title derived from first markdown heading (`# ...`)
  - tag extraction from markdown content
  - source provenance (`sourceType=import_md`, `sourceUri=<absolute path>`)
- Added integration coverage for import + item list/show flows.

### Decisions

- Keep `items` additive and parallel to existing `notes` for this slice (no migration yet).
- Keep existing note commands and LLM commands unchanged to avoid breaking the current daily workflow.
- Reuse in-process text/tag filtering for items (same pattern as notes) until scale/performance justifies SQL pushdown.
- For imports, store raw markdown as-is in `items.content` and derive title/tags separately.

### Test Results

- `npm run typecheck --workspace @docwiz/notes-cli` passed
- `npm run lint --workspace @docwiz/notes-cli` passed
- `npm run test --workspace @docwiz/notes-cli` passed (24 tests)
- `npm run check` passed (`dev-check passed`)

### Smoke Validation

- Real CLI wrapper run succeeded for:
  - `note import md <dir> --json`
  - `note items ls --json`
  - `note items show <id> --json`

### Follow-up (same slice)

- Added markdown import dedupe in CLI import path:
  - skip when an existing `import_md` item matches `sourceUri + fileHashSha256`
  - changed files import as a new snapshot
- Store import file hash in `items.metadataJson` for imported markdown items.
- Verified against a real Notion export re-import:
  - `importedCount=0`
  - `skippedCount=41`

## 2026-02-26 - Direct Switch: `note` Commands Now Use `items(kind=note)`

### Tasks

- Switched note capture path (`note <text>`) to write `items(kind=note)` instead of legacy `notes`.
- Switched note command flows to item-backed notes:
  - `note ls`
  - `note find`
  - `note show`
  - `note edit`
  - `note rm`
  - `note tags`
- Kept user-facing note UX unchanged while changing storage backend.
- Added `note migrate notes-to-items [--json]` for one-time migration of legacy `notes` rows.
- Made migration idempotent by storing `migratedFromLegacyNoteId` in item metadata and skipping already-migrated rows.
- Updated summary retrieval compatibility so saved summaries can resolve linked notes from both legacy `notes` and new note-items.

### Decisions

- Accept direct switch during development (no shadow mode) to reduce continued split-model complexity.
- Preserve legacy `notes` tables temporarily only for migration and compatibility reads.
- Keep `items.kind='note'` as the broad item type and infer note subtype (`note/task/reminder/question`) from tags.

### Test Results

- `npm run typecheck --workspace @docwiz/notes-cli` passed
- `npm run lint --workspace @docwiz/notes-cli` passed
- `npm run test --workspace @docwiz/notes-cli` passed (26 tests)

## 2026-02-26 - CLI UX Cleanup: Remove `note items` Namespace

### Tasks

- Removed `note items ls` and `note items show` from the CLI surface.
- Unified command UX under:
  - `note ls`
  - `note find`
  - `note show`
  - `note edit`
  - `note rm`
- Kept `note <text>` as the fast default note capture path.
- Updated `show`/`edit`/`rm` to work across all item types (notes, imported documents, etc.).
- Updated tests to reflect unified item-backed output and ambiguity messaging.
- Updated `README.md` examples and command reference to remove `note items ...`.

### Decisions

- Treat `items` as an internal model, not a user-facing command namespace.
- Keep note-specific subtype UX (`task`, `reminder`, `question`) available via `--kind` filters, while item JSON remains canonical (`kind: "note"` for note items).
- Allow editing/removing imported documents and other item kinds to support a living knowledge base instead of a read-only import archive.

### Test Results

- `npm run typecheck --workspace @docwiz/notes-cli` passed
- `npm run lint --workspace @docwiz/notes-cli` passed
- `npm run test --workspace @docwiz/notes-cli` passed (27 tests)

## 2026-02-26 - Remove Legacy `notes` Compatibility (Development Cleanup)

### Tasks

- Removed legacy `note migrate notes-to-items` CLI command.
- Removed legacy `notes` / `note_tags` table initialization from SQLite store setup.
- Removed unused legacy note-store methods and types (`add/listAll/find/getById/updateNote/deleteNote`).
- Removed summary note resolution fallback to legacy `notes`; summaries now resolve note links from item-backed notes only.
- Deleted migration integration coverage and updated docs to remove migration instructions.

### Decisions

- Drop backward compatibility for legacy `notes` tables entirely because all active data has already been migrated and the project is still in development.
- Keep `summary_notes` / `theme_run_notes` table names unchanged for now (they still link to note-item IDs), to avoid churn without user-visible benefit.

### Test Results

- `npm run typecheck --workspace @docwiz/notes-cli` passed
- `npm run lint --workspace @docwiz/notes-cli` passed
- `npm run test --workspace @docwiz/notes-cli` passed (27 tests; includes regression coverage for removed `migrate` command)
- `npm run check` passed (`dev-check passed`)

### Notes

- Added an explicit `note migrate` rejection path after command removal to prevent accidental note capture (`note migrate ...` would otherwise fall through to default note creation).

## 2026-02-26 - LLM Query Kind Fix (`--kind document`)

### Tasks

- Fixed `note summarize` / `note themes` option parsing so `--kind` accepts item kinds (for example `document`) in addition to note subtypes.
- Updated LLM selection flow to apply item-level filters for summarize/themes and then map selected items into the LLM input shape.
- Widened stored `kindFilter` typing for summaries/theme runs to retain item-kind filters in persisted metadata.
- Added integration coverage for `note summarize --kind document --json` using mocked provider responses.
- Updated README examples for document summarization.

### Test Results

- `npm run typecheck --workspace @docwiz/notes-cli` passed
- `npm run lint --workspace @docwiz/notes-cli` passed
- `npm run test --workspace @docwiz/notes-cli` passed (28 tests)

## 2026-02-26 - Rename Link Tables to Item Terminology

### Tasks

- Renamed summary/theme link storage to item terminology in active schema:
  - `summary_notes(note_id)` -> `summary_items(item_id)`
  - `theme_run_notes(note_id)` -> `theme_run_items(item_id)`
- Updated all write/delete/read paths in the SQLite store to use new table/column names.
- Added init-time compatibility migration:
  - if old tables exist, link rows are copied into new tables with `INSERT OR IGNORE`.
- Added integration coverage that seeds legacy `summary_notes` and verifies `note summary` resolves linked notes after automatic migration.
- Updated README storage notes.

### Decisions

- Keep migration non-destructive (copy-only) and idempotent; do not drop old tables automatically during init.
- Keep `noteIds` naming in API payloads for now to avoid larger interface churn; these represent note-like item IDs.

### Test Results

- `npm run check` passed (`dev-check passed`)
- Includes integration validation for automatic migration from legacy `summary_notes` link rows.

## 2026-02-26 - README: General `jq` Workflows for JSON Output

### Tasks

- Added a general-purpose README section for `--json` + `jq` usage patterns.
- Included examples for:
  - filtering by tags
  - filtering by `sourceUri` fragments
  - field projection (`id/kind/title`)
  - grouping and counting by kind/tags
  - exporting filtered results
  - safe bulk-delete flow (preview ids, then delete)

### Decisions

- Keep this as a general JSON workflow section rather than a cleanup-only section so users can reuse patterns for review, audit, export, and maintenance tasks.

### Test Results

- `npm run check` passed (`dev-check passed`)

## 2026-02-26 - Workspace Foundation (Top-Level Hierarchy)

### Tasks

- Added workspace model and commands:
  - `note ws ls`
  - `note ws create <name>`
  - `note ws use <slug>`
  - `note ws current`
- Added active workspace config management (local file):
  - reads/writes `~/.config/docwiz/config.json`
  - env override for tests via `DOCWIZ_NOTE_CONFIG_PATH`
- Added SQLite workspace schema:
  - new `workspaces` table
  - `workspace_id` on `items`, `summaries`, and `theme_runs`
- Added startup migration for existing databases:
  - adds missing `workspace_id` columns (default `default`)
  - ensures default workspace row exists
  - backfills empty/null workspace ids
- Scoped all item/summarization/theme operations to the active workspace.
- Added integration coverage for workspace create/use/current and listing isolation.

### Decisions

- Keep workspace selection explicit via `note ws use ...`; no per-command `--ws` override in this first slice.
- Scope read/update/delete by workspace id to avoid cross-workspace collisions on id prefixes.
- Keep existing LLM command UX unchanged while applying active-workspace scoping behind the scenes.

### Test Results

- `npm run typecheck --workspace @docwiz/notes-cli` passed
- `npm run lint --workspace @docwiz/notes-cli` passed
- `npm run test --workspace @docwiz/notes-cli` passed (30 tests)
- `npm run check` passed (`dev-check passed`)

### Smoke Validation

- Real CLI workspace flow validated with temp DB/config:
  - `note ws current --json` -> `default`
  - `note ws create "Team Ops"` -> `team-ops`
  - `note ws use team-ops`
  - `note "hello team #ops"` and `note ls --json` scoped correctly in active workspace

## 2026-02-26 - Housekeeping: Move + Archive/Unarchive

### Tasks

- Added workspace move command:
  - `note mv <id|prefix> --to <workspace-slug> [--json]`
- Added archive lifecycle commands:
  - `note archive <id|prefix> [--json]`
  - `note unarchive <id|prefix> [--json]`
- Added archive visibility controls for browse/search:
  - `note ls ... --archived|--all`
  - `note find ... --archived|--all`
- Added `archived_at` to `items` schema with startup migration for existing DBs.
- Updated store APIs for visibility-scoped list/find and added `moveItem` / `archiveItem` / `unarchiveItem`.
- Added integration coverage:
  - move between workspaces
  - archive/unarchive visibility behavior
- Updated README usage documentation.

### Decisions

- Keep archived items addressable by `show/edit/rm` in active workspace; only `ls/find` default to active-only.
- Avoid bulk-specific CLI commands; use `--json` + `jq` pipelines for bulk maintenance.

### Test Results

- `npm run typecheck --workspace @docwiz/notes-cli` passed
- `npm run lint --workspace @docwiz/notes-cli` passed
- `npm run test --workspace @docwiz/notes-cli` passed (32 tests)
- `npm run check` passed (`dev-check passed`)

### Smoke Validation

- Real CLI housekeeping flow validated with temp DB/config:
  - `note archive <id>` hides from default `ls` and appears in `ls --archived`
  - `note unarchive <id>` returns item to active listing
  - `note mv <id> --to <workspace>` moves item between workspace-scoped listings

## 2026-02-26 - README: `jq` Basics Cheat Sheet

### Tasks

- Added a concise `jq` basics section to README for users new to `jq`.
- Included core operators and patterns:
  - pretty-print
  - field access
  - array iteration
  - filtering with `select`
  - projection
  - counting
  - grouping
  - raw output mode (`-r`)
- Added one note-specific pipeline example (`ls --json` -> `jq` -> `xargs note show`).

### Decisions

- Keep the cheat sheet short and practical; avoid deep `jq` theory in core docs.
- Keep advanced cleanup examples in the existing JSON workflow section.

### Test Results

- `npm run check` passed (`dev-check passed`)

## 2026-02-26 - Workspace Interactive Selector (`note ws use`)

### Tasks

- Added interactive workspace selection when running `note ws use` without a slug.
- Kept existing explicit flow unchanged:
  - `note ws use <workspace-slug>`
- Added dependency-injected integration coverage for non-TTY-safe testing of interactive selection logic.
- Updated README workspace usage examples.

### Decisions

- Implemented a dependency-light numbered selector (readline prompt) instead of a heavier arrow-key UI dependency.
- In non-interactive contexts or canceled selection, return a clear cancellation error instead of guessing.

### Test Results

- `npm run typecheck --workspace @docwiz/notes-cli` passed
- `npm run lint --workspace @docwiz/notes-cli` passed
- `npm run test --workspace @docwiz/notes-cli` passed (33 tests)
- `npm run check` passed (`dev-check passed`)

## 2026-02-27 - Arrow-Key Interactive Selection for Item Commands

### Tasks

- Upgraded interactive selection UX to arrow-key selectors using `@inquirer/prompts`.
- Extended interactive selection beyond workspaces to item commands:
  - `note show` (no id)
  - `note edit` (no id)
  - `note rm` (no id)
  - `note mv` (no id and/or no `--to`)
  - `note archive` / `note unarchive` (no id)
- Updated CLI usage/help text to reflect optional id arguments and interactive flows.
- Added integration tests with dependency injection for non-TTY-safe coverage of selector flows.
- Updated README examples for interactive command usage.

### Decisions

- Standardize on one selector framework (`@inquirer/prompts`) for all interactive picks, rather than maintaining separate prompt patterns.
- Keep non-interactive behavior explicit: selection cancellation returns a clear error and does not execute the command.
- Preserve direct-id workflows unchanged; interactive mode activates only when the id/slug argument is omitted.

### Test Results

- `npm run typecheck --workspace @docwiz/notes-cli` passed
- `npm run lint --workspace @docwiz/notes-cli` passed
- `npm run test --workspace @docwiz/notes-cli` passed (35 tests)
- `npm run check` passed (`dev-check passed`)

## 2026-02-27 - Fix Global `note` Launcher Module Resolution

### Tasks

- Fixed `apps/notes-cli/bin/note.mjs` so the launcher resolves `tsx` from the CLI package context using `createRequire(import.meta.url)`.
- Reproduced the reported failure from another project directory (`/Users/martin/dev/vestir/v2a`) and verified the `ERR_MODULE_NOT_FOUND: tsx` issue is gone.
- Clarified README storage note that default DB path is relative to the current working directory.

### Decisions

- Keep the no-build launcher workflow (`--import tsx`) for fast development iteration.
- Make resolution deterministic from the bin module location to avoid dependence on the caller's cwd/node_modules.

### Test Results

- `npm run test --workspace @docwiz/notes-cli` passed (35 tests)
- Manual smoke from external cwd:
  - before fix: failed with `Cannot find package 'tsx'`
  - after fix: launcher starts; in agent sandbox then fails on write permission (`EPERM`) due sandbox limits, not module resolution.

## 2026-02-27 - Fail Fast for Invalid `note mv --to` Target

### Tasks

- Updated `note mv` so an explicitly provided `--to <workspace-slug>` fails immediately with `Workspace not found: <slug>` when the slug does not exist.
- Limited interactive workspace selection to the case where `--to` is omitted.
- Added an integration test that verifies no interactive fallback occurs for invalid explicit `--to`.

### Decisions

- Preserve explicit-argument semantics over interactive recovery: invalid user-provided targets should not trigger alternate selection flows.

### Test Results

- `npm run test --workspace @docwiz/notes-cli` passed (36 tests)

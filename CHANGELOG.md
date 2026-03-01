# Changelog

This changelog is for human-readable summaries of changes landed on `develop`.

## Unreleased

- Added `CLAUDE.md` with development commands, architecture overview, and git workflow summary for Claude Code sessions.

- Added markdown-first indexing for captured/imported/edited items (headings, links, and task checkboxes) with metadata persistence under `markdownIndex`.
- Added `note links <id|prefix> [--json]` to inspect outbound references and workspace-local backlinks.
- Added markdown link resolution for `note://<item-id>#anchor` and relative/absolute markdown file links based on imported `sourceUri`.
- Hard-cleaned the repository after the CLI pivot by removing the legacy web frontend, API, worker, Docker, and infra migration stack.
- Simplified the repo to a CLI-only workspace (`apps/notes-cli`) and removed legacy root scripts for web/API operations.
- Rewrote `README.md` and `.env.example` around the CLI product and current LLM configuration flow.
- Simplified the quality gate to CLI-only checks (`typecheck`, `lint`, `test`).
- Pivoted from the web editor prototype to a CLI-first note capture and recall workflow (`note`).
- Added `@docwiz/notes-cli` with SQLite-backed local storage and commands for capture, list, find, show, and tags.
- Added CLI ergonomics including stdin capture (`note -`, piped input), `--since`/`--kind` filters, and `--long`/`--json` output modes.
- Added provider-switchable LLM integration (`ollama`, `openai`, `gemini`) with `note summarize`.
- Added persisted LLM outputs in SQLite:
  - saved summaries (`note summarize --save`, `note summaries`, `note summary <id>`)
  - saved theme runs (`note themes ... --save`)
- Added `note llm doctor` for provider connectivity/config checks.
- Added CLI auto-loading of repo-local `.env` and `.env.local` for local provider keys (without overriding exported env vars).
- Added/expanded notes-cli unit and integration tests, including live Gemini smoke validation during development.
- Unified the CLI command UX by removing the `note items ...` namespace; browsing and retrieval now use `note ls/find/show` with `--kind` filters for non-note content.
- Extended `note edit` and `note rm` to work consistently across all item types (notes and imported documents).
- Removed legacy `notes` table migration compatibility (`note migrate notes-to-items`) and old note-table code paths now that active data is fully item-backed.
- Fixed LLM filtering UX so `note summarize`/`note themes` now accept item kinds (for example `--kind document`) instead of only note sub-kinds.
- Renamed summary/theme link storage to item terminology (`summary_items`, `theme_run_items`) and added automatic startup migration from the previous link-table names.
- Added a general README section for `--json` + `jq` workflows (filtering, grouping, export, and safe bulk maintenance patterns).
- Added workspace foundations for top-level hierarchy:
  - `note ws ls/create/use/current`
  - active workspace config
  - workspace-scoped item/summarization/theme operations
  - startup migration to backfill existing data into `default` workspace
- Added housekeeping commands for large collections:
  - `note mv <id|prefix> --to <workspace-slug>`
  - `note archive <id|prefix>` / `note unarchive <id|prefix>`
  - `note ls/find --archived` and `--all` visibility controls
- Expanded README with a concise `jq` basics cheat sheet and a note-specific pipeline example for JSON workflows.
- Added interactive workspace selection for `note ws use` when no slug is provided.
- Expanded interactive CLI pickers to arrow-key selection for `note show/edit/rm/mv/archive/unarchive` when id/target args are omitted.
- Updated `note mv --to <workspace>` to fail fast when the provided workspace slug is invalid (no interactive fallback when `--to` is explicit).

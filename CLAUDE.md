# CLAUDE.md

This file provides guidance to Claude Code (claude.ai/code) when working with code in this repository.

## Commands

```bash
# Run the CLI during development
npm run note -- <args>
# e.g. npm run note -- ls --json

# Full quality gate (typecheck + lint + tests)
npm run check

# Individual gates
npm run typecheck
npm run lint
npm run test

# Run a single test file
node --import tsx --test apps/notes-cli/test/parser.test.ts

# Build (compiles TypeScript to dist/)
npm run build

# Install global `note` command
npm link --workspace @docwiz/notes-cli
```

## Architecture

This is an npm workspaces monorepo. The only workspace is `apps/notes-cli` (`@docwiz/notes-cli`). All application code lives there.

### Key source files

| File | Role |
|---|---|
| `apps/notes-cli/src/cli.ts` | All CLI commands dispatched via `runCli(args, io)`. This is the main entry point and the testable surface. |
| `apps/notes-cli/src/store.ts` | `SqliteNoteStore` — all persistence logic; wraps the system `sqlite3` binary via `spawnSync`. Lazy-initializes schema and handles migrations on first access. |
| `apps/notes-cli/src/types.ts` | Core types and the `NoteStore` interface that `store.ts` implements. |
| `apps/notes-cli/src/markdown.ts` | Builds a `MarkdownIndex` (headings, links, tasks) from content and merges it into `metadata_json`. Used on capture, import, and edit. |
| `apps/notes-cli/src/parser.ts` | Extracts `#hashtags` from raw text and infers item `kind` from them. |
| `apps/notes-cli/src/workspaces.ts` | Reads/writes the active workspace slug to `~/.config/docwiz/config.json`. |
| `apps/notes-cli/src/llm/` | LLM provider abstraction (ollama, openai, gemini). |
| `apps/notes-cli/bin/note.mjs` | Thin bin wrapper; executed when the global `note` command is used. |

### Storage model

Everything is an `ItemRecord` in a single `items` table. `kind` is inferred from tags at capture time (`#task` → `task`, `#reminder` → `reminder`, `#question` → `question`, otherwise `note`). Imported markdown files produce `kind=document` items.

The SQLite database is created at `workspace/notes/notes.sqlite` relative to CWD by default, overridden by `DOCWIZ_NOTE_STORE_PATH`.

Markdown structure (headings, links, task checkboxes) is parsed and stored as JSON in the `metadata_json` column under the `markdownIndex` key. The `note links <id>` command reads this to build an outbound/backlink graph.

### Testing

Tests use the Node.js native test runner (`node:test`). Integration tests call `runCli(args, io)` directly with an in-process `CliIo` stub. The `withTempStore()` helper creates a temporary SQLite database and sets `DOCWIZ_NOTE_STORE_PATH`/`DOCWIZ_NOTE_CONFIG_PATH` env vars for isolation.

### Environment

The CLI auto-loads `.env` and `.env.local` from the repo root without overriding already-exported variables. LLM provider is selected via `DOCWIZ_LLM_PROVIDER` or `--provider`. See README for per-provider env vars.

## Git workflow

From `AGENTS.md`:

- Branch off `develop` for every feature/refactor.
- Commit frequently on feature branches; squash before merging back.
- Merge to `develop` with `--no-ff`.
- Run `npm run check` and pass the full gate before merging.
- Update `README.md` and `CHANGELOG.md` on every `develop` merge.
- Keep a running dev diary in `docs/DEV_DIARY.md`.

# docWiz

`docWiz` is a CLI-first local note capture and recall tool that is evolving into a broader local knowledge base.

The current product is a fast command-line workflow for capturing notes, tasks, reminders, and questions, then recalling and summarizing them with optional LLM backends.

## Current Scope

- Local-first note capture via `note ...` (stored as `items(kind=note)`)
- SQLite-backed storage (uses the system `sqlite3` CLI)
- Tag-based and text-based recall
- Provider-switchable LLM summarization/themes (`ollama`, `openai`, `gemini`)
- Saved summaries and theme runs

## Requirements

- Node.js 20+
- npm
- `sqlite3` installed and available on `PATH`

Optional (LLM features):

- Ollama running locally, or
- OpenAI / Gemini API keys

## Getting Started

Install dependencies:

```bash
npm install
```

Use the CLI through npm:

```bash
npm run note -- help
npm run note -- I need to remember to write an email to AWS #infra #reminder #admin
npm run note -- ls
npm run note -- find aws #infra
```

Optional local shell command install:

```bash
npm link --workspace @docwiz/notes-cli
note help
note ls
```

## Storage

Default store path:

- `workspace/notes/notes.sqlite`

Override with:

- `DOCWIZ_NOTE_STORE_PATH=/custom/path/notes.sqlite`

## CLI Usage

Capture:

```bash
note I need to follow up with AWS billing #infra #admin #reminder
printf 'Multiline note #ideas\nsecond line' | note
note - <<'EOF'
Question about deploy latency spike #infra #question
EOF
```

Recall:

```bash
note ls
note ls #infra
note ls 10 #infra --since 7d
note ls --kind reminder --long
note find aws #infra --json
note show <id-or-prefix>
note edit <id-or-prefix>
note rm <id-or-prefix> --yes
note tags
```

Imported knowledge items (parallel foundation):

```bash
note import md ./docs
note items ls
note items ls --kind document --json
note items ls #architecture decision
note items show <item-id-or-prefix>
```

`note import md` dedupes by `sourceUri + file hash`:

- re-importing unchanged markdown files is skipped
- if a file changes, a new item snapshot is imported

Note model status:

- `note` commands now operate on `items` filtered to `kind=note`
- older legacy `notes` rows can be migrated with `note migrate notes-to-items`

Kinds are inferred from tags:

- `#task` -> `task`
- `#reminder` -> `reminder`
- `#question` -> `question`
- otherwise -> `note`

## LLM Features

Supported providers:

- `ollama`
- `openai`
- `gemini`

Provider selection:

- `DOCWIZ_LLM_PROVIDER`
- `--provider` (per command)

Commands:

```bash
note summarize [limit] [filters...] [--since Nd] [--kind K] [--provider P] [--model M] [--preset PRESET] [--prompt TEXT] [--save] [--json]
note summaries [limit] [--json]
note summary <id|prefix> [--json]
note themes [limit] [filters...] [--since Nd] [--kind K] [--provider P] [--model M] [--prompt TEXT] [--save] [--json]
note llm doctor [--provider P] [--model M] [--json]
note edit <id|prefix>
note rm <id|prefix> [--yes] [--json]
note import md <file|dir> [--json]
note items ls [limit] [filters...] [--since Nd] [--kind K] [--long|--json]
note items show <id|prefix> [--json]
note migrate notes-to-items [--json]
```

Examples:

```bash
# Summarize recent infra notes with Gemini
note summarize '#infra' --since 7d --provider gemini --save

# List saved summaries and inspect one
note summaries
note summary <summary-id>

# Extract and save themes
note themes '#infra' --provider gemini --save --json

# Check provider connectivity/config
note llm doctor --provider gemini --json

# Housekeeping
note edit <note-id>
note rm <note-id> --yes

# Import markdown into the generalized items store
note import md ./knowledge --json
note items ls --kind document

# Migrate legacy note rows (old storage model) into items(kind=note)
note migrate notes-to-items --json
```

## Environment Configuration

The CLI auto-loads repo-local `.env` and `.env.local` (without overriding already-exported variables).

Example `.env.local`:

```bash
DOCWIZ_LLM_PROVIDER=gemini
GEMINI_API_KEY=replace-me
# optional
GEMINI_MODEL=gemini-2.5-flash
```

Provider-specific variables:

- Ollama:
  - `OLLAMA_BASE_URL` (default `http://127.0.0.1:11434`)
  - `DOCWIZ_LLM_MODEL` or `DOCWIZ_OLLAMA_MODEL`
- OpenAI:
  - `OPENAI_API_KEY` (required)
  - `OPENAI_BASE_URL` (optional)
  - `DOCWIZ_LLM_MODEL` or `OPENAI_MODEL`
- Gemini:
  - `GEMINI_API_KEY` (required)
  - `GEMINI_BASE_URL` (optional)
  - `DOCWIZ_LLM_MODEL` or `GEMINI_MODEL`

## Development

Run the CLI quality gate:

```bash
npm run check
```

This runs:

- typecheck
- lint
- tests

Manual smoke checks:

```bash
npm run note -- help
npm run note -- ls --json
```

## Project Workflow Docs

- `/Users/martin/dev/docWiz/AGENTS.md`
- `/Users/martin/dev/docWiz/docs/DEV_DIARY.md`
- `/Users/martin/dev/docWiz/CHANGELOG.md`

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

- `workspace/notes/notes.sqlite` (relative to the current working directory)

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

Workspaces:

```bash
# List workspaces (active marked with *)
note ws ls

# Create and switch
note ws create Team Architecture
note ws use team-architecture

# Interactive switcher (arrow keys + enter)
note ws use
note ws current
```

Workspace behavior:

- all item commands operate in the active workspace
- default workspace is `default`
- active workspace is stored in local config (`~/.config/docwiz/config.json`)
- use `note mv <id> --to <workspace-slug>` to move items between workspaces

Recall:

```bash
note ls
note ls --kind note
note ls #infra
note ls --kind document
note ls --archived
note ls --all --kind document
note ls 10 #infra --since 7d
note ls --kind reminder --long
note find aws #infra --json
note show <id-or-prefix>
note show                      # interactive picker
note links <id-or-prefix>
note archive <id-or-prefix>
note archive                   # interactive picker
note unarchive <id-or-prefix>
note unarchive                 # interactive picker
note mv <id-or-prefix> --to <workspace-slug>
note mv --to <workspace-slug>  # interactive item picker
note mv                        # interactive item + workspace picker
note edit <id-or-prefix>
note edit                      # interactive picker
note rm <id-or-prefix> --yes
note rm --yes                  # interactive picker
note tags
```

Imported knowledge items:

```bash
note import md ./docs
note ls --kind document
note ls --kind document --json
note find #architecture decision --kind document
note show <item-id-or-prefix>
note links <item-id-or-prefix>
```

Markdown-first knowledge model:

- `note`, `note import md`, and `note edit` index markdown structure into item metadata.
- Indexed structures:
  - headings (including explicit heading IDs like `{#decision-1}`)
  - links (`note://<item-id>#anchor`, relative/absolute markdown paths, local anchors, URLs)
  - task list checkboxes (`- [ ]` / `- [x]`)
- Use `note links <id|prefix>` to inspect:
  - outbound references from that item
  - backlinks from other items in the same workspace

Markdown reference example:

```md
# Decision: Event Sourcing {#dec-2026-02-28-es}

## Context
See [latency doc](./latency.md#tradeoffs).

## References
- [Existing item](note://<item-id>#context)
- [Local section](#context)

## Checklist
- [ ] Validate migration strategy
- [x] Capture tradeoffs
```

Archive behavior:

- `note ls` / `note find` show active items by default
- use `--archived` to query archived-only items
- use `--all` to include both active and archived items

JSON + `jq` workflows:

```bash
# Inspect all document items (increase limit as needed)
note ls 500 --kind document --json | jq

# Filter by tags and output selected fields
note ls 500 --json | jq -r '.[] | select(.tags | index("infra")) | "\(.id)\t\(.kind)\t\(.title // "-")"'

# Find imported files from a path fragment
note ls 500 --kind document --json | jq '.[] | select(.sourceUri | contains("CTO Onboarding Workspace"))'

# Count items by kind
note ls 500 --json | jq -r 'group_by(.kind)[] | "\(. [0].kind)\t\(.|length)"'

# Count top tags across returned items
note ls 500 --json | jq -r '[.[].tags[]] | group_by(.) | map({tag: .[0], count: length}) | sort_by(-.count) | .[] | "\(.tag)\t\(.count)"'

# Export matching items to a file for offline review
note find '#infra' --kind document --json > infra-docs.json

# Bulk-delete a filtered set (preview ids first, then run delete)
note ls 500 --kind document --json | jq -r '.[] | select(.sourceUri | contains("...")) | .id'
note ls 500 --kind document --json | jq -r '.[] | select(.sourceUri | contains("...")) | .id' | xargs -n1 note rm --yes
```

`jq` basics cheat sheet:

```bash
# Pretty-print JSON
jq

# Read field
jq '.field'

# Iterate array
jq '.[]'

# Filter rows
jq '.[] | select(.kind == "document")'

# Keep only selected fields
jq '.[] | {id, kind, title}'

# Count items
jq 'length'

# Group/count by key
jq 'group_by(.kind) | map({kind: .[0].kind, count: length})'

# Raw string output (for xargs/pipes)
jq -r '.[] | .id'
```

Example pipeline:

```bash
note ls 500 --kind document --json | jq -r '.[] | .id' | xargs -n1 note show
```

`note import md` dedupes by `sourceUri + file hash`:

- re-importing unchanged markdown files is skipped
- if a file changes, a new item snapshot is imported

Storage model status:

- all content is stored as `items`
- `note <text>` creates an item with `kind=note`
- `note ls/find/show/edit/rm` operate on unified items
- use `--kind note` for note-only views
- summary/theme link storage is item-based (`summary_items`, `theme_run_items`) with auto-migration from older link-table names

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
```

Examples:

```bash
# Summarize recent infra notes with Gemini
note summarize '#infra' --since 7d --provider gemini --save

# Summarize imported documents
note summarize --kind document --provider gemini --json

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

# Import markdown into the knowledge base
note import md ./knowledge --json
note ls --kind document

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

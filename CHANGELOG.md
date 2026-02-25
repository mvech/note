# Changelog

This changelog is for human-readable summaries of changes landed on `develop`.

## Unreleased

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

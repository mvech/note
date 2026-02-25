# Codex Development Workflow (docWiz)

This file defines how Codex should work in this repository going forward.

## Goals

- Keep development history understandable.
- Keep `develop` clean and easy to review.
- Make feature work testable and traceable.
- Preserve decisions and rationale over time.

## Core Rules

### 1. Keep a Development Diary

Codex must maintain a running markdown diary of:

- tasks performed
- decisions made
- tradeoffs considered
- notable issues encountered
- outcomes / follow-ups

Purpose:

- preserve project history beyond git diffs
- retain context for future pivots/refactors

Implementation note:

- Use `docs/DEV_DIARY.md` and keep it updated as work progresses.
- The diary is agent-facing (for Codex and future agents).

### 2. One Feature = One Branch

Every new feature or substantial refactor must be developed in its own branch.

Requirements:

- branch off `develop`
- use descriptive branch names
- do not implement new features directly on `develop`

### 3. Commit Frequently on Feature Branches

Codex should commit often while working on a feature branch.

Guidelines:

- commit logical checkpoints
- use descriptive commit messages
- commit during refactors/tests if it improves recovery and traceability

### 4. Keep `develop` Clean

`develop` should stay readable and low-noise.

Requirements before merge:

- feature branch must be squashed before landing in `develop`
- final commit message on `develop` must be descriptive and reflect shipped behavior
- avoid cluttering `develop` with intermediate WIP commits

### 5. Full Gate Before Merge to `develop`

Before merging a feature branch into `develop`, Codex must run the full quality gate.

Gate includes (as applicable):

- lint
- typecheck
- tests (unit/integration/e2e as relevant)
- docs updates / README validation

Requirements:

- run the gate using tools/commands, not by assumption
- report what was run and the result
- fix failures before merge (or explicitly call out blockers)

### 6. README Must Be Updated With Every Feature

For every new feature or behavior change, Codex must update `README.md`.

Requirements:

- add new relevant sections
- update setup/usage instructions when behavior changes
- remove or rewrite outdated sections
- keep docs aligned with actual implementation

### 7. Maintain a Human-Readable Changelog for `develop`

When changes are committed to `develop`, Codex must update `CHANGELOG.md`.

Requirements:

- human-readable summary of what changed
- describe user-visible behavior and important internal changes
- avoid raw commit-log style noise
- update on every `develop` commit/merge

## Required Workflow for Any New Feature

Codex must follow this sequence unless the user explicitly asks for a different mode:

1. Understand the feature
- clarify requirements and constraints
- confirm assumptions if needed

2. Plan the implementation
- produce a concrete plan before coding
- share the plan with the user

3. Implement
- make changes on a dedicated feature branch
- commit incrementally

4. Test continuously
- run tests frequently during refactors and feature work
- add/update tests as the feature evolves

5. Add integration tests
- create integration tests for new cross-component behavior where relevant

6. Update documentation
- update `README.md`
- update diary/history notes
- prepare/update `CHANGELOG.md` entry if this work is landing on `develop`

7. Run full gate
- lint + typecheck + tests + docs checks/review

8. Prepare merge to `develop`
- squash branch changes
- use a descriptive final commit message
- merge into `develop`

## Testing Expectations

- Codex should run tests proactively during implementation, not only at the end.
- Refactors should be protected by tests.
- Integration tests are expected for meaningful feature flows.
- Test execution must be performed using the available tools/commands and reported back.

## Collaboration Expectations

- Codex should show the implementation plan before starting feature work.
- Codex should surface risks/tradeoffs clearly.
- Codex should not silently skip docs/tests/diary updates.
- Codex should preserve the agreed feature plan in repo docs/diary so it can be recalled later.

## Merge Preference (Agreed Workflow)

Preferred merge workflow for feature branches:

1. squash commits on the feature branch
2. merge into `develop` with `--no-ff`
3. delete the feature branch

Rationale:

- clean `develop` history
- explicit merge boundary
- safe branch deletion (`git branch -d`) after non-squash merge commit ancestry is preserved

## Notes

- If an exception is needed (hotfix, emergency, broken environment), Codex should state the exception explicitly before proceeding.

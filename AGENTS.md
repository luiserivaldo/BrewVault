# BrewVault agent instructions

This repository is shared across human developers and coding agents. Treat the
checked-in files—not prior chat history—as the source of truth.

## Required reading order

1. `DEVELOPMENT_HANDOFF.md` for the current pickup state and commands.
2. `MILESTONES.md` for verified progress, acceptance criteria, and open risks.
3. `STARTING_TECHNICAL_SPEC.md` for architecture and safety constraints.
4. The package README nearest the code being changed.

Do not redo M0–M10b. The next planned work is M10c: installer startup and
recovery, packaged diagnostics, protected Windows/Linux release publication,
and clean-machine verification. Public macOS packaging remains out of scope.

## Non-negotiable architecture

- Keep document conversion in the existing TypeScript packages. The Tauri/Rust
  shell owns desktop lifecycle and native integrations only.
- Desktop release packages must bundle every runtime dependency. End users must
  never install or run Node, npm, Rust, Playwright, Poppler, Git, or Docker.
- Preserve local-only operation: the packaged service binds to `127.0.0.1` and
  the webview must not gain general network access.
- Never modify source Markdown during builds. Generated PDFs and mutable state
  belong only in configured output/state locations.
- Never put credentials in project configuration or the repository.
- Do not modify `/home/luisepc-debian/Documents/TheBigVaultOfDnD` merely to make
  a test pass. It lacks `.homebrew-pipeline/config.json`; creating that contract
  requires an explicit product/user decision.
- Preserve the pinned Homebrewery submodule and AST-based Markdown processing.

## Work and handoff discipline

- Update `README.md` and `MILESTONES.md` whenever a milestone changes or a
  material hiccup is found.
- Add or update a completion report under `reports/` for a finished milestone.
- Run the proportional verification listed in `DEVELOPMENT_HANDOFF.md`.
- Commit each completed milestone with a descriptive subject and body, then
  push `main`. Record any push or CI failure in `MILESTONES.md` before handoff.
- For M10a–M10c, follow the short-lived feature-branch and completion-tag
  strategy recorded in `MILESTONES.md`; merge each verified sub-milestone to
  `develop` and `main` independently.
- Leave the worktree clean. If work stops mid-milestone, mark it `IN PROGRESS`
  and append an exact handoff-log entry instead of implying completion.

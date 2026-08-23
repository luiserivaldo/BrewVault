# BrewVault development handoff

Updated: 2026-08-23  
Current product state: M0–M10a complete; M10b is next

## Product direction

BrewVault must ship as a normal desktop application for nontechnical users.
The terminal workflow is a development interface, not the release experience.
A release user should download one native package, install or launch it, choose
a vault through a guided first-run flow, and start building PDFs. They must not
install Node/npm, Rust, Playwright, Poppler, Git, Docker, or repository sources.

Required public artifacts:

- Windows: signed or clearly identified versioned NSIS `.exe` installer.
- Debian/Ubuntu: versioned `.deb` package.
- General Linux: versioned `.AppImage` executable.
- macOS may remain a manual internal Actions artifact. Tag-triggered public
  release jobs must build and publish Windows/Linux only and reject macOS
  payloads.

M9 already established the hard packaging foundation: Tauri 2 launches a
bundled platform-named Node 26 sidecar, production workspaces, pinned
Homebrewery resources, PDF.js, and Playwright Chromium. Linux deb/AppImage
packages were built and inspected locally. M10 is split into three independent
checkpoints: M10a for linked-vault configuration and workspace UX, M10b for
managed single-file import/export, and M10c for release delivery. Do not replace
the core pipeline.

## First task for the next developer or agent

Read the M10b section and branching strategy in `MILESTONES.md`, then inspect:

- `packages/core/src/project-registry.ts` — linked/managed registry and removal.
- `packages/core/src/project-config.ts` — authoritative project schema.
- `packages/markdown/src/obsidian-parser.ts` — existing AST/image reference model.
- `apps/web/src/client/App.tsx` — disabled Open Markdown File onboarding branch.
- `apps/desktop/src-tauri/src/lib.rs` — native lifecycle and picker seam.

Start with tests proving that an import copies one selected Markdown file and
only uniquely resolved local image assets, never sibling Markdown. Keep source
hashes unchanged, report image warnings, and make overwrite/export and managed
workspace deletion separate explicit confirmations.

## M10b implementation boundaries

- Create isolated `Source`, `Assets`, and `PDF` directories below OS app data.
  The workspace manifest begins with one document but remains composition-ready.
- Resolve Obsidian embeds and standard Markdown images from the selected file.
  Copy only unambiguous local assets; remote, unsupported, missing, and
  ambiguous references become visible warnings rather than silent loss.
- Export only a completed verified job, atomically. Overwrite needs a separate
  explicit confirmation from the initial export action.
- Linked projects are unregister-only. Managed removal offers keep or explicit
  deletion and must validate the workspace path before removing anything.
- Installer startup/recovery and bundled-runtime diagnostics remain M10c.

## Development setup

Development still requires Node 26.7.0, npm 11, the pinned submodule, Chromium,
Rust 1.98, and platform Tauri prerequisites. From a clean clone:

```bash
git submodule update --init --recursive
npm install
npx playwright install --with-deps chromium
npm run build
npm exec -- homebrew-pipeline doctor
```

Desktop development/build commands:

```bash
npm run desktop:dev
npm run desktop:build
```

These commands are developer-only. Never copy them into end-user installation
instructions.

## Verification baseline

Before a milestone commit, run:

```bash
npm run typecheck
npm run lint
npm run format:check
npm run test:unit
npm run test:integration
cargo fmt --check --manifest-path apps/desktop/src-tauri/Cargo.toml
cargo check --manifest-path apps/desktop/src-tauri/Cargo.toml
```

For M10c completion, also test artifacts on clean native VMs with no developer
toolchain installed. At minimum verify install/launch, first-run completion, a
real fixture PDF, relaunch persistence, uninstall behavior, and paths containing
spaces/non-ASCII characters. Windows and Linux tests are release gates, not
static-review substitutes.

## Current repository and external state

- M10a added atomic project-config inspection/create/reset, registry v2,
  per-project desktop state roots, linked onboarding, the document workspace,
  and verification-gated PDF preview. See `reports/M10A_COMPLETION_REPORT.md`.
- M10a is committed and merged locally to `develop` and `main`, with local tag
  `m10a-complete`. The HTTPS push has no credential helper and the verified SSH
  fallback has no authorized key, so `origin/main` and `origin/develop` remain
  at `1127063` until repository authentication is restored.
- This host was restored to Node 26.7/npm 11 and Rust 1.98. `cargo fmt --check`
  passes. Native Linux `cargo check` still requires the documented GTK/WebKit
  development packages; installing them requires an interactive sudo password.
- Native Linux artifacts from M9 were locally verified, but generated bundle
  directories are intentionally ignored and are not release distribution.
- Windows/macOS workflow definitions exist but have not yet produced verified
  artifacts in this development trail.
- Do not create configuration in the practical vault merely for testing. M10a
  UI verification used an independent temporary vault with spaces in its path.
- Open risks and exact prior verification results are maintained in
  `MILESTONES.md` and `reports/M9_COMPLETION_REPORT.md`.

# BrewVault development handoff

Updated: 2026-08-24
Current product state: M0–M10b complete; M10c not started pending revised direction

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

Wait for the user's revised product direction. Do not start M10c from the
superseded release plan merely because it remains in the tracker. Once the new
direction is supplied, reconcile it with the M10c section and architecture
invariants before implementation.

If the revised direction retains M10c, inspect:

Read the M10c section and branching strategy in `MILESTONES.md`, then inspect:

- `apps/desktop/src-tauri/src/lib.rs` — sidecar startup and native lifecycle.
- `apps/desktop/scripts/prepare-sidecar.mjs` — packaged runtime/resource staging.
- `.github/workflows/desktop.yml` — current M9 multi-platform build matrix.
- `apps/cli/src/doctor.ts` — contributor diagnostics that must stay distinct
  from credential-free packaged diagnostics.
- `reports/M9_COMPLETION_REPORT.md` and `reports/M10B_COMPLETION_REPORT.md` —
  existing package and end-to-end workflow evidence.

Start with the startup/recovery state machine and packaged diagnostic contract,
then split the CI workflow so tag-triggered release publication accepts only
Windows NSIS and Linux deb/AppImage payloads. Manual macOS may remain an
internal Actions artifact but must not feed the release job.

## M10c implementation boundaries

- Release diagnostics verify only bundled/runtime and project behavior: bundled
  Node, Homebrewery, Chromium launch, app-data writability, configured paths,
  and a minimal verified PDF smoke build. Do not show npm, Git, Rust, or Poppler
  remediation to packaged users.
- Startup timeout must leave a visible Retry, Quit, and credential-free Copy
  Diagnostic Report surface instead of a blank webview.
- Suppress the Windows release console and bundle the offline WebView2 installer.
- Protected tag release gates must run the complete TypeScript/Rust/package,
  version, and checksum checks before publishing Windows/Linux artifacts.
- Do not bypass an unavailable `preview-release` protected environment or
  reviewer. Do not claim completion without public artifacts and clean-machine
  Windows/Linux evidence.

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
- M10b added isolated one-file managed workspaces, AST-derived standard and
  Obsidian image imports, visible image warnings, digest-checked atomic PDF
  export, and keep/delete managed removal. See
  `reports/M10B_COMPLETION_REPORT.md`.
- M10b is committed and merged locally: feature `8f69f5f`, develop `f8a9d5d`,
  main `d7eef70`, with local tag `m10b-complete`. The required HTTPS push again
  failed because this process has no GitHub username/credential helper. Keep the
  feature branch until publication succeeds.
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

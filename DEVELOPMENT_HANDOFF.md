# BrewVault development handoff

Updated: 2026-08-23  
Current product state: M0–M9 complete; M10 not started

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
- macOS app/dmg remains supported by the existing native matrix, although the
  immediate user request explicitly names Windows and Linux artifacts.

M9 already established the hard packaging foundation: Tauri 2 launches a
bundled platform-named Node 26 sidecar, production workspaces, pinned
Homebrewery resources, PDF.js, and Playwright Chromium. Linux deb/AppImage
packages were built and inspected locally. M10 is the user journey and release
delivery layer on top of that foundation; do not replace the core pipeline.

## First task for the next developer or agent

Read the M10 section in `MILESTONES.md`, then inspect:

- `apps/desktop/src-tauri/src/lib.rs` — native lifecycle and sidecar startup.
- `apps/desktop/scripts/prepare-sidecar.mjs` — packaged runtime staging.
- `apps/web/src/client/App.tsx` — current control panel and project registration.
- `packages/core/src/project-config.ts` — authoritative project schema.
- `packages/core/src/project-registry.ts` — safe atomic registry behavior.
- `.github/workflows/desktop.yml` — current native build matrix.

Start by writing tests for first-run-state detection and config creation. The
wizard should reuse the schema and registry service rather than maintain a
second configuration format in React or Rust.

## M10 implementation boundaries

- The first-run wizard needs: welcome/local-only explanation, native folder
  selection, existing-config validation or an explicit create-config step,
  source/output confirmation, packaged-runtime diagnostics, and a ready screen.
- Config creation must preview the path and values, require confirmation, write
  atomically, reject paths escaping the selected project, and never overwrite
  an existing config silently.
- Optional ComfyUI and AI providers are advanced settings and must remain
  disabled/skippable during onboarding.
- Store application-level onboarding/registry state under the OS application
  config directory. Only the explicitly approved project config/output may be
  written inside a vault.
- A normal launch must not display a terminal window or ask the user to run a
  command. Sidecar startup failures need a friendly recovery screen with a
  copyable diagnostic report.
- Release automation must build on native runners, run verification before
  packaging, publish versioned artifacts plus SHA-256 checksums, and make clear
  whether artifacts are signed. Do not imply signing when it is absent.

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

For M10 completion, also test artifacts on clean native VMs with no developer
toolchain installed. At minimum verify install/launch, first-run completion, a
real fixture PDF, relaunch persistence, uninstall behavior, and paths containing
spaces/non-ASCII characters. Windows and Linux tests are release gates, not
static-review substitutes.

## Current repository and external state

- `main` was synchronized with `origin/main` at commit `2418736` before this
  handoff documentation was written. Earlier SSH failures are historical; a
  fresh SSH push dry-run succeeded from the handoff environment.
- Native Linux artifacts from M9 were locally verified, but generated bundle
  directories are intentionally ignored and are not release distribution.
- Windows/macOS workflow definitions exist but have not yet produced verified
  artifacts in this development trail.
- The practical vault is registered only in ignored machine-local sources and
  is unconfigured. Use fixtures or a temporary independent project until its
  owner chooses a source/output policy.
- Open risks and exact prior verification results are maintained in
  `MILESTONES.md` and `reports/M9_COMPLETION_REPORT.md`.

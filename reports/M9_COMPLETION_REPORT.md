# Milestone 9 Completion Report

Date: 2026-08-23  
Scope: Tauri 2 desktop packaging around the unchanged BrewVault core

## Outcome

Milestone 9 is complete. BrewVault now has a native desktop shell and native
installer definitions without moving document processing into Rust. The shell
starts the existing compiled web/core service through a platform-named bundled
Node executable, waits for its loopback-ready signal, and navigates the webview
to that local application. It terminates the sidecar when the desktop process
exits.

## Delivered

- Added `apps/desktop`, pinned Rust 1.98, Tauri 2 configuration, narrow remote
  loopback capability, platform icons, splash view, native application/tray
  menus, and optional close-to-tray lifecycle.
- Added deterministic sidecar staging: production npm workspaces, pinned
  Homebrewery files, the current platform's Node executable, and matching
  Playwright Chromium are bundled as installer resources.
- Added native folder selection with Tauri-scoped access, drag/drop project
  registration, desktop build notifications, and menu-driven project selection.
- Added debounced folder-watch API/UI controls. Markdown changes call the same
  cached `BatchBuildService`; watcher shutdown is tied to server shutdown.
- Added `PortablePdfVerifier` using PDF.js 6.2.108 and made it the default,
  removing the desktop runtime dependency on Poppler while retaining the
  Poppler adapter for parity checks.
- Added general CI plus native Linux deb/AppImage, Windows NSIS, and macOS
  app/dmg jobs on their respective runners.

## Verification

- `npm run typecheck`: pass
- `npm run lint`: pass
- `npm run format:check`: pass
- Unit suite: 37/37 pass
- Integration suite: 7/7 pass, including Chromium/PDF generation
- `cargo fmt --check`: pass
- `cargo check`: pass
- Clean `docker compose build app`: pass after a fresh dependency install,
  Playwright browser download, and client compilation
- Packaged copied-Node sidecar: health endpoint pass on loopback, reporting
  Node 26.7.0 with no use of the host `node` command
- Linux native release build: pass
  - deb: 400 MiB,
    SHA-256 `4874eca32d50ae474453e6bad1964ddbe94967f8e2f84e8e22c20491d3652675`
  - AppImage: 440 MiB,
    SHA-256 `9b80f92035b636034b98ff0043803b6f6840738b6c0da13148e2ed26a97ddbc6`
- Debian archive inspection confirmed the external Node executable, sidecar
  module, compiled web service, and Playwright headless Chromium.
- AppImage Xvfb smoke test stayed alive until the deliberate timeout; its
  process tree confirmed the mounted executable spawned the bundled Node
  sidecar and resource script.
- Boundary test confirms the desktop package has no dependency on
  `packages/markdown`, `packages/renderer`, or `packages/images`.

## Hiccups and findings

- This running Codex process did not inherit Cargo's newly installed path; the
  build passed after explicitly exposing the rustup binary directory. Fresh
  shells and CI do this normally.
- Tauri's `all` Linux target stalled on an unrequested RPM after producing the
  deb. Platform configs now build only the specified deb/AppImage, NSIS, and
  app/dmg formats; the corrected Linux run completed.
- The first clean Docker retry sent a 10.28 GB context because generated Tauri
  binaries, resources, and build output were not excluded. The run was stopped,
  those paths were added to `.dockerignore`, and the clean build then passed.
- The first direct AppImage launch lacked a display and GTK correctly refused
  to initialize. The host's existing Xvfb supplied the non-interactive smoke
  surface. Human interaction checks remain open.
- `npm audit --omit=dev` reports two high-severity advisories in the existing
  pinned Homebrewery `marked-variables -> expr-eval@2.0.2` chain, with no fix.
  The risk is recorded in `MILESTONES.md`; arbitrary vault Markdown should not
  be treated as untrusted input.
- `TheBigVaultOfDnD` is present in ignored local sources but has no
  `.homebrew-pipeline/config.json`, so it cannot be registered by the packaged
  sidecar. BrewVault did not modify that separate repository or invent its
  output/state policy.

## External gates

Windows and macOS installer execution, and a human pass of the native folder
dialog, drag/drop, menu, notification, and tray interactions, remain external
verification gates. GitHub CI cannot start until the local commits can be
pushed. Milestone commit `e7f4197` was created locally, but its immediate push
failed because GitHub rejected the available SSH identity with
`Permission denied (publickey)`. The documentation-only handoff commit was
also retried and received the same rejection.

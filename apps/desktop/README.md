# BrewVault desktop shell

This Tauri 2 application is a native host for the existing BrewVault web and
core services. Rust owns only desktop lifecycle features: launching and stopping
the bundled Node runtime, native menus, the optional tray, and the webview. The
folder picker, drag/drop bridge, and notifications use Tauri's scoped plugins.

No document conversion code belongs here. `apps/desktop` must not depend on
`packages/markdown`, `packages/renderer`, or `packages/images`; the Node sidecar
loads the existing `apps/web` server, which calls `packages/core` exactly as the
browser control panel does.

## Development

Follow the Tauri 2 host prerequisites in the root README, then run:

```bash
npm run desktop:dev
```

`prepare:sidecar` creates ignored, platform-specific staging files under
`src-tauri/resources` and `src-tauri/binaries`. It installs production Node
dependencies, downloads the matching Playwright Chromium, and copies the
current Node executable as Tauri's external binary. The resulting installer
therefore does not require a separately installed Node runtime.

Release artifacts are built on native Linux, Windows, and macOS runners by
`.github/workflows/desktop.yml`.

Everything in this section is for developers. End users must receive a
prebuilt `.exe`, `.deb`, `.AppImage`, or supported macOS bundle and must never
run npm or install the source toolchain. The remaining release and first-run
work is specified as M10 in the root `MILESTONES.md` and summarized in
`DEVELOPMENT_HANDOFF.md`.

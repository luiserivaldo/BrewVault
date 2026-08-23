# Pinned dependencies

## Homebrewery

- Repository: `https://github.com/naturalcrit/homebrewery.git`
- Version: `3.22.0`
- Commit: `f88d6fd844863add0d0dde01bea2c6fb069c4bdd`
- Commit date: `2026-08-21`
- Integration export: default `render` function from `vendor/homebrewery/shared/markdown.js`
- Declared engines at this commit: Node `>=26.4.0`; npm `>=10.8 <12`

The parent repository pins this exact revision through the `vendor/homebrewery` gitlink. Production builds must not automatically follow Homebrewery's default branch.

## Desktop and portable PDF verification

- Rust toolchain: `1.98.0` (`rust-toolchain.toml`)
- Tauri CLI: `2.11.4`
- Tauri JavaScript API: `2.11.1`
- Tauri Rust API: compatible `2.11.x`, resolved by committed `Cargo.lock`
- Tauri dialog plugin: `2.7.2`
- Tauri notification plugin: `2.3.3`
- Tauri shell plugin: `2.3.5`
- Playwright: `1.62.1`
- PDF.js: `6.2.108`

Desktop staging copies the current platform's Node executable and installs only
production npm dependencies. Tauri bundles that external binary, the compiled
web/core workspaces, Homebrewery resources, and the matching Chromium build.
PDF.js is the default cross-platform structural/text verifier; the Poppler
adapter remains available for independent parity checks and diagnostics.

Production `npm audit` currently reports two high-severity advisories in
Homebrewery's required `marked-variables -> expr-eval@2.0.2` chain, with no fix
available. See `MILESTONES.md` Open Risks; do not treat arbitrary vault Markdown
as untrusted input until upstream replaces or constrains that evaluator.

# M0–M1 Completion Report

**Date:** 2026-08-23
**Scope:** Milestones 0 and 1
**Result:** Complete

## Outcome

The project now has a reproducible TypeScript/npm-workspaces foundation and a complete single-file vertical slice:

```text
Markdown
  → pinned Homebrewery renderer
  → Homebrewery V3 HTML/CSS
  → isolated Playwright Chromium
  → Letter PDF
  → Poppler structural verification
```

The same fixture builds successfully natively and inside Docker Compose. Both environments produced one 612 × 792 point Letter page and identical extracted text.

## Delivered

- Initialized the `homebrew-pipeline` Git repository in the BrewVault workspace.
- Added npm workspaces for applications and packages.
- Pinned Node 26.7.0 and enforced Homebrewery’s npm engine range.
- Added TypeScript, ESLint, Prettier, Vitest, and project scripts.
- Added the Commander CLI with `doctor` and single-file `build` commands.
- Pinned Homebrewery 3.22.0 at commit `f88d6fd844863add0d0dde01bea2c6fb069c4bdd` as `vendor/homebrewery`.
- Isolated the undocumented Homebrewery integration behind `packages/renderer`.
- Enforced the vendor boundary with ESLint and a source-scanning test.
- Compiled Homebrewery’s V3 Blank and `5ePHB` themes locally.
- Added Chromium export with an isolated browser context, external-network blocking, local-only asset serving, font/image readiness waits, and explicit Letter output.
- Added the minimal Poppler verifier for existence, non-zero size, page count, dimensions, and extractable text.
- Added a deterministic checked-in fixture and repeated-build integration test.
- Added a single-service Docker image containing Node, Chromium, Poppler, the CLI, and the renderer; the runtime uses the unprivileged `node` account.
- Registered `/home/luisepc-debian/Documents/TheBigVaultOfDnD` as a machine-local read-only source and Docker read-only mount. The practical vault was not modified.

## Verification record

| Check                                      | Result                                                                  |
| ------------------------------------------ | ----------------------------------------------------------------------- |
| `npm run typecheck`                        | Passed                                                                  |
| `npm run lint`                             | Passed                                                                  |
| `npm run test`                             | 3 tests passed                                                          |
| `npm run test:integration`                 | Repeat native render passed                                             |
| Native `doctor`                            | Node, npm, Homebrewery, Poppler, Chromium, and practical source present |
| Native CLI build                           | Verified one-page Letter PDF                                            |
| Docker image build                         | Passed                                                                  |
| Container `doctor`                         | Homebrewery, Poppler, Chromium, and read-only practical source present  |
| Container CLI build                        | Verified one-page Letter PDF                                            |
| Native/container extracted-text comparison | Identical                                                               |
| Extracted-text SHA-256                     | `25322deb4b5a2294a14b07bbb042450177ba6a6aa2452114a1c2bdfbeabdd57c`      |
| PDF raster/visual QA                       | Passed; no clipping, overlap, missing assets, or unreadable glyphs      |

## Resolved risks

- **Homebrewery renderer entry point:** verified as the default `render` export from `vendor/homebrewery/shared/markdown.js` at the pinned commit.
- **Engine floor:** verified directly as Node `>=26.4.0` and npm `>=10.8 <12`.
- **Database dependency:** rendering succeeds without starting Homebrewery’s web server, save/share routes, or MongoDB.
- **Docker parity:** the container produces the same structural output as native execution.

## Handoff boundary

M2 is the next milestone. It should use the registered practical vault to build and test the AST-based Obsidian adapter, normalized document IR, Homebrewery serializer, project configuration, and manual/local image provider. Wikilink-like text inside fenced and inline code must remain untouched. No M2 implementation was started during this work.

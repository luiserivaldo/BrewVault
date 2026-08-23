# Milestone 7 Completion Report

Date: 2026-08-23  
Scope: loopback-only local API and first functional React control panel

## Outcome

Milestone 7 is complete. BrewVault now has a production-built local web control
panel for project registration, source discovery, single builds, batch builds,
durable job inspection, settings guidance, and diagnostics. It is a control
surface over the existing core services, not a parallel workflow.

## Changes

- Added a Fastify server that defaults to `127.0.0.1` and implements health,
  projects, files, build, build-directory, jobs, job detail, and job log routes.
- Added strict Zod validation and project-root containment for all external
  identifiers, paths, build prompts, and seeds.
- Added an atomic core `ProjectRegistry` shared by discovery and the API.
  Registered roots must be readable, uniquely identified, and contain a valid
  project configuration.
- Delegated single and batch requests directly to `BuildService` and
  `BatchBuildService`; job routes read the existing `JobStore` and manifests.
- Added a Vite/React/TypeScript client with the seven specified pages, plain
  responsive CSS, accessible native forms/navigation, and no external runtime
  assets or large component framework.
- Added native start scripts and documented the Docker project-mount rule: the
  browser can select only roots already exposed inside the container.

## Verification

- `npm run typecheck`: pass
- `npm run lint`: pass
- Unit suite: 24/24 pass, including three API route
  tests and a packaged-entrypoint regression check
- Integration suite: 6/6 pass, including web/batch service parity
- `npm run build`: pass; Vite produced a 205.46 kB JavaScript bundle (63.80 kB
  gzip) and 7.90 kB stylesheet (2.46 kB gzip)
- `docker compose build app`: pass from a fresh 327-package install through
  Chromium setup, TypeScript compilation, and the production Vite bundle
- The production server served its HTML/assets, health, project, and source
  endpoints from `127.0.0.1:4173` against an independent temporary project.
- A real API single build produced a verified one-page 612 × 792-point PDF.
  A real batch build produced the normal complete durable manifest; its repeat
  returned `unchanged` from the shared cache, and the jobs endpoint returned
  both durable records.
- The parity test confirmed the web-triggered batch produced all eight standard
  artifact references and that a direct call through the same core service left
  the manifest byte-for-byte unchanged.

## Findings and limits

The first production launch failed because its script targeted
`dist/server/index.js` while TypeScript emitted `dist/server/server/index.js`.
The script was corrected and protected by a regression test before completion.

The in-app browser runtime had no available browser instance, so a human-style
visual/responsive pass could not be performed. Production asset serving and
functional flows were verified, and this limitation remains in Open Risks for
the reviewer. No visual inspection is claimed.

GitHub SSH still exposes no usable identity to this process, so remote pushes
remain blocked; the local milestone commit is the durable handoff point.

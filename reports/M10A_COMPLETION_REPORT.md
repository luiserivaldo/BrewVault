# M10a completion report — project configuration and workspace UI

Date: 2026-08-23  
Branch: `feature/m10a-project-config-workspace-ui`

## Outcome

M10a closes the linked-vault configuration and navigation findings without
pulling managed import or installer diagnostics forward. A user can inspect an
unconfigured folder, review safe defaults, explicitly create or reset the
config, browse a document, build it, and preview only the completed verified
PDF. The primary navigation now contains Documents and Advanced; Projects,
Batch build, Folder Watch, Jobs, Settings, and Diagnostics remain reachable
inside Advanced.

## Implementation evidence

- `ProjectConfigService` returns valid/missing/invalid inspection states and a
  digest, validates lexical and symlink containment, writes a reviewed config
  without clobbering, rechecks the digest immediately before installation, and
  makes a no-clobber timestamped hard-link backup before atomically replacing
  invalid configuration.
- Registry schema v2 migrates v1 entries and adds linked/managed kind, display
  name, stable workspace ID, active project, and recent documents.
- The desktop sidecar receives separate OS config and app-data locations.
  Builds, batch builds, watches, job lists, and previews use stable per-project
  state roots below app data; the linked vault receives no implicit job/cache
  state.
- All six M10a endpoints validate their inputs. PDF output requires a complete
  job, completed verify/install stages, verification/output artifacts, and a
  canonical output path inside the configured output root.
- The onboarding diagnostics contain only local service, registry, and ready
  project state. Bundled Node/Homebrewery/Chromium/PDF smoke checks remain M10c.
- Linked removal unregisters registry state and does not delete vault files.

## Automated verification

Using Node 26.7.0 and npm 11.19.0:

- `npm run typecheck` — passed.
- `npm run lint` — passed.
- `npm run format:check` — passed.
- `npm run test:unit` — 17 files, 48 tests passed.
- `npm run test:integration` — 7 files, 7 tests passed when run with permission
  for the suite's temporary loopback servers and Chromium.
- `cargo fmt --check --manifest-path apps/desktop/src-tauri/Cargo.toml` — passed
  with Rust 1.98.0.

Focused coverage includes digest races, explicit reset confirmation and backup,
config/output symlink rejection, registry migration and active-state clearing,
per-project app-data roots, linked unregister safety, onboarding APIs, state
updates, and verification-gated output serving.

Native Linux `cargo check` did not complete on this host because the documented
Tauri development headers are absent (`libdbus-1-dev` was the first reported
package; GTK/WebKit development packages are also not installed). The attempted
package install stopped at the sudo password prompt. No credential was entered
or exposed. A Windows-target check downloaded and compiled the dependency graph
through the application build script, then stopped on the expected absent
cross-target sidecar/resource toolchain. This environment issue does not affect
the TypeScript M10a acceptance tests or the already verified M9 native package
evidence, but it remains recorded for the next native build.

## Rendered UI verification

The production client/server was exercised through the local browser against an
independent temporary vault named `Vault With Spaces`:

1. First run showed the local-only Welcome screen.
2. Inspecting the absolute path showed the exact missing config path and
   reviewed defaults; Create remained disabled until confirmation.
3. Creation registered the linked project and showed project/service-only
   diagnostics.
4. The document workspace found exactly `Guide.md`; optional AI/image settings
   were collapsed.
5. A real build produced a verified one-page Homebrewery PDF and the embedded
   preview endpoint returned it successfully.
6. Advanced exposed Projects, Batch build, Folder Watch, Jobs, Settings, and
   Diagnostics while primary navigation stayed at two destinations.
7. A 540-pixel viewport collapsed the shell and workspace to a readable single
   column.

The practical D&D vault was not modified.

## Commit and publication

Feature commit `b63a0d0` merged locally to `develop` (`22160d4`) and `main`
(`d6d4df2`), and the annotated local tag `m10a-complete` was created. The push
could not authenticate: the HTTPS remote exposed no credentials and a safe SSH
fallback returned `Permission denied (publickey)`. Remote refs therefore remain
at `1127063`; no publication is claimed.

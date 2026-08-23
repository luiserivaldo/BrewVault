# homebrew-pipeline — Milestone Tracker

**Purpose:** track implementation progress against `STARTING_TECHNICAL_SPEC.md`
across multiple work sessions and multiple agents. This file is the
authoritative record of *what is actually done*, not what was attempted or
partially written. An agent picking up this project reads this file first,
not prior chat history.

**Rule for every agent working from this file:** do not mark a milestone
`DONE` unless its acceptance criteria are independently verifiable (tests
pass, command runs, file exists) by the *next* agent with no context beyond
this document and the repository. If you stop mid-milestone, leave it
`IN PROGRESS` and fill in "Handoff notes" before ending your turn — do not
leave a milestone silently half-finished with no status update. This
document exists specifically because prior work has a pattern of ending
development abruptly without recording where it stopped.

**Source documents:**
- `STARTING_TECHNICAL_SPEC.md` — the target architecture (authoritative for
  design decisions)
- Prior scaffold (`homebrewery-forge`, informal name) — a regex/naive
  implementation that predates this spec. Not the target architecture, but
  contains tested, portable logic called out per-milestone below as
  "Reusable from prior scaffold." Do not port its Obsidian-parsing code
  (`normalize.js`'s regex approach) — the spec explicitly requires an AST
  parser instead, and the regex approach is known to break on wikilink-like
  text inside code fences/inline code.

---

## Status legend

| Symbol | Meaning |
|---|---|
| `NOT STARTED` | No work done |
| `IN PROGRESS` | Work started, not passing acceptance criteria yet |
| `BLOCKED` | Cannot proceed — reason recorded in that milestone's notes |
| `DONE` | Acceptance criteria verified, tests passing |

## Branching strategy

Only one agent (Codex) works on this project at a time, so the repository uses
one short-lived feature branch per sub-milestone rather than a larger GitFlow
process. `develop` is the integration branch and each completed sub-milestone
is also merged or fast-forwarded to `main` so the useful checkpoints ship
independently.

```text
develop
  \u2514\u2500\u2500 feature/m10a-project-config-workspace-ui
  \u2514\u2500\u2500 feature/m10b-managed-import-export
  \u2514\u2500\u2500 feature/m10c-installer-release
```

- Branch from `develop`, not `main`, for each sub-milestone.
- Merge into `develop` only after that sub-milestone's acceptance criteria and
  proportional verification pass.
- Merge or fast-forward `develop` into `main` at every sub-milestone boundary.
- Delete merged feature branches and tag the completed `main` checkpoint as
  `m10a-complete`, `m10b-complete`, or `m10c-complete`.
- Completion tags are rollback references. Only `desktop-v*` tags trigger the
  installer release workflow.

## Overview

**Build order below is by product priority, revised after co-developer
review** — it differs from strict dependency order because reaching a
usable end-to-end product sooner was prioritized over completing every
architectural layer in isolation. All dependency relationships (right
column) are still satisfied by this order; nothing here creates a
milestone that depends on work sequenced after it.

| Priority order | # | Milestone | Status | Depends on |
|---|---|---|---|---|
| 1 | 0 | Lean environment and repository | `DONE` | — |
| 2 | 1 | Single-file Homebrewery render (vertical slice) | `DONE` | 0 |
| 3 | 2 | Obsidian compatibility (AST) + manual/local images | `DONE` | 1 |
| 4 | 3 | Job engine and recovery | `DONE` | 1 |
| 5 | 4 | Batch build and cache | `DONE` | 2, 3 |
| 6 | 4.5 | Onboarding and environment integrity | `DONE` | 4 |
| 7 | 6 | ComfyUI integration (adds to M2's ImageProvider) | `DONE` | 4.5 |
| 8 | 7 | Functional local web UI — first usable product | `DONE` | 3, 4.5 |
| 9 | 5 | Automatic pagination (enhancement) | `DONE` | 1 |
| 10 | 8 | Optional AI transforms | `DONE` | 2, 6 |
| 11 | 9 | Tauri desktop packaging | `DONE` | 4.5, 6, 7 |
| 12 | 10a | Project config service + simplified workspace UI | `DONE` | 7, 9 |
| 13 | 10b | Managed single-file import and export | `DONE` | 10a |
| 14 | 10c | Installer packaging, release pipeline, clean-VM verification | `NOT STARTED` | 10a, 10b |

**Milestone 10 is split into 10a/10b/10c.** The original combined draft had
no independently shippable checkpoint between core configuration, managed
imports, and multi-platform release work. The split follows those natural
service boundaries so configuration/navigation improvements can ship before
the riskier installer and clean-machine release gate.

**External QA correction:** M3 and M4 had drifted to `NOT STARTED` in this
overview despite being complete in their sections and handoff log. The
table is corrected here. M4.5 was inserted ahead of M6 to repair the
reproduced clean-clone, diagnostic, documentation, and Compose gaps recorded
in `reports/EXTERNAL_QA_REPORT_pre-M6.md`.

**Why pagination (M5) moved after the web UI:** the spec itself already
permits this — §13 states automatic pagination "should be the next
renderer milestone rather than an AI feature," explicitly allowing manual
`\page` markers to carry V1's first end-to-end build. §27's V1 definition
doesn't list automatic pagination as required. Deferring it isn't cutting a
corner the spec cares about; it's using an allowance the spec already gave.
Note this is *user*-placed `\page`, never LLM-placed — deferring automatic
pagination does not reintroduce the prototype's LLM-managed pagination.

M5 can still be picked up earlier in parallel by a second agent, since its
only dependency is M1 — it just shouldn't block reaching a usable product.

Do not start 8 or 9 early; the spec is explicit that AI and Tauri
prerequisites must not be introduced before the deterministic path is
stable (§2.3, §16, §32).

---

## Milestone 0 — Lean environment and repository

**Goal:** the smallest possible skeleton that proves the toolchain, not the
pipeline. Trimmed after co-developer review to remove anything that
doesn't inform Milestone 1's actual risk. **Docker is prepared here but
does not gate progress to M1** — native development is already confirmed
working (see below), so the fastest path to de-risking Homebrewery is
native first, containerized second. This is a sequencing choice only, not
a reversal of the spec's Docker-first *deployment target* (§2.2 still
holds for what V1 ships as).

**Confirmed native environment (recorded here so it isn't reverified
redundantly by the next agent):**
```text
Node    26.7.0
npm     11.19.0
Git     2.47.3
Docker  26.1.5
Compose 2.26.1
```
This satisfies the Node engine floor verified directly from the pinned
Homebrewery checkout (`>=26.4.0`); npm 11.19.0 also satisfies the declared
`>=10.8 <12` range.

**Deliverables**
- [x] Git repo initialized as `homebrew-pipeline/`
- [x] npm workspaces root (`apps/`, `packages/`, `vendor/`, `workflows/`, `docker/`, `tests/`, `examples/`)
- [x] `.node-version` pinned once the engine floor above is verified against
      the real checkout, not the cited figure
- [x] `.npmrc`, `tsconfig.json`, ESLint + Prettier config
- [x] `apps/cli` skeleton with a `doctor` command
- [x] Homebrewery pinned via git submodule in `vendor/homebrewery`, exact
      commit recorded in `DEPENDENCIES.md`
- [x] `docker/Dockerfile`, `compose.yaml` created (single `app` service per
      spec §19) — **written in this milestone, but `docker compose up`
      passing is not required to move to M1**

**Deferred out of M0 (moved to later milestones):**
- Fastify skeleton / `GET /api/health` → deferred to M7 (functional web UI
  is where an API server first has a reason to exist)
- React control panel → deferred to M7 entirely. It proves nothing about
  the Homebrewery risk and was already agreed to be out of scope this
  early.

**Reusable from prior scaffold:** none directly (that scaffold had no
Docker/workspace bootstrap worth keeping — it was single-package). The
`config.js` secret-rejection check (reject any config key matching
`/api[_-]?key|token|secret|password/i`) is a good idea and can be
reimplemented as a Zod refinement in this milestone's config schema.

**Acceptance criteria**
- `homebrew-pipeline doctor` runs natively and reports, non-fatally for
  each: Node version, npm version, Homebrewery checkout present + pinned
  commit, Poppler present/missing, ComfyUI configured endpoint reachable/
  unreachable, and **Chromium present/missing**. Chromium is not installed
  in M0 — `doctor` reporting it `missing` here is the *correct* and
  expected result, not a failure. Installing/configuring Playwright's
  Chromium is explicitly M1's responsibility (see M1's deliverables),
  kept out of M0 to keep it lean rather than creating a hidden dependency.
- `npm run typecheck && npm run lint && npm run test` all pass (even if
  "test" is a single trivial placeholder test at this stage)
- `docker/Dockerfile` and `compose.yaml` exist and are believed correct,
  but are **not required to build successfully yet** — that's verified as
  part of M1's Docker-parity step, not M0

**Non-goals:** no Markdown parsing, no rendering, no jobs yet, no web
server, no UI.

**Status:** `DONE`
**Handoff notes:** Node/npm engines were verified directly against pinned
Homebrewery commit `f88d6fd844863add0d0dde01bea2c6fb069c4bdd`. The local
`TheBigVaultOfDnD` source is registered through ignored machine-local
configuration and mounted read-only by Compose. Chromium was already present
in the host Playwright cache; the missing branch was separately verified with
an empty temporary browser path.

---

## Milestone 1 — Single-file Homebrewery render (the risky unknown, resolved first)

**Goal:** prove Homebrewery's local renderer can be called as a library
dependency at all, before building anything else on top of that assumption.
This is deliberately sequenced first, ahead of the scanner/parser/job
engine, because it is the single highest-risk unknown in the whole project
— everything else is ordinary application code, this is the one dependency
on an undocumented internal API.

**Deliverables**
- [x] `packages/renderer` exposing `DocumentRenderer.render(markdown, options): Promise<string>`
- [x] Renderer adapter locates and calls Homebrewery's actual internal
      render function — **do not assume a specific file path without
      checking the pinned checkout first.** Record the exact path/export
      used in `packages/renderer/README.md` once found, since this is
      exactly the kind of undocumented, version-fragile integration point
      that silently breaks on a Homebrewery version bump.
- [x] `packages/renderer` is the *only* package permitted to import from
      `vendor/homebrewery` (spec §11 — enforce with an ESLint boundary rule,
      not just a comment)
- [x] Install and configure Playwright's Chromium as a project dependency
      (`npx playwright install --with-deps chromium` natively; installed
      during image build in Docker per spec §3.2/§19) — this milestone is
      where Chromium first becomes a real dependency, not M0. Once
      installed, `homebrew-pipeline doctor` (from M0) should now report
      Chromium `present` rather than `missing`, both natively and in the
      container — a simple, concrete check that M0's "missing is fine
      here" and M1's "must be present here" are both actually wired up
      correctly.
- [x] Chromium (Playwright) print-to-PDF wired up per spec §12 (isolated
      context, network disabled, wait for fonts/assets, explicit Letter
      page size)
- [x] Minimal `PdfVerifier` per spec §14: file exists, non-zero size,
      expected page size, page count > 0, extractable text present. (Full
      verifier — heading presence, rasterization check — can wait for
      Milestone 3/4; this milestone needs the smallest version that makes
      the acceptance test below meaningful.)
- [x] `tests/fixtures/basic/example.md` — static, checked into the repo
- [x] `homebrew-pipeline build tests/fixtures/basic/example.md` produces a
      verified PDF **running natively**
- [x] The same command reproduces an equivalent verified PDF **running
      inside `docker compose`**, using the `docker/Dockerfile` /
      `compose.yaml` drafted in M0. This is the specific gate that prevents
      "native works, Docker quietly never gets revisited" — M0 explicitly
      deferred Docker verification here, so this milestone is the one
      required to actually close that loop, not a later one.

**Reusable from prior scaffold:** the *intent* of
`packages/exporter/src/export.js` (isolate the Homebrewery-internals lookup
behind a function that throws a clear, actionable error rather than
silently misrendering if the expected export shape isn't found) is worth
keeping as a pattern, even though the file itself guessed at
`shared/naturalcrit/markdown.js` without verifying against a real checkout.
Whoever picks up this milestone should verify against the actual pinned
commit rather than trusting that guess.

**Acceptance criteria (spec §25 Milestone 1, plus the Docker-parity gate above)**
- Markdown renders through the actual pinned Homebrewery implementation
- Chromium creates a Letter PDF
- Verifier passes
- Same input/config produces equivalent structural output on repeated runs
  (run twice, diff extracted text — not a byte-identical PDF diff, since
  Chromium metadata/timestamps will differ)
- Native and Docker runs both pass — **this milestone is not `DONE` on
  native success alone**
- Running M0's `doctor` command again now reports Chromium `present`,
  natively and in Docker. The non-fatal `missing` branch is verified by
  pointing the diagnostic at an empty temporary browser path.

**Non-goals:** no Obsidian syntax, no ComfyUI, no AI, no batch mode, no job
manifest yet (a bare CLI command is fine here — Milestone 3 adds the job
engine around it).

**Status:** `DONE`
**Handoff notes:** The verified integration point is the default `render`
export in `vendor/homebrewery/shared/markdown.js`; it works without starting
Homebrewery's server or MongoDB routes. Native and Compose builds both produced
one 612 × 792 pt Letter page with the same 613 extracted characters and the
same SHA-256 for normalized extracted text. The final PDF was rasterized and
visually checked for clipping, overlap, missing assets, and unreadable glyphs.

---

## Milestone 2 — Obsidian compatibility (AST) + manual/local images

**Goal:** parse real Obsidian vault content correctly, including inside the
edge cases regex-based parsing gets wrong — **and** ship a complete
non-AI, non-ComfyUI image workflow, since user-supplied local images are
part of the basic workflow, not an advanced feature. Obsidian documents
already contain local image embeds; this milestone is the first point the
pipeline is genuinely useful end-to-end without any generation dependency.

**Deliverables — parsing**
- [x] `packages/markdown` built on `unified` + `remark-parse` + `remark-gfm`
      + `unist-util-visit`, per spec §5.7 — **not** a regex-first
      implementation
- [x] Obsidian adapter (in `packages/markdown` or a sibling) implementing:
      `[[wikilinks]]`, `[[link|alias]]`, `![[image.png]]`, explicit `\page`,
      configured exclusions
- [x] Normalized Document IR per spec §6 (`HeadingNode | ParagraphNode |
      ListNode | TableNode | ImageNode | CodeBlockNode | RawHtmlNode |
      PageBreakNode | HomebreweryBlockNode`)
- [x] Homebrewery serializer: IR → Homebrewery-flavored Markdown/HTML (kept
      separate from the parser, per spec §6's "both are adapters around
      [the IR]")
- [x] Project config file support: `.homebrew-pipeline/config.json` per
      spec §7, including `sourceRoot`, `outputRoot`, `assetRoots`,
      `include`/`exclude` globs — validated with Zod, not trusted
      `JSON.parse()` output
- [x] Regression test: a wikilink-like string (`[[not a link]]`) inside a
      fenced code block and inside inline code must NOT be treated as a
      link. This is the specific failure mode the AST approach exists to
      fix — write the test that would have caught it in the regex version.

**Deliverables — images (pulled forward from the original M6 draft)**
- [x] `ImageProvider` interface (spec §15), introduced here rather than at
      ComfyUI time, so the interface is established before it has only one
      implementer
- [x] Manual/local `ImageProvider` implementation: validate supported
      format, copy/install predictably, checksum, record source, return a
      canonical asset reference consumed by `ImageNode.resolvedPath`
- [x] `![[image.png]]` embeds resolve through the `ImageProvider` interface
      (not a direct filesystem read baked into the parser) — this is what
      makes the ComfyUI provider in M6 a pure addition rather than a
      refactor

**Reusable from prior scaffold:** `scanner.js`'s directory-walk and
case-insensitive asset-index logic is architecture-agnostic and can be
ported close to as-is (it doesn't touch regex-based link parsing, only
filesystem indexing) — reuse it for `assetRoots` resolution and for the
manual `ImageProvider`'s lookup. Its test suite (collision handling,
`.obsidian`/`.git` exclusion, extension-optional lookup) transfers
directly. Do **not** port `normalize.js`'s `WIKILINK_RE`/`EMBED_RE` regex
logic — replace with the AST visitor. The prior scaffold had no
`ImageProvider` abstraction at all (it called ComfyUI directly) — the
interface itself is new work.

**Acceptance criteria**
- An existing Obsidian-style Markdown file (with wikilinks, an aliased
  link, a local image embed, and a `\page` marker) renders through
  Milestone 1's pipeline without modifying the source file
- The code-fence/inline-code regression test above passes
- A document with a user-supplied local image builds to a correct PDF with
  no ComfyUI and no AI involved at any point — this is the "basic workflow
  complete" checkpoint
- `packages/markdown` has no dependency on `packages/renderer` (parser and
  renderer stay decoupled per the IR design)

**Status:** `DONE`
**Handoff notes:** `packages/markdown` uses unified/remark AST visitors and
only applies bounded wikilink token recognition to AST text nodes, so inline
and fenced code remain untouched. The manual provider indexes configured
asset roots case-insensitively, validates file signatures, installs by
checksum, and supplies canonical `/pipeline-assets/` references. The fixture
build produced a visually verified two-page Letter PDF with a local SVG and
an explicit `\\page`; the source hash was unchanged. A real practical-vault
file (`Hongshan Weapons.md`) was also parsed read-only into 22 IR nodes,
including headings, paragraphs, a table, a list, and one image.
The Docker image was rebuilt with the new workspaces and reproduced the same
two-page verified fixture build.

---

## Milestone 3 — Job engine and recovery

**Goal:** replace conversational/session state entirely with on-disk job
state, safely shared between CLI and (later) web UI processes.

**Deliverables**
- [x] `packages/core` job manifest: schema, hashes, locks, logs,
      restart/resume, source-drift detection — per spec §8
- [x] **Exclusive job lock while mutating** (explicitly missing from the
      prior scaffold — this matters once the web UI can touch the same job
      directory the CLI is using)
- [x] Zod schemas for the manifest and for every job-directory artifact
      reference — reject malformed `manifest.json` with a clean validation
      error, not an unhandled parse exception
- [x] Structured error taxonomy per spec §22 (`SOURCE_NOT_FOUND`,
      `SOURCE_OUTSIDE_PROJECT`, `ASSET_NOT_FOUND`, `MARKDOWN_PARSE_FAILED`,
      `HOMEBREWERY_RENDER_FAILED`, `PAGINATION_FAILED`, `PDF_EXPORT_FAILED`,
      `PDF_VERIFY_FAILED`, `COMFYUI_UNAVAILABLE`, `COMFYUI_TIMEOUT`,
      `COMFYUI_INVALID_WORKFLOW`, `SOURCE_CHANGED`, `JOB_LOCKED`), plus an
      `INTERNAL_ERROR` fallback code — added after review to avoid forcing
      every possible exception into the taxonomy. Rule:
      ```text
      Expected/anticipated application failure -> typed PipelineError with
        one of the specific codes above
      Unexpected exception (third-party library fault, unforeseen bug)
        -> caught and wrapped as PipelineError('INTERNAL_ERROR', { cause: err })
           at the core/API/CLI boundary, original error preserved via cause
      ```
      Every thrown error the *application logic itself* raises deliberately
      carries a specific code; unexpected exceptions are wrapped rather
      than misclassified to satisfy the taxonomy, and rather than allowed
      to propagate as raw uncaught exceptions.
- [x] `homebrew-pipeline jobs` / `homebrew-pipeline job <id>` CLI commands

**Reusable from prior scaffold:** `manifest.js`'s core state-machine idea
(atomic writes via tmp+rename, `record()` refusing out-of-order stage
completion, resumability from disk alone with no in-memory carry-over) is
sound and its test suite is a good starting point — port the *logic*, but
add the lock and the Zod validation the prior version was missing, and
replace ad-hoc `Error` messages with the coded taxonomy above.

**Acceptance criteria**
- Terminate a build mid-process (`kill -9` the CLI mid-render) and restart
  it; it resumes from manifest state alone, with no reference to
  prior-process memory or chat history
- Two concurrent processes attempting to mutate the same job directory: the
  second gets a clean `JOB_LOCKED` error, not a corrupted manifest
- A hand-corrupted `manifest.json` produces a Zod validation error naming
  the bad field, not a stack trace from `JSON.parse`

**Status:** `DONE`
**Handoff notes:** Builds now execute through eight manifest-backed stages
(`snapshot` through `install`) with atomic artifact/manifest writes, JSONL
logs, SHA-256 references, source-drift detection, and an exclusive lock that
recovers only when its recorded local process is dead. A SIGKILL integration
test terminates the CLI while `render` is recorded as running, then proves a
fresh CLI process reclaims the stale lock, skips completed stages, reruns
render, and completes from disk state alone. Lock contention returns
`JOB_LOCKED`; corrupt manifests name the invalid Zod field. The `jobs` and
`job <id>` commands expose durable state without mutating it.

---

## Milestone 4 — Batch build and cache

**Goal:** make directory-scale conversion actually scale — this was the
clearest gap in the prior scaffold (no caching, and a redundant full
directory scan per file during batch).

**Deliverables**
- [x] `homebrew-pipeline build-dir <directory>`: recursive discovery,
      include/exclude globs, single directory scan shared across all files
      in the batch (not re-scanned per file)
- [x] Build cache keyed on: source contents + referenced asset hashes +
      project config + template/layout config + Homebrewery revision +
      renderer version (spec §17) — skip rendering on a cache hit
- [x] Summary reporting: per-file `unchanged` / `rebuilt` / `failed`,
      matching spec §17's example output format

**Reusable from prior scaffold:** none of the caching logic exists in the
prior scaffold — build fresh against this milestone's spec. The scanner
from Milestone 2 should be called once per batch run, not once per file
(the prior scaffold's `convertOne()`-calls-`scanVault()` pattern was a bug,
not a pattern to repeat).

**Acceptance criteria**
- Running `build-dir` twice with no source changes reports 100% `unchanged`
  and does not re-invoke the renderer
- Changing one file in a 10+ file batch rebuilds only that file
- A directory scan happens once per `build-dir` invocation, verifiable by a
  counter/spy in the test, not just by eyeballing runtime

**Status:** `DONE`
**Handoff notes:** `build-dir` performs one recursive project walk per
invocation, applies configured include/exclude globs, and reuses its asset
inventory across every cache-key calculation. Keys cover source bytes,
referenced asset checksums, project and render/layout settings, the exact
pinned Homebrewery revision, and renderer version. Cache hits require the
matching output to still exist and bypass `BuildService` entirely. An
11-document test proves a no-change run makes zero new renderer calls, one
source edit rebuilds one document, one referenced image edit rebuilds only
its consumer, and the scan hook fires exactly once on every invocation.
The practical vault was scanned read-only in one pass: 945 Markdown sources
and 42 image assets. Docker uses a writable state root under `/app/output`
while retaining the practical vault's read-only mount.

---

## Milestone 4.5 — Onboarding and environment-integrity remediation

**Goal:** make the documented setup path work for a first-time user on a
clean clone and make `doctor` accurately diagnose the environment before M6
adds another external dependency.

**Deliverables**
- [x] Provide a committed CLI launcher so the first `npm install` creates a
      working `homebrew-pipeline` bin after the documented build
- [x] State Node >=26.4.0 before the README's first setup command and include
      submodule initialization in the literal clean-clone sequence
- [x] Validate the running Node version against root `engines.node`
- [x] Add concrete remediation to every missing/unreachable doctor result
- [x] Remove practical-vault-specific labels from shared CLI code
- [x] Document Compose environment setup and use a neutral container mount
- [x] Update README for completed M3/M4 features and commands
- [x] Add regression coverage for the launcher and diagnostics

**Acceptance criteria**
- A clone without `node_modules`, build output, or initialized submodules
  completes the README's native setup and fixture-build sequence verbatim
- The CLI launcher is linked by the first install and works after the first
  build; no second install is required
- Node-range logic rejects a simulated below-floor version and `doctor`
  reports the declared requirement
- Every missing/unreachable diagnostic provides a concrete next action
- Shared source and Compose use no developer-vault-specific labels or paths
- The README-only Docker setup reaches `doctor` and a verified fixture PDF
- README feature status agrees with this tracker

**Non-goals:** ComfyUI, web UI, pagination, and CI workflow changes.

**Status:** `DONE`
**Handoff notes:** The workspace bin now targets a committed launcher, so
the first install creates it before `dist/` exists and the first build makes
it runnable without reinstalling. `doctor` validates Node against the root
engine declaration, provides remediation for missing/unreachable checks,
and labels arbitrary mounted sources generically. README now supplies the
complete native and Docker paths plus M3/M4 commands; Compose uses
`/projects/vault`. An isolated clone with no modules, build output, or
initialized submodule completed both documented workflows and produced
verified one-page Letter PDFs natively and in Docker.

---

## Milestone 5 — Layout measurement and pagination

**Goal:** deterministic automatic pagination, replacing any notion of an
LLM (or a human) manually placing every `\page`.

**Deliverables**
- [x] Post-render DOM measurement of block rectangles, overflow detection
- [x] Deterministic page-break insertion at a safe previous block boundary
- [x] Maximum pagination retry count (prevent infinite render loops)
- [x] Explicit user `\page` markers are always preserved and never
      overridden by automatic pagination
- [x] Page preview artifacts written to the job's `render/` directory

**Deferred within this milestone (per spec §13):** heading-orphan
avoidance, table `keepTogether` semantics, statblock `keepTogether` — start
with conservative block-boundary pagination only; these refinements are
explicitly allowed to land later.

**Reusable from prior scaffold:** none — the prior scaffold only supported
manual `\page` splitting (`splitPages()`), which remains useful as the
*fallback* behavior when automatic pagination is disabled in config, but
contributes nothing to the measurement/overflow logic itself.

**Acceptance criteria**
- A fixture document long enough to overflow one page renders across
  multiple pages with no manually-placed `\page`
- A fixture with an explicit `\page` keeps that break exactly where placed
- Pagination terminates (does not loop) even on a pathological
  never-fits fixture — verify the max-retry ceiling is actually reached and
  reported, not silently ignored

**Status:** `DONE`
**Handoff notes:** With `render.autoPaginate` enabled, the serialized document
receives temporary stable block markers, renders through the pinned
Homebrewery adapter, and is measured in isolated Chromium. The first block
outside the Letter page rectangle becomes the next deterministic break
boundary; the document is rerendered until it fits or ten retries are
exhausted. Existing IR page-break nodes are cloned and retained, while inserted
breaks exist only in job artifacts/output and never alter source Markdown.
Every pass writes HTML, geometry JSON, and a PNG for each page beneath
`render/pass-NN/`. A shared loopback browser helper now serves both measurement
and PDF export with the existing asset containment and network blocking.

---

## Milestone 6 — ComfyUI integration

**Goal:** add a ComfyUI implementation of the `ImageProvider` interface
established in Milestone 2. No LLM yet — prompt is manually entered by the
user at this milestone, per spec §25. Because the interface already exists
and already has one working implementation (manual/local, M2), this
milestone should be a pure addition — if it turns into a refactor of M2's
code, that's a signal the M2 interface wasn't cut at the right seam.

**Deliverables**
- [x] ComfyUI `ImageProvider` implementation: health check, workflow load +
      schema validation, node mutation, submit, poll, bounded timeout +
      resume, download, checksum, verify, install
- [x] ComfyUI configuration schema (url, workflow path, timeout) — Zod
      validated
- [x] `COMFYUI_UNAVAILABLE` / `COMFYUI_TIMEOUT` / `COMFYUI_INVALID_WORKFLOW`
      wired to the Milestone 3 error taxonomy

**Reusable from prior scaffold:** `comfyui-client`'s `mutateGraph()` is
pure, tested, and directly portable (deep-clones the input graph, injects
prompt/seed/filename-prefix at configured node IDs, throws a clear error if
a configured node ID is missing). The submit/poll/download functions are
implemented but were never exercised against a live ComfyUI instance —
treat them as a first draft to test against a real instance, not as
verified.

**Acceptance criteria**
- Health check correctly reports ComfyUI unreachable without crashing the
  rest of the pipeline (spec §2.5 / §4 — the document app must still start
  and operate if ComfyUI is absent)
- A real (or faithfully mocked) ComfyUI instance: submit → poll → download
  → install completes and the resulting image is referenced correctly by
  the document IR's `ImageNode`
- Killing the process mid-poll and restarting resumes rather than
  resubmitting a duplicate job

**Status:** `DONE`
**Handoff notes:** The existing M2 provider boundary remains intact. A
project-selected ComfyUI provider now validates API-format workflows and
configuration, injects the manual prompt/seed/output prefix, performs health,
submit, poll, download, signature, checksum, and atomic-install steps, and
persists the remote prompt ID before polling. A restart validates the saved
request identity and resumes that prompt. M6 deliberately supports one
generated image embed per build because its CLI contract supplies one manual
prompt. A contract-faithful loopback service verified the full protocol and
an actual SIGKILL/restart without duplicate submission; live GPU/model
compatibility remains an explicitly tracked environmental check.

---

## Milestone 7 — Functional local web UI

**Goal:** a control panel, not a second implementation of the workflow.

**Deliverables**
- [x] Fastify endpoints per spec §5.4 (`/api/projects`, `/api/files`,
      `/api/build`, `/api/build-directory`, `/api/jobs`, `/api/jobs/:id`,
      `/api/jobs/:id/log`), bound to `127.0.0.1` only
- [x] React control panel pages: Projects, Source browser, Build, Batch
      build, Jobs, Settings, Diagnostics (spec §5.5)
- [x] Docker volume-mount convention for exposing host project directories
      into the container (spec §18) — documented clearly for the user,
      since a browser folder picker cannot itself grant container
      filesystem access
- [x] UI calls the same `packages/core` services the CLI calls — no
      workflow logic duplicated in the API layer or the React app

**Reusable from prior scaffold:** none (no UI existed).

**Acceptance criteria**
- Every action available in the web UI maps to an existing CLI-equivalent
  code path in `packages/core` — verified by code review, not just
  behavior, since "no second implementation" is a structural requirement
- A batch build started from the web UI produces the identical job
  directory structure and manifest as the same build started from the CLI

**Status:** `DONE`
**Handoff notes:** Fastify defaults to `127.0.0.1` and validates every
external query/body with Zod. Project registration/discovery lives in core;
build, batch, job, and log routes delegate to the existing core services and
durable stores. Vite produces a self-contained React control panel with all
seven required pages and no external runtime assets. A parity integration test
proves a web batch creates the normal eight-artifact complete manifest and that
calling the same batch service directly afterward observes the same manifest
and cache. The production server completed real single and batch PDFs against a
temporary configured project; a repeat batch returned unchanged. The initial
production start uncovered and fixed an emitted-entrypoint path mismatch.

---

## Milestone 8 — Optional AI transforms

**Goal:** the two bounded, optional LLM call sites — and nothing more.

**Deliverables**
- [x] `TextTransformProvider` interface (spec §16), provider-neutral
- [x] Two supported tasks only: prose rewrite, image-prompt generation
- [x] Strict request/response schemas (Zod), token/input bounds enforced
      before the call is made
- [x] Explicit per-job user enablement — AI is never on by default
- [x] No tool calling, no multi-turn context, no orchestration role for the
      model (per spec §32's core rule)

**Explicit non-goal:** AI web-image-search. Not in this milestone, not
implied by anything above it.

**Acceptance criteria**
- With AI disabled entirely, every feature from Milestones 1–7 still works
  unchanged
- A malformed/out-of-schema model response is rejected before it can reach
  the document IR or filesystem — verify with a test that feeds back
  deliberately invalid JSON
- The transform provider never receives more than the single bounded
  request object — verify no chat history or prior job state leaks into
  the prompt

**Status:** `DONE`
**Handoff notes:** `packages/ai` defines the two-task discriminated request and
result unions, hard combined-input/output-token limits, the provider interface,
a validation service, and a credential-free-config JSON HTTP adapter. CLI and
web builds opt in per job; configuration alone cannot activate a call. Rewrite
requests operate independently on one paragraph, and image-prompt requests see
only a bounded title/summary/requirements object before feeding the existing
ComfyUI prompt seam. Valid transform metadata and outputs are transactionally
recorded with resolved IR; malformed results fail the assets stage before
either artifact exists. No provider receives history, messages, tools, paths,
manifests, prior job state, or workflow authority.

---

## Milestone 9 — Tauri desktop packaging

**Goal:** native shell around the unchanged core. Do not start this
milestone, or install any of its prerequisites (Rust, Cargo, Tauri CLI),
until Milestones 0–7 (at minimum) are done — the spec is explicit about
this ordering (§2.3, §29).

**Deliverables**
- [x] `apps/desktop` (Tauri 2) wrapping the existing core — no document
      conversion logic implemented inside the Tauri app itself
- [x] Native folder selection, filesystem permissions, desktop
      notifications, native menus, drag and drop, folder-watching controls,
      native installers, optional tray behavior
- [x] CI matrix building Linux (AppImage/deb), Windows (installer), and
      macOS (app/dmg) artifacts on their respective native runners — not
      cross-compiled from one OS

**Reusable from prior scaffold:** the earlier Docker-first recommendation
(cross-platform via Docker Desktop now, Tauri sidecar later) still holds as
the reasoning for why this milestone is last, not skipped.

**Acceptance criteria**
- A user can select a folder natively (no volume-mount configuration) and
  run the same build/batch/jobs flows available in the CLI and web UI
- The desktop app performs no document processing itself — verified by
  confirming `apps/desktop` has no dependency on `packages/markdown`,
  `packages/renderer`, or `packages/images` beyond calling their public
  interfaces through the core

**Status:** `DONE`
**Handoff notes:** Completed 2026-08-23 after M0–M8. The Tauri shell starts and
stops a bundled platform-named Node 26 sidecar, then displays the existing local
web/core application. It owns only lifecycle, menus, tray behavior, and the
native webview; a boundary test confirms no desktop package dependency on the
Markdown, renderer, or image packages. Native directory selection/temporary
filesystem scope, drag/drop, notifications, menus, optional close-to-tray, and
debounced cached folder watching are wired through the existing API/core flow.
PDF.js now supplies portable verification so desktop users do not need Poppler.

Rust 1.98 and the official Linux prerequisites were installed. A package-index
refresh exposed an unrelated certificate failure in the pre-existing Shiftkey
Ubuntu source; Debian's indexes and every required package installed. The
release build produced and inspected a 400 MiB deb and 440 MiB AppImage. The deb
contains the Node executable, sidecar module, compiled web service, and
Playwright headless Chromium; the AppImage stayed running under Xvfb and its
process tree confirmed the bundled sidecar child. Windows/macOS native jobs are
defined but were not executed during M9. Git synchronization was later restored;
M10 must run and verify the native workflow before publishing a release.

---

## Milestone 10a — Project configuration service and simplified workspace UI

**Goal:** close the two most-felt usability gaps from real testing: an
unconfigured vault cannot be linked without hand-written JSON, and the current
eight-destination navigation presents workflow and developer surfaces with
equal weight. M10a ships against the existing web/desktop runtime without
waiting for release publication.

**Deliverables**

- [x] Shared-core `ProjectConfigService`: inspect a config as
      valid/missing/invalid with reviewed defaults, create atomically without
      clobbering, reset invalid configuration only after explicit confirmation
      and timestamped backup, and recheck the inspection digest immediately
      before writing
- [x] Defaults: `sourceRoot: "."`, `outputRoot: "./PDF"`,
      `assetRoots: ["."]`, recursive Markdown inclusion plus safety
      exclusions, Obsidian parsing, Letter paper, automatic pagination, manual
      images, and disabled ComfyUI/AI
- [x] Backward-compatible version-2 registry with linked/managed project kind,
      display name, stable workspace ID, active project, and recent documents
- [x] OS application config/data state for desktop registration and per-project
      jobs/cache; linked vaults receive only reviewed config/output writes
- [x] API: `GET /api/bootstrap`, `POST /api/projects/inspect`,
      `POST /api/projects/configure`, `PATCH /api/app-state`,
      `DELETE /api/projects/:id`, and `GET /api/jobs/:id/output`
- [x] One document workspace: project/document browser, selected document,
      primary Build action, collapsed options, progress, and verified PDF
      preview. Batch, Folder Watch, Jobs, Settings, and Diagnostics move under
      Advanced.
- [x] Linked-vault first-run path: Welcome, Open Folder, config review/reset,
      source/output choices, project/service diagnostics, and Ready. Packaged
      runtime smoke diagnostics remain M10c.

**Acceptance criteria**

- A missing config can be reviewed, created, registered, built, and previewed
  without hand-authored JSON.
- Digest mismatch prevents a changed config from being overwritten.
- Invalid reset requires confirmation and preserves the original backup.
- Version-1 registries still load, and desktop jobs/cache do not appear in a
  linked source vault.
- Folder Watch and the other advanced surfaces remain reachable without being
  primary navigation.
- Typecheck, lint, unit tests, and focused integration/UI coverage pass.

**Non-goals:** managed single-file import/export (M10b), installer/release work
(M10c), and ComfyUI/AI UI redesign.

**Status:** `DONE`
**Handoff notes:** Completed 2026-08-23. `ProjectConfigService` implements
strict inspection, reviewed defaults, immediate digest recheck, symlink-safe
paths, atomic no-clobber creation, and confirmed reset with a timestamped
no-clobber backup. Registry v2 migrates v1 and stores active/recent state;
desktop builds, batch, watches, jobs, and preview use per-project OS app-data
state. The six M10a endpoints and simplified Documents/Advanced UI passed 48
unit tests, 7 integration tests, and a rendered end-to-end build/preview against
a temporary vault with spaces in its path. `cargo fmt --check` passed. Native
Linux `cargo check` is unavailable on this host until the documented
libdbus/GTK/WebKit development packages are installed with sudo; the exact
evidence is in `reports/M10A_COMPLETION_REPORT.md`. The practical vault was not
modified. Next: branch `feature/m10b-managed-import-export` from the completed
M10a baseline.

---

## Milestone 10b — Managed single-file import and export

**Goal:** support one deliberately selected Markdown file without treating its
sibling directory as a project, then export the verified result from BrewVault.

**Deliverables**

- [x] `ManagedWorkspaceService.importFile()`: create an isolated OS app-data
      workspace, copy only the selected Markdown file, copy uniquely resolved
      local assets referenced by Obsidian or standard Markdown image syntax,
      and return visible unresolved/ambiguous/remote/unsupported warnings
- [x] Private `Source`/`Assets`/`PDF` config plus a versioned workspace manifest
      with a one-entry `documents` array ready for later composition
- [x] `ExportService`: export only a completed verified job through a native
      save destination; require explicit confirmation before overwriting
- [x] API: `POST /api/workspaces/import-file` and
      `POST /api/jobs/:id/export`; reuse M10a's verified output endpoint
- [x] Managed removal choices: unregister while keeping workspace files, or
      explicitly delete the isolated workspace. Linked removal never deletes
      vault content.
- [x] Complete the first-run Open Markdown File branch.

**Acceptance criteria**

- Import copies only the selected Markdown file; its sibling Markdown remains
  absent from the managed workspace.
- Original source and assets remain byte-identical.
- Obsidian and standard Markdown images resolve from the managed copy.
- Image problems produce visible warnings rather than silent loss or a hard
  import failure.
- Existing export destinations are never overwritten without a second
  confirmation.
- Keep/delete removal behavior is independently verified.
- Typecheck, lint, unit tests, and focused integration/UI coverage pass.

**Non-goal:** ordered multi-document composition. The manifest avoids a later
workspace migration, but M10b imports one document per workspace.

**Status:** `DONE`
**Handoff notes:** Completed 2026-08-24. `ManagedWorkspaceService` imports one
selected Markdown file into private app-data `Source`/`Assets`/`PDF`
directories, uses the Markdown AST to find standard and Obsidian images, copies
only uniquely resolved supported local assets, rewrites the managed copy, and
persists visible warnings plus a one-document manifest. `ExportService`
requires completed verification/install evidence, rechecks the installed PDF
digest, and atomically exports with separate overwrite confirmation. Managed
removal has confirmed keep/delete choices; linked projects remain
unregister-only. The Open Markdown File wizard, native picker/save seams,
preview/export, and Advanced project controls passed 56 unit/API tests, all 8
real-render integration tests, and a production browser import/build/preview/
export run. Original source/assets stayed byte-identical and sibling Markdown
was absent. Rust formatting passed. See `reports/M10B_COMPLETION_REPORT.md`.
M10c remains not started pending the user's revised product direction.

---

## Milestone 10c — Installer packaging, release pipeline, and clean-machine verification

**Goal:** deliver the actual download/install/use-without-a-terminal outcome
after both onboarding paths are independently complete.

**Deliverables**

- [ ] Startup surface remains visible until the sidecar is ready; failures and
      timeouts show Retry, Quit, and Copy Diagnostic Report
- [ ] Packaged diagnostics for bundled Node, Homebrewery, Chromium launch,
      minimal verified PDF smoke build, app-data writability, and project paths;
      no npm/Git/Rust/Poppler remediation in the release UI
- [ ] Windows release console suppression and NSIS offline WebView2 installer
- [ ] Tag-triggered release matrix publishes Windows NSIS and Linux deb/AppImage
      only. macOS may build only on manual dispatch as an internal Actions
      artifact and must be rejected by the public release job.
- [ ] Pre-release verification, native builds, artifact checks, version checks,
      `SHA256SUMS.txt`, and unsigned `desktop-v0.1.0-preview.1` publication
      behind the protected `preview-release` environment
- [ ] Download-first end-user documentation, exact nvm/fnm `EBADENGINE`
      recovery plus Docker alternative for contributors, config/workspace and
      uninstall documentation, and M10 completion evidence

**Acceptance criteria**

- Clean Windows 10/11 x64, Debian/Ubuntu x86_64, and Fedora/Bazzite-compatible
  machines with no developer tools complete offline first run, linked and
  managed builds, preview/export, relaunch, and uninstall without a terminal.
- Repeat with spaces and non-ASCII paths.
- `.exe`, `.deb`, and `.AppImage` use the full core pipeline.
- No failing verification/package/checksum job and no macOS artifact can reach
  the public release.
- Do not mark done until public artifacts, clean-machine evidence, pushed
  `main`, and a clean worktree are recorded.

**Non-goals:** signing, public macOS packaging, composition, or AI/web-image
features.

**Status:** `NOT STARTED`
**Handoff notes:** —

---

## Open risks / unresolved technical questions

Track anything discovered mid-implementation here rather than letting it
disappear when a session ends. Update in place; don't just append forever —
mark resolved items `[RESOLVED: <how>]` rather than deleting them.

- [x] **Homebrewery renderer integration point unknown.** [RESOLVED: pinned
      commit `f88d6fd844863add0d0dde01bea2c6fb069c4bdd` exports the required
      default `render` function from `shared/markdown.js`; the adapter path is
      documented in `packages/renderer/README.md`.]

- [x] **Node engine floor unverified.** [RESOLVED: the pinned checkout declares
      Node `>=26.4.0` and npm `>=10.8 <12`; the repository pins Node 26.7.0.]
- [x] **Homebrewery's save/share routes expect MongoDB**; [RESOLVED: renderer
      integration imports `shared/markdown.js` directly and the native and
      Docker acceptance builds passed without starting the Homebrewery server
      or any database.]
- [ ] **Live ComfyUI GPU/model compatibility remains unverified.** M6's
      network protocol and recovery acceptance is covered by a faithful
      loopback API service, including actual process termination and restart
      with no duplicate submission. Validate the configured workflow against
      a live ComfyUI installation when one is available.
- [x] **Docker parity for the renderer.** [RESOLVED: Compose built the image,
      reported Chromium and Poppler present, and produced structurally
      equivalent output with an identical extracted-text SHA-256.]
- [x] **GitHub SSH push unavailable to Codex execution environment.**
      [RESOLVED: M9 pushes initially returned `Permission denied (publickey)`.
      Authentication-check commit `2418736` later reached GitHub and synchronized
      `main`; a 2026-08-23 `git push --dry-run origin main` from the current
      development process also succeeded.]
- [ ] **M7 visual browser pass pending.** The in-app browser runtime reported
      no available browser instances. Production HTML/assets, localhost API,
      navigation/page source, and real build flows were verified, but a
      human-style visual/responsive inspection should be performed when a
      browser surface is connected.
- [ ] **Live JSON HTTP transform service compatibility remains unverified.**
      M8's adapter contract, bounded request body, response validation, timeout,
      credential indirection, build integration, and ComfyUI handoff are covered
      by controlled providers/mocked HTTP. Validate a chosen external service
      against `packages/ai/README.md` when credentials and an endpoint exist.
- [ ] **Pinned Homebrewery variable evaluation has two high-severity npm
      advisories.** Production `npm audit` reports `marked-variables@1.0.5`
      through `expr-eval@2.0.2` (`GHSA-8gw3-rxh4-v6jx` and
      `GHSA-jc85-fpwf-qm7x`), with no upstream fix available. This is an
      existing renderer dependency, not Tauri code; local vault content should
      still be treated as trusted until Homebrewery replaces or constrains the
      evaluator. Removing the extension would break renderer parity and is not
      being hidden as a packaging fix.
- [ ] **M9 Windows/macOS artifacts have not executed in CI.** The native matrix
      uses Windows for NSIS, macOS for app/dmg, and Linux for deb/AppImage, but
      only Linux was built locally during M9. The repository is now synchronized;
      run the `Desktop installers` workflow and inspect the artifacts in M10.
- [ ] **M9 interactive native UI pass is limited to virtual-display launch.**
      The AppImage stayed alive under Xvfb and spawned its bundled sidecar, and
      native bridge contracts compile, but folder-dialog, drag/drop, menu,
      notification, and tray interactions still need a human pass on each OS.
- [ ] **Current host lacks native Tauri development headers.** Rust 1.98 and
      rustfmt are installed and M10a formatting passes, but native `cargo check`
      stops at missing `libdbus-1-dev`; the documented GTK/WebKit headers are
      also absent. Their apt installation requires an interactive sudo password.
      Re-run the baseline Cargo check after the host owner installs them.
- [ ] **The registered practical vault is not yet a valid project.**
      `config/sources.local.json` records `TheBigVaultOfDnD`, but that external
      repository has no `.homebrew-pipeline/config.json`; the desktop/web UI
      correctly reports it unavailable. Do not add output/state files to that
      separate repository without an explicit project configuration decision.

---

## Agent handoff log

Append an entry every time you stop work, regardless of whether a milestone
was completed. This is the mechanism that prevents development from ending
abruptly with no record of state.

```
### <date> — <milestone worked on>
Status change: <e.g. "M1: NOT STARTED -> IN PROGRESS">
What was done:
What was verified (tests run, commands executed):
What's left / where to pick up:
Any new entries added to "Open risks" above:
```

### Round 1 — co-developer review, tracker revised (no implementation started)
Status change: none (all milestones still `NOT STARTED`)
What was done: reviewed by a second agent. Five adjustments proposed and
accepted, with one partial pushback:
1. M0 trimmed — React deferred to M7, Docker moved to non-blocking-but-
   gated-by-M1 rather than gating M0 itself. Native toolchain versions
   confirmed and recorded in M0 (Node 26.7.0 / npm 11.19.0 / Docker 26.1.5
   / Compose 2.26.1).
   *Adjustment on top of the review's proposal:* added an explicit M1
   acceptance criterion requiring the Docker run to reproduce the native
   result, so deferring Docker verification in M0 doesn't become
   deferring it indefinitely. Also added an Open Risks entry to track this.
2. M1 priority confirmed unchanged.
3. `ImageProvider` interface + manual/local implementation moved from M6
   into M2, on the reasoning that local images are basic workflow, not an
   advanced feature. M6 narrowed to "add the ComfyUI implementation of an
   already-established interface."
4. Milestone build order reprioritized: 0, 1, 2, 3, 4, 6, 7, 5, 8, 9
   (automatic pagination moved after the web UI, as an enhancement).
   Verified this doesn't violate any stated dependency. Noted that spec
   §13 already explicitly permits deferring automatic pagination past the
   first end-to-end build — this ordering uses an allowance the original
   milestone draft didn't take advantage of, rather than cutting a corner.
5. M3's absolute "every error carries a taxonomy code" requirement relaxed
   to: specific codes for expected/anticipated failures, `INTERNAL_ERROR`
   fallback wrapping unexpected exceptions with cause preserved. Renamed
   the proposed `BrewcraftError` to `PipelineError` for consistency with
   the project's actual name — no prior reference to "Brewcraft" exists
   anywhere else in this project.
What was verified: none (planning-only round, no code written)
What's left / where to pick up: Milestone 0, as originally planned
Any new entries added to "Open risks" above: Docker-parity-for-the-renderer
entry (see above)

### Round 2 — co-developer review, M0/M1 Chromium mismatch fixed
Status change: none (all milestones still `NOT STARTED`)
What was done: co-developer flagged that M0's `doctor` acceptance criteria
required reporting "Chromium install present" while nothing in M0 installs
Chromium — Playwright/Chromium was only ever introduced operationally in
M1. Fixed by making M0's check `present/missing` and explicitly non-fatal
(same treatment as ComfyUI reachability), and adding an explicit M1
deliverable to install/configure Playwright's Chromium, natively and in
Docker, with a concrete follow-up check: re-running `doctor` after M1
should flip Chromium from `missing` to `present`.
What was verified: none (planning-only round, no code written)
What's left / where to pick up: Milestone 0
Any new entries added to "Open risks" above: none — this was a
deliverable/acceptance-criteria consistency fix within existing milestones,
not a new open question

### 2026-08-23 — Milestones 0 and 1 implementation
Status change: `M0: NOT STARTED -> DONE`; `M1: NOT STARTED -> DONE`
What was done: initialized the TypeScript/npm-workspaces repository; added
quality tooling, the CLI and diagnostic checks; pinned Homebrewery 3.22.0 at
commit `f88d6fd844863add0d0dde01bea2c6fb069c4bdd`; registered
`TheBigVaultOfDnD` as a read-only local/Compose source; implemented the sole
Homebrewery adapter boundary, V3 theme compilation, loopback-only asset
serving, external-network blocking, Playwright Letter export, and the minimal
Poppler verifier; added the static fixture and repeatability/boundary tests;
and built an unprivileged Docker runtime with Chromium and Poppler.
What was verified (tests run, commands executed): `npm run typecheck`,
`npm run lint`, `npm run test`, `npm run test:integration`, native
`homebrew-pipeline doctor`, native single-file CLI build, `docker compose
build app`, container `doctor`, and container single-file CLI build. Native
and container outputs were one 612 × 792 pt Letter page each; extracted text
was identical (SHA-256
`25322deb4b5a2294a14b07bbb042450177ba6a6aa2452114a1c2bdfbeabdd57c`).
The final PDF was rasterized and visually inspected successfully.
What's left / where to pick up: Milestone 2. Build the AST-based Obsidian
adapter and normalized IR against the registered practical vault, then add
manual/local image resolution. Do not reuse a regex-first parser.
Any new entries added to "Open risks" above: none. The renderer integration,
engine-floor, MongoDB-independence, and Docker-parity risks were resolved in
place.

### 2026-08-23 — Milestone 2 implementation
Status change: `M2: NOT STARTED -> DONE`
What was done: added the unified/remark AST parser, normalized document IR,
Homebrewery serializer, Zod-validated project configuration with include and
exclude enforcement, the provider-neutral image boundary, and a manual/local
provider with case-insensitive indexing, file-signature validation, SHA-256
checksums, atomic installation, and canonical asset references. Extended the
renderer asset server for installed project images and wired the CLI through
the complete source → IR → provider → serializer → renderer path.
What was verified (tests run, commands executed): `npm run typecheck`, eight
unit tests, two integration tests, source hash before/after the Obsidian build,
two-page Letter PDF verification, page rasterization and visual inspection,
and a read-only parse of the practical vault's `Hongshan Weapons.md` into 22
IR nodes. The inline-code and fenced-code `[[not a link]]` regression passes.
The rebuilt Docker image also completed the two-page fixture build.
What's left / where to pick up: Milestone 3 job manifests, locks, structured
errors, restart/resume, source drift checks, and job inspection CLI commands.
Any new entries added to "Open risks" above: none.

### 2026-08-23 — Milestone 3 implementation
Status change: `M3: NOT STARTED -> DONE`
What was done: replaced the direct in-memory CLI sequence with a durable
eight-stage job service; added strict Zod manifest/artifact schemas, atomic
writes, SHA-256 artifact references, JSONL stage logs, exclusive lock files
with stale-process recovery, source-drift rejection, typed `PipelineError`
codes, and read-only `jobs` / `job <id>` inspection commands.
What was verified (tests run, commands executed): `npm run typecheck`,
`npm run lint`, eleven unit tests, and three browser-backed integration tests.
The recovery test starts a real CLI child, waits for manifest state
`render/running`, sends SIGKILL, then launches a fresh CLI process. The final
manifest is `complete`; snapshot started once and render started twice.
Separate tests prove a second writer receives `JOB_LOCKED` and a corrupted
`source.sha256` is reported by field name.
What's left / where to pick up: Milestone 4 single-scan batch discovery,
content/config/dependency cache keys, render skipping, and per-file summary.
Any new entries added to "Open risks" above: none.

### 2026-08-23 — Milestone 4 implementation
Status change: `M4: NOT STARTED -> DONE`
What was done: added `build-dir`, single-pass recursive Markdown/image
discovery with include/exclude rules, a strict atomic cache, full build keys
(source, referenced assets, config, layout/template, pinned Homebrewery
revision, renderer version), render-bypassing cache hits, and per-file plus
aggregate status reporting. Added an explicit writable state-root override
so Docker keeps manifests and caches outside its read-only source mount.
What was verified (tests run, commands executed): `npm run typecheck`,
`npm run lint`, twelve unit tests, three browser-backed integration tests,
an actual CLI batch run (`rebuilt` then `unchanged`), and the 11-file cache
acceptance test with renderer and scan spies. A read-only practical-vault
scan found 945 Markdown sources and 42 images in exactly one scan. The final
two-page Letter PDF was checked with Poppler, rasterized, and visually
inspected. The rebuilt Docker image passed `doctor` and reproduced the same
verified two-page build with the source mount read-only.
What's left / where to pick up: follow the agreed milestone order in this
tracker; M6 (ComfyUI provider) is next, followed by M7 and then M5.
Any new entries added to "Open risks" above: none.

### 2026-08-23 — Milestone 4.5 implementation
Status change: `M4.5: NOT STARTED -> IN PROGRESS -> DONE`; M3/M4 overview
drift corrected to match their completed sections and handoff records.
What was done: preserved the external QA report; replaced the generated-bin
target with a committed launcher; documented Node/npm/Poppler, submodule,
Playwright, native, and Docker setup in literal order; made `doctor` enforce
the declared Node floor and provide actionable failure guidance; removed
the shared practical-vault label; generalized the Compose mount to
`/projects/vault`; and documented build-dir plus job inspection commands.
What was verified (tests run, commands executed): 16 unit tests including
below-floor Node and every remediated diagnostic family; typecheck and lint;
three browser-backed integration tests; and an isolated local clone with no
`node_modules`, `dist`, or initialized submodule. Its first `npm install`
linked `../@homebrew-pipeline/cli/bin/homebrew-pipeline.js`; the pre-build
launcher gave the expected build instruction; the first build, doctor, and
fixture PDF succeeded without reinstalling. README-only Docker build,
doctor, and fixture export also succeeded with the source mounted read-only
at `/projects/vault`. Both PDFs were one-page Letter documents with 613
extractable characters.
What's left / where to pick up: M6 ComfyUI provider integration behind the
existing `ImageProvider` interface. CI remains a useful separate follow-up,
not an M4.5 blocker.
Any new entries added to "Open risks" above: none.

### 2026-08-23 — Milestone 6 implementation
Status change: `M6: NOT STARTED -> IN PROGRESS -> DONE`
What was done: added the optional ComfyUI provider behind M2's existing
`ImageProvider`; strict configuration/workflow validation; deterministic graph
mutation; health, submit, poll, timeout, download, verification, checksum, and
atomic install behavior; durable prompt-ID resume state; manual prompt/seed CLI
options for single and batch builds; cache/job identity coverage; and exact M3
error-code mapping. Documented setup and the one-generated-image M6 scope.
What was verified (tests run, commands executed): `npm run typecheck`, `npm
run lint`, 20 unit tests, and five integration tests. A loopback
ComfyUI-compatible server exercised the full protocol and BuildService/IR path.
A child process was actually sent SIGKILL after durable submission; its restart
finished the same remote prompt with exactly one submission. `docker compose
build app` also completed a clean install, Chromium setup, and workspace build.
The final restricted-sandbox integration attempt was denied loopback binds
(`listen EPERM`); the unchanged suite passed 5/5 immediately when granted its
required loopback permission.
What's left / where to pick up: M7 functional local web UI. Live ComfyUI
GPU/model compatibility is not claimed; validate it when a suitable service is
available. The automated protocol and recovery acceptance criteria are met.
Any new entries added to "Open risks" above: live ComfyUI compatibility was
narrowed to its remaining environmental check. GitHub SSH push is unavailable
because this execution environment exposes neither a usable key nor SSH agent;
retry after every milestone.

### 2026-08-23 — Milestone 7 implementation
Status change: `M7: NOT STARTED -> IN PROGRESS -> DONE`
What was done: added the loopback-only Fastify API, atomic core project
registry, production Vite/React app, and the seven required control-panel pages.
All build, batch, manifest, log, source-discovery, and project actions use the
same core services and data structures as the CLI. Added strict request/path
validation, responsive plain CSS, native and Docker mount documentation, and
production start scripts.
What was verified (tests run, commands executed): typecheck, lint, 24 unit
tests, six integration tests, production TypeScript/Vite build, and a running
production server on `127.0.0.1:4173`. Its live API discovered an independent
temporary project, completed and verified a real one-page Letter PDF, completed
a real batch, returned `unchanged` on repetition, and exposed the standard
durable manifests. The parity test verified the eight standard artifact
references and byte-identical manifest when the same batch service was called
directly. The initial packaged start path failed, was corrected, and now has a
regression test. `docker compose build app` completed a fresh dependency and
Chromium install, full TypeScript compilation, and production Vite build.
What's left / where to pick up: M5 automatic pagination is next in the agreed
priority order. A connected browser should perform the deferred visual and
responsive review; the in-app browser runtime exposed no available instance in
this session.
Any new entries added to "Open risks" above: M7 visual browser pass pending.
GitHub SSH push remains unavailable and must be retried after this commit.

### 2026-08-23 — Milestone 5 implementation
Status change: `M5: NOT STARTED -> IN PROGRESS -> DONE`
What was done: added marker-backed DOM block measurement, deterministic
previous-boundary page-break insertion, a ten-retry ceiling with typed failure,
preservation of explicit source-positioned page breaks, paginated IR/candidate
artifacts, and per-pass HTML/geometry/PNG previews. Refactored the loopback,
asset-contained, network-blocked Chromium loader so measurement and PDF export
share the same renderer boundary.
What was verified (tests run, commands executed): typecheck, lint, 26 unit
tests, seven integration tests, and Docker compilation. A 34-section fixture
with no manual break converged in three passes to a verified three-page Letter
PDF; all final preview PNGs were visually inspected. A manual break stayed at
its original IR source position and produced exactly two pages. A pathological
never-fits block reached three configured retries/four measurement passes and
reported `PAGINATION_FAILED` with the ceiling. Source files remained unchanged.
What's left / where to pick up: M8 optional bounded AI transforms, then M9
desktop packaging. The explicitly deferred pagination refinements remain
heading-orphan avoidance and table/statblock keep-together policies.
Any new entries added to "Open risks" above: none. Live ComfyUI, M7 visual web
review, and GitHub SSH push remain the recorded external limitations.

### 2026-08-23 — Milestone 8 implementation
Status change: `M8: NOT STARTED -> IN PROGRESS -> DONE`
What was done: added the provider-neutral AI package, strict two-task request
and response unions, hard input/output-token bounds, a validation service, and
an environment-credentialed JSON HTTP adapter. Added explicit per-job CLI/web
controls; cache/job identity and typed errors; independent paragraph rewrite;
validated image-prompt handoff to ComfyUI; and transactional transform metadata.
AI remains disabled by default and receives no history, tools, filesystem paths,
job state, or workflow authority.
What was verified (tests run, commands executed): typecheck, lint, 33 unit
tests, seven integration tests, and a clean `docker compose build app` from a
328-package workspace install. The container compiled every TypeScript
workspace and built the production web client with Chromium installed.
Disabled builds never called an injected provider. Oversized input was rejected
pre-call; deliberately malformed output failed with `AI_INVALID_RESPONSE`
before resolved IR/transform files existed; the HTTP mock saw one exact bounded
request; and ComfyUI received the exact validated generated prompt. All prior
deterministic integration suites passed.
What's left / where to pick up: M9 Tauri desktop packaging is the remaining
planned milestone. It requires Rust/Tauri system prerequisites and native CI
targets; preserve the existing core and keep document processing out of the
desktop shell.
Any new entries added to "Open risks" above: live JSON HTTP transform service
compatibility. Live ComfyUI, M7 visual review, and GitHub SSH push remain open.

### 2026-08-23 — Milestone 9 implementation
Status change: `M9: NOT STARTED -> IN PROGRESS -> DONE`
What was done: installed the deferred Rust/Tauri host prerequisites and added a
Tauri 2 desktop workspace. The shell launches the existing compiled web/core
runtime through a bundled Node 26 sidecar and contains no converter logic.
Added native folder selection with scoped access, drag/drop registration,
desktop notifications, application/tray menus, optional close-to-tray, and
debounced folder-watch controls that invoke the cached batch service. Added a
portable PDF.js verifier, platform-specific bundle targets, reproducible
sidecar/resource preparation, a general CI workflow, and a native Linux,
Windows, and macOS installer matrix.
What was verified (tests run, commands executed): TypeScript typecheck, ESLint,
Prettier, Rust formatting and Cargo check, 37 unit tests, and seven Chromium
integration tests. A clean Docker build also completed from a fresh dependency
install after generated Tauri payloads were excluded from its context. A staged
copied Node executable served the packaged API and
reported Node 26.7.0 over loopback. Tauri produced an inspected 400 MiB deb
(`4874eca32d50ae474453e6bad1964ddbe94967f8e2f84e8e22c20491d3652675`)
and 440 MiB AppImage
(`9b80f92035b636034b98ff0043803b6f6840738b6c0da13148e2ed26a97ddbc6`).
The AppImage stayed running for the full Xvfb smoke-test window and its process
tree showed the mounted `brewvault-node` launching `desktop-sidecar.mjs`.
What's left / where to pick up: run the committed native matrix on GitHub,
perform interactive folder/menu/drop/notification/tray checks on all three
operating systems, and decide whether the practical vault should receive its
missing project configuration. No planned implementation milestone remains.
Any new entries added to "Open risks" above: inherited `expr-eval` advisories,
unexecuted Windows/macOS CI, limited interactive native UI coverage, and the
practical vault's missing project config. GitHub SSH, live ComfyUI/AI adapters,
and the M7 visual review remain open.
Commit/push result: milestone commit `e7f4197` was created locally. Its
immediate `git push origin main` attempt failed with GitHub
`Permission denied (publickey)`, leaving the local branch five commits ahead
of the last known `origin/main` and zero commits behind at that point. The
subsequent documentation-only handoff commit and its final push retry add one
local commit; the retry failed with the same SSH error.

### 2026-08-23 — Milestone 10 definition and developer handoff
Status change: `M10: absent -> NOT STARTED`
What was done: translated the user requirement for a terminal-free release
into a bounded milestone covering versioned `.exe`, `.deb`, and `.AppImage`
artifacts, checksums/releases, a guided and safe first-run project flow,
friendly startup recovery, and clean-machine acceptance. Added root agent
instructions and a developer handoff with architecture invariants, exact pickup
files, development commands, verification baseline, and known external state.
Reframed the README so npm/Rust setup is explicitly developer-only.
What was verified (tests run, commands executed): documentation formatting and
repository consistency checks are required before the handoff commit. No
product code was changed and M10 implementation was deliberately not started.
What's left / where to pick up: implement M10 from tests outward, beginning
with shared-core first-run detection and atomic project-config creation. Then
build the wizard, recovery UX, tagged release publication, and cold-machine
Windows/Linux acceptance tests.
Any new entries added to "Open risks" above: none. The historical SSH problem
is marked resolved because `origin/main` and local `main` were synchronized at
authentication-check commit `2418736` and a fresh SSH push dry-run succeeded.

### 2026-08-23 — Milestone 10a implementation
Status change: `M10a: NOT STARTED -> IN PROGRESS -> DONE`
What was done: adopted the split M10 tracker, added the atomic and symlink-safe
project-config service, registry v2 migration/state, OS config/app-data routing,
the six M10a APIs, linked-vault onboarding, verification-gated PDF serving, and
the simplified Documents/Advanced workspace. Folder Watch moved under Advanced
with Batch, Jobs, Settings, and Diagnostics. Linked removal is unregister-only.
What was verified (tests run, commands executed): Node 26.7/npm 11 typecheck,
lint, formatting, 48 unit tests, and 7 integration tests passed. A production
local browser run created configuration for an independent temporary vault with
spaces in its path, built a real verified Homebrewery PDF, displayed the PDF in
the preview, exercised Advanced, and checked the 540-pixel layout. Rust 1.98
`cargo fmt --check` passed. Native Linux `cargo check` reached the missing
`libdbus-1-dev` system dependency; the documented GTK/WebKit development
packages are also absent and their installation requires interactive sudo.
What's left / where to pick up: merge/tag/push M10a, then branch
`feature/m10b-managed-import-export` from the completed baseline and implement
one-file managed import, warning-preserving asset copying, verified atomic
export, and keep/delete removal.
Any new entries added to "Open risks" above: this host's missing native Tauri
development headers; see `reports/M10A_COMPLETION_REPORT.md`. No practical-vault
files were changed.
Commit/push result: feature commit `b63a0d0` merged to local `develop` as
`22160d4` and local `main` as `d6d4df2`; annotated tag `m10a-complete` points to
the main merge. `git push origin develop main m10a-complete` failed because the
HTTPS remote has no available username/credential helper. A credential-free SSH
fallback was verified against GitHub's published Ed25519 host key and failed
with `Permission denied (publickey)`. Local history is complete; remote refs
remain at `1127063` until the repository owner restores authentication.

### 2026-08-24 — Milestone 10b implementation
Status change: `M10b: NOT STARTED -> IN PROGRESS -> DONE`
What was done: added AST-derived standard/Obsidian image discovery, isolated
one-file app-data workspaces, typed import warnings, a versioned one-document
manifest, digest-rechecked atomic PDF export, verified-preview rechecking,
managed keep/delete removal, and the complete native/web Open Markdown File and
Save PDF flows. Linked projects remain unregister-only.
What was verified (tests run, commands executed): Node 26.7/npm 11 typecheck,
lint, formatting, 56 unit/API tests, and all 8 real-render integration tests
passed. Rust 1.98 formatting passed. A production browser run imported one file
from a path with spaces, displayed a remote-image warning, built and previewed a
real verified PDF, exported a valid one-page PDF, and exposed separate managed
keep/delete actions. Direct inspection proved sibling Markdown absent and
original source/assets byte-identical. The restricted integration attempt was
denied temporary loopback binds; the unchanged suite passed 8/8 with the
required permission.
What's left / where to pick up: M10b is locally merged and tagged. Stop at this
boundary and wait for the user's revised product direction; do not start M10c
from the superseded plan.
Any new entries added to "Open risks" above: none. The existing GitHub
authentication and native Linux Tauri-header limitations remain recorded.
Commit/push result: feature commit `8f69f5f` merged to local `develop` as
`f8a9d5d` and local `main` as `d7eef70`; annotated tag `m10b-complete` points to
the main merge. `git push origin develop main m10b-complete` failed with
`fatal: could not read Username for 'https://github.com': No such device or
address`. No remote publication is claimed. The feature branch is intentionally
retained until publication succeeds.

# Milestones 2–4 Completion Report

Date: 2026-08-23  
Scope: Obsidian/local-image workflow, durable jobs, and cached batch builds

## Outcome

Milestones 2, 3, and 4 are complete. BrewVault now converts configured
Obsidian-style Markdown and local images into verified Letter PDFs, records
every build as recoverable disk state, and scales to directory batches
without rerendering unchanged documents.

The practical source vault is registered locally at
`/home/luisepc-debian/Documents/TheBigVaultOfDnD` and was used read-only.
No files in that vault were changed.

## Features delivered

- M2: unified/remark AST parsing, normalized document IR, bounded wikilink
  conversion that preserves code, Homebrewery serialization, strict project
  configuration, and a checksum-addressed manual/local image provider.
- M3: eight manifest-backed build stages, atomic artifacts and manifests,
  SHA-256 references, JSONL logs, exclusive stale-aware locks, source-drift
  protection, structured error codes, restart/resume, and `jobs` / `job`
  inspection commands.
- M4: `build-dir`, one recursive discovery pass per invocation, shared asset
  inventory, cache keys covering all specified source/config/dependency
  inputs, true render skipping, and `unchanged` / `rebuilt` / `failed`
  summaries.
- Runtime boundary: `PIPELINE_STATE_ROOT` keeps mutable jobs and cache under
  the writable output volume while the Docker source vault stays read-only.

## Acceptance evidence

- Quality gates: TypeScript build/typecheck and ESLint pass.
- Automated tests: 12 unit tests and 3 integration tests pass.
- Recovery: a real CLI child was SIGKILLed at `render/running`; a fresh
  process resumed from its manifest, ran snapshot once and render twice, and
  completed successfully.
- Concurrency/validation: lock contention returns `JOB_LOCKED`; a corrupt
  manifest reports the exact invalid field (`source.sha256`).
- Cache scale: an 11-file first run rebuilt 11; the unchanged second run
  rebuilt 0 and invoked the renderer 0 additional times; editing one source
  rebuilt only that source; editing one referenced image rebuilt only its
  consumer. The scan spy recorded exactly one scan per invocation.
- Practical vault: one read-only scan discovered 945 Markdown files and 42
  supported image assets.
- PDF: the retained example is a visually inspected, extractable two-page
  Letter PDF (612 × 792 points) with the local SVG, converted wikilinks,
  preserved code examples, and explicit page break.
- Docker: the rebuilt pinned image passed diagnostics and generated a
  verified two-page PDF while the practical vault mount remained read-only.

## Git history

- `85f3414` — M0–M1 foundation and deterministic PDF slice
- `0bca614` — M2 Obsidian AST and local images
- `71b080f` — M3 durable job recovery
- The M4 implementation, tracker update, and this report are committed
  together as the next milestone commit.

## Next milestone

Per the agreed tracker order, continue with M6: add a ComfyUI implementation
behind the existing provider-neutral image interface. M7 follows, then M5.

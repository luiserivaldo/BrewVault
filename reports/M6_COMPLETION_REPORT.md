# Milestone 6 Completion Report

Date: 2026-08-23  
Scope: optional ComfyUI image generation through the existing image-provider boundary

## Outcome

Milestone 6 is complete. A project can opt into ComfyUI, provide one manual
image prompt and optional deterministic seed, and carry the generated image
through the same normalized document IR, durable job, asset installation, and
PDF pipeline used by manual/local images. ComfyUI is optional: an unreachable
service yields a typed failure for that build and does not prevent the CLI or
manual provider from operating.

## Changes

- Added strict Zod schemas for ComfyUI connection details, node mappings, and
  API-format workflow graphs. URLs are limited to HTTP(S) without embedded
  credentials, and workflow paths remain inside the project root.
- Added pure workflow mutation for prompt, seed, and filename-prefix nodes.
- Implemented health, submit, poll, bounded timeout, download, image-signature
  verification, SHA-256 checksum, atomic installation, and canonical asset
  references behind M2's `ImageProvider` interface.
- Persisted the remote prompt ID and request identity before polling. Resume
  rejects changed prompt/workflow/seed/prefix inputs and reuses the accepted
  remote job after interruption.
- Added `--image-prompt` and `--image-seed` to single and directory builds,
  included them in job/cache identity, and mapped provider failures into M3's
  three ComfyUI error codes.
- Documented provider configuration and the M6 one-generated-image contract in
  the README and `workflows/comfyui/README.md`.

## Verification

- `npm run typecheck`: pass
- `npm run lint`: pass
- Unit suite: 20/20 pass
- Browser and provider integration suite: 5/5 pass
- The protocol test exercised health, workflow mutation, one submission,
  polling, download, signature validation, checksum, install, and canonical IR
  reference through a loopback ComfyUI-compatible server.
- The recovery test launched a real child process, waited until its prompt ID
  was durably recorded, sent SIGKILL mid-poll, restarted it, and confirmed the
  original prompt completed with exactly one server-side submission.
- A full BuildService test confirmed the installed ComfyUI image appears in
  the resolved document artifact and completed job manifest, while invalid
  invocation maps to `COMFYUI_INVALID_WORKFLOW`.
- `docker compose build app`: pass with a fresh install, Playwright Chromium,
  and full workspace compilation.

The final integration rerun initially failed inside the restricted execution
sandbox because loopback `listen()` was denied with `EPERM`; its dependent
tests then timed out. Re-running the unchanged suite with loopback permission
passed all 5/5 tests in 2.04 seconds. This was an execution-policy limitation,
not an application or test regression.

## Findings and limits

The M2 provider seam did not require redesign, which confirms it was cut at
the intended boundary. Durable remote-job identity had to be included in the
job and batch-cache inputs so a changed prompt or seed cannot reuse stale
output.

No live ComfyUI GPU/model installation was available. M6's accepted
real-or-faithfully-mocked protocol criterion is satisfied, but live workflow
and model compatibility remains recorded as an open environmental check.
GitHub push also remains unavailable in this execution environment because no
SSH agent/key is exposed; local milestone commits are retained for later push.

# Milestone 8 Completion Report

Date: 2026-08-23  
Scope: optional, bounded, explicitly enabled text transforms

## Outcome

Milestone 8 is complete without making AI part of BrewVault's operation. The
deterministic pipeline remains the default and works unchanged with no provider.
A job may explicitly request one or both bounded content transforms: independent
paragraph rewrites and an image prompt passed into the existing ComfyUI seam.

## Changes

- Added provider-neutral `TextTransformProvider` and `TextTransformService`
  boundaries in a separate `packages/ai` workspace.
- Added strict discriminated Zod schemas for only `rewrite` and `image_prompt`,
  with an 8,000-character combined input ceiling, a 2,048 output-token ceiling,
  task-specific output limits, and no extensible/tool fields.
- Added a generic JSON HTTP adapter with bounded timeout, HTTP(S)-only URLs,
  no embedded credentials, and optional Bearer credentials read solely from a
  named environment variable.
- Added `--ai-rewrite <instruction>` and `--ai-image-prompt` to single/batch
  CLI builds and equivalent explicit web controls. Project configuration alone
  never triggers a provider call.
- Included transform choices and provider config in job/cache identity, added
  three typed AI errors, and recorded valid transform results/metadata with the
  resolved document artifact.
- Fed validated image-prompt output directly into M6's existing ComfyUI
  provider; AI never calls ComfyUI or controls workflow stages itself.

## Verification

- `npm run typecheck`: pass
- `npm run lint`: pass
- Unit suite: 33/33 pass
- Integration suite: 7/7 pass
- `docker compose build app`: pass from a clean 328-package workspace install;
  the container compiled every TypeScript workspace and built the production
  web client with Chromium installed.
- An injected provider remained completely unused during an ordinary build and
  the manifest retained `rewriteProvider: none`.
- An enabled rewrite received exactly `task`, `text`, `instruction`, and
  `maxOutputTokens`, wrote validated prose into resolved IR, and recorded its
  transform artifact.
- Oversized input was rejected before the provider spy was called.
- Deliberately malformed provider JSON produced `AI_INVALID_RESPONSE` in the
  assets stage before `resolved.json` or any transform artifact existed.
- A mocked HTTP adapter received exactly one strict request body, with no
  history/messages/tools/job data, and honored the configured output-token cap.
- The ComfyUI integration confirmed the exact validated AI-generated prompt was
  injected into its configured workflow node.

## Findings and limits

No live AI service or credential was available or required. The documented
JSON HTTP contract is verified with controlled providers and mocked transport;
compatibility with a chosen external adapter remains recorded in Open Risks.
AI web-image search, chat context, tool calling, multi-turn state, and workflow
orchestration remain deliberately unsupported.

GitHub SSH still exposes no usable identity to this process, so remote pushes
remain blocked; the local milestone commit is the durable handoff point.

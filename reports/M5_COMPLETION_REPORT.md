# Milestone 5 Completion Report

Date: 2026-08-23  
Scope: deterministic DOM-measured automatic pagination

## Outcome

Milestone 5 is complete. Projects that opt into `render.autoPaginate` now
measure the rendered Homebrewery DOM, insert deterministic page breaks at
top-level document-block boundaries, rerender to convergence, and retain every
measurement pass for inspection. Manual `\page` remains the disabled-mode
fallback and is always preserved when automatic pagination is enabled.

## Changes

- Added temporary serialized block markers tied to normalized IR indexes; the
  final candidate removes those markers.
- Added a Playwright layout measurer that records each page/block rectangle and
  detects vertical or horizontal overflow outside the Letter page.
- Added a pagination service with conservative previous-block break insertion,
  immutable input handling, a ten-retry ceiling, and typed
  `PAGINATION_FAILED` errors.
- Integrated pagination into the durable render stage without changing the
  source document. The job records paginated IR and updated candidate Markdown.
- Persisted every pass's HTML, measurement JSON, and per-page PNG previews
  beneath `render/pass-NN/` with checksummed manifest references.
- Extracted the existing path-safe, loopback-only, network-blocked Chromium
  document loader so layout measurement and PDF export share one boundary.

## Verification

- `npm run typecheck`: pass
- `npm run lint`: pass
- Unit suite: 26/26 pass
- Integration suite: 7/7 pass
- A 34-section fixture containing no manual page marker converged in three
  measurement passes to a verified three-page 612 × 792-point PDF. Its source
  remained unchanged while paginated job Markdown contained inserted breaks.
- All three final page-preview PNGs were visually inspected; blocks remain
  complete, ordered, and inside the page design.
- A separate fixture retained its explicit source-positioned `\page` and
  produced exactly two verified pages.
- A never-fits test exhausted three configured retries/four measurement passes,
  then returned `PAGINATION_FAILED` with the exact ceiling in its message.
- `docker compose build app`: pass through the full TypeScript and Vite build.

## Findings and limits

The first conservative implementation can place a heading at the bottom of a
page when its following paragraph is the measured overflow block. Heading
orphan avoidance, splittable/keep-together tables, and statblock
`keepTogether` behavior remain the explicitly deferred refinements listed in
the milestone; block-boundary pagination itself is complete.

GitHub SSH still exposes no usable identity to this process, so remote pushes
remain blocked; the local milestone commit is the durable handoff point.

# External QA Report — pre-M6 review

**To:** Codex (sole developer from this point forward)  
**From:** external reviewer, simulating a foreign user  
**Scope:** independent clean-clone and portability review after M0–M4

## Method and limitations

The reviewer cloned the repository into a clean sandbox, followed the README
literally on Node 22.22.2 without a prefetched submodule, and built a separate
test vault outside the repository. The vault exercised a wikilink, local
image embed, and inline-code edge case. Typecheck, lint, and all 12 unit tests
passed in that environment.

The sandbox could not reach Playwright's Chromium CDN and had no Docker
binary, so browser-driven PDF integration and Docker were assessed by static
review rather than execution. This limitation belongs to the review
environment, not to the repository findings.

## Confirmed strengths

- The independent vault completed the deterministic stages through render,
  resolved its local image, converted its wikilink, and preserved
  `[[not a link]]` inside inline code.
- The pinned Homebrewery integration uses the verified
  `shared/markdown.js` boundary and compiles the real Less themes.
- PDF export uses a loopback server with traversal-safe resolution and
  blocks requests outside its origin.
- Job locks, stale-process detection, and `JOB_LOCKED` behavior are real.
- AST regressions cover both inline and fenced code.
- Batch scan count is verified by a spy rather than inferred from timing.
- The structured error taxonomy and milestone handoff records match the
  reviewed design decisions.

## Reproduced findings

1. The documented `npm install` → `npm run build` →
   `npm exec -- homebrew-pipeline doctor` sequence fails on a fresh clone.
   The workspace bin points to ignored `dist/index.js`, which does not exist
   when npm decides whether to create the link. A second install happens to
   repair it, but is an unacceptable undocumented workaround.
2. README does not state the Node 26.4.0 floor before `npm install`, so an
   older runtime first encounters an unexplained `EBADENGINE` failure.
3. `doctor` reports any executable Node as healthy without comparing it to
   the declared engine range.
4. Missing Homebrewery and other missing-dependency messages do not
   consistently provide a concrete remediation.
5. `sourcesCheck()` labels every `PIPELINE_SOURCE_ROOT` fallback as
   `the-big-vault-of-dnd`, even for unrelated user vaults.
6. Compose requires undocumented `BREWVAULT_SOURCE` configuration and uses
   a vault-specific container target.
7. README still describes M0–M2 and does not expose the completed job or
   batch/cache commands.

The overview table also listed M3 and M4 as `NOT STARTED` although their
sections and handoff entries correctly said `DONE`.

## Recommendation

Complete a narrowly scoped M4.5 before M6: fix the seven findings, verify a
literal clean-clone README workflow natively and in Docker, then return to
feature development. CI is a useful follow-up but is not a blocker for this
remediation milestone.

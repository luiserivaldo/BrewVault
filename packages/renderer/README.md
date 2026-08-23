# Renderer integration

`@homebrew-pipeline/renderer` is the sole boundary around the pinned Homebrewery checkout.

The adapter imports Homebrewery's default `render` export from `vendor/homebrewery/shared/markdown.js`. This path is an undocumented upstream integration point and is intentionally isolated here. The package compiles Homebrewery's V3 Blank and `5ePHB` Less themes, wraps each rendered page using the same `page`/`columnWrapper` structure as Homebrewery's browser renderer, and exports through Playwright Chromium.

No other application or package may import or otherwise address `vendor/homebrewery`; ESLint and a boundary test enforce that rule.

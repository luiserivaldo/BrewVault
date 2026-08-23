# homebrew-pipeline

A deterministic, local-first pipeline for rendering Markdown through a pinned Homebrewery checkout and exporting verified Letter PDFs.

## Current milestone

M0–M2 provide the repository/toolchain, a single-file vertical slice, AST-based Obsidian compatibility, project configuration, and deterministic local-image handling. Jobs, batch processing, caching, ComfyUI, and the web UI belong to later milestones.

## Commands

```bash
npm install
npm run build
npm exec -- homebrew-pipeline doctor
npm exec -- homebrew-pipeline build tests/fixtures/basic/example.md
```

Generated PDFs are written beneath `output/` unless `--output` is supplied.

Directories with `.homebrew-pipeline/config.json` are treated as projects. The build command validates include/exclude rules, normalizes Obsidian wikilinks and embeds through the document IR, and installs local assets without modifying source notes.

## Practical source vault

The local source registry includes `TheBigVaultOfDnD` at `/home/luisepc-debian/Documents/TheBigVaultOfDnD` as a read-only source. Its machine-specific path lives in ignored `config/sources.local.json` and `.env` files; portable examples are checked in alongside them. Docker mounts the same vault read-only at `/projects/TheBigVaultOfDnD`.

The source vault is not modified by M0–M1. Full Obsidian hierarchy parsing begins in M2.

## Docker

```bash
docker compose build
docker compose run --rm app doctor
docker compose run --rm app build tests/fixtures/basic/example.md
```

The container includes Playwright Chromium and Poppler. ComfyUI is optional and external.

# homebrew-pipeline

A deterministic, local-first pipeline for rendering Markdown through a pinned Homebrewery checkout and exporting verified Letter PDFs.

## Current milestone

M0–M1 provide the repository/toolchain and a single-file vertical slice. Obsidian syntax, directory scanning, images, jobs, batch processing, caching, ComfyUI, and the web UI belong to later milestones.

## Commands

```bash
npm install
npm run build
npm exec -- homebrew-pipeline doctor
npm exec -- homebrew-pipeline build tests/fixtures/basic/example.md
```

Generated PDFs are written beneath `output/` unless `--output` is supplied.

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

# homebrew-pipeline

A deterministic, local-first pipeline for rendering Markdown through a
pinned Homebrewery checkout and exporting verified Letter PDFs.

## Requirements

Use **Node >=26.4.0** and **npm >=10.8 <12**. The repository pins Node
26.7.0 in `.node-version`. Git is required for the Homebrewery submodule,
Poppler supplies `pdfinfo`/`pdftotext`, and Playwright Chromium performs PDF
export.

On Debian/Ubuntu, install Poppler with:

```bash
sudo apt-get install poppler-utils
```

## Clean-clone setup

Run these commands from the repository root, in order:

```bash
git submodule update --init --recursive
npm install
npx playwright install --with-deps chromium
npm run build
npm exec -- homebrew-pipeline doctor
npm exec -- homebrew-pipeline build tests/fixtures/basic/example.md
```

The first install links a committed CLI launcher; no second install is
needed after the build. Generated PDFs are written beneath `output/` unless
`--output` is supplied.

## Commands

```bash
# Check required and optional local dependencies
npm exec -- homebrew-pipeline doctor

# Build one Markdown file
npm exec -- homebrew-pipeline build path/to/note.md --output output/note.pdf

# Build with a project-configured ComfyUI provider and manual prompt
npm exec -- homebrew-pipeline build path/to/note.md \
  --image-prompt "A brass owl in an enchanted orchard" --image-seed 42

# Recursively build a configured project; unchanged files skip rendering
npm exec -- homebrew-pipeline build-dir path/to/project

# Inspect durable jobs (override state location when needed)
npm exec -- homebrew-pipeline jobs --state-root .homebrew-pipeline
npm exec -- homebrew-pipeline job <job-id> --state-root .homebrew-pipeline
```

A project is a directory containing `.homebrew-pipeline/config.json`.
Configuration controls source/output roots, include/exclude globs, local
asset roots, Obsidian parsing, and render settings. Builds never modify
source notes. Job manifests, locks, logs, artifacts, and cache entries live
under `.homebrew-pipeline` or `PIPELINE_STATE_ROOT` when set.

## Docker

Copy the example environment file and set `BREWVAULT_SOURCE` to an absolute
host path for the vault that should be mounted read-only:

```bash
cp .env.example .env
# Edit .env and set BREWVAULT_SOURCE=/absolute/path/to/your/vault
mkdir -p output
docker compose build app
docker compose run --rm app doctor
docker compose run --rm app build tests/fixtures/basic/example.md --output output/example.pdf
```

The vault is mounted at the neutral container path `/projects/vault`.
Mutable job/cache state and generated PDFs stay in the writable `output/`
volume. The image includes Node, Playwright Chromium, and Poppler; ComfyUI is
optional and remains external.

## Practical development vault

This checkout can register a local practical vault through ignored
`config/sources.local.json` and `.env` files. Those machine-specific values
are development conveniences, not part of the shared application contract.
Any compatible external vault can be used.

## Optional ComfyUI images

Set `images.provider` to `comfyui` in project configuration, point it to an
API-format workflow below the project root, and identify the prompt, seed,
and filename-prefix node IDs. The CLI requires a manual `--image-prompt`;
no LLM is involved. Submission state is durable, so restarting a build that
was interrupted during polling resumes its existing ComfyUI prompt. See
`workflows/comfyui/README.md` for the configuration contract. M6 supports one
generated Obsidian image embed per build, matching its one-manual-prompt CLI
contract.

## Project status

Milestones M0–M4.5 and M6 are complete: repository/toolchain, deterministic
single-file rendering, AST-based Obsidian compatibility, manual/local
images, durable recoverable jobs, cached batch builds, and independently
reproduced clean-clone onboarding, plus optional durable ComfyUI image
generation. M7's local web control panel is next. See `MILESTONES.md` for the
authoritative tracker.

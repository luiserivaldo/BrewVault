# homebrew-pipeline

A deterministic, local-first pipeline for rendering Markdown through a
pinned Homebrewery checkout and exporting verified Letter PDFs.

## End-user installation

The release target is a normal desktop install: download a Windows `.exe`, a
Debian/Ubuntu `.deb`, or a general Linux `.AppImage`, then install or launch it
without opening a terminal. Node, npm, Rust, Playwright, Poppler, Git, Docker,
and this source repository are developer dependencies only and are bundled or
otherwise absent from the end-user experience.

That distribution and first-run experience is the next milestone (M10). The
repository currently contains verified Linux packaging foundations and native
build definitions, but it does not yet publish release-grade installers for
general users. Do not direct nontechnical users to the development commands
below as an installation method.

## Developer requirements

Use **Node >=26.4.0** and **npm >=10.8 <12**. The repository pins Node
26.7.0 in `.node-version`. Git is required for the Homebrewery submodule,
Poppler supplies `pdfinfo`/`pdftotext`, and Playwright Chromium performs PDF
export.

On Debian/Ubuntu, install Poppler with:

```bash
sudo apt-get install poppler-utils
```

## Developer clean-clone setup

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

# Explicitly enable bounded optional transforms for this job
npm exec -- homebrew-pipeline build path/to/note.md \
  --ai-rewrite "Make concise without changing rules" --ai-image-prompt

# Recursively build a configured project; unchanged files skip rendering
npm exec -- homebrew-pipeline build-dir path/to/project

# Inspect durable jobs (override state location when needed)
npm exec -- homebrew-pipeline jobs --state-root .homebrew-pipeline
npm exec -- homebrew-pipeline job <job-id> --state-root .homebrew-pipeline

# Build and start the local web control panel
npm run web
```

A project is a directory containing `.homebrew-pipeline/config.json`.
Configuration controls source/output roots, include/exclude globs, local
asset roots, Obsidian parsing, and render settings. Builds never modify
source notes. Job manifests, locks, logs, artifacts, and cache entries live
under `.homebrew-pipeline` or `PIPELINE_STATE_ROOT` when set.

## Local web control panel

Run `npm run web`, then open `http://127.0.0.1:4173`. The Fastify server is
loopback-only by default and serves the production React bundle plus the local
API. Its Projects, Source browser, Build, Batch build, Folder watch, Jobs,
Settings, and Diagnostics pages are control surfaces over the same core project
registry, build service, batch service, manifests, and logs used by the CLI.

Projects are read from ignored `config/sources.local.json`. You can also
register a mounted absolute project path from the Projects page; it must
already contain `.homebrew-pipeline/config.json`. Set
`PIPELINE_SOURCES_CONFIG` to keep the registry elsewhere, and set `PORT` to
change the local port. Browser requests cannot escape a project's configured
source root.

## Automatic pagination

Set `render.autoPaginate` to `true` in a project's
`.homebrew-pipeline/config.json` to enable deterministic Letter-page layout.
The pipeline renders and measures top-level document blocks in isolated
Chromium, inserts a break at the previous safe boundary, and repeats up to its
fixed retry ceiling. Explicit `\page` markers are preserved. Source Markdown is
never rewritten; the paginated IR, final candidate Markdown, per-pass geometry,
HTML, and PNG page previews are retained inside the durable job directory.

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

For web-driven Docker use, every selectable host project must be mounted into
the container first. A browser folder picker cannot grant the container new
filesystem access. Give each project a stable container path and register that
path—not its host path—in the web project registry:

```yaml
volumes:
  - type: bind
    source: /home/user/Documents/MyVault
    target: /projects/MyVault
    read_only: true
  - type: bind
    source: ./output/MyVault-PDF
    target: /projects/MyVault/PDF
  - type: bind
    source: ./output/state
    target: /app/output
```

The nested writable `PDF` mount must match that project's configured
`outputRoot`; this preserves a read-only source mount while allowing web and
batch builds to install PDFs. Keep `PIPELINE_STATE_ROOT` and, when the web
server itself runs in the container, `PIPELINE_SOURCES_CONFIG`, on the writable
`/app/output` mount. Additional project roots follow the same
`/projects/<name>` convention.

## Practical development vault

This checkout can register a local practical vault through ignored
`config/sources.local.json` and `.env` files. Those machine-specific values
are development conveniences, not part of the shared application contract.
Any compatible external vault can be used.

Registration does not invent project configuration. A practical vault still
needs its own `.homebrew-pipeline/config.json` before BrewVault marks it ready;
the UI reports the missing contract without modifying that external repository.

## Optional ComfyUI images

Set `images.provider` to `comfyui` in project configuration, point it to an
API-format workflow below the project root, and identify the prompt, seed,
and filename-prefix node IDs. The CLI requires a manual `--image-prompt`;
no LLM is involved. Submission state is durable, so restarting a build that
was interrupted during polling resumes its existing ComfyUI prompt. See
`workflows/comfyui/README.md` for the configuration contract. M6 supports one
generated Obsidian image embed per build, matching its one-manual-prompt CLI
contract.

## Optional AI transforms

Project configuration may select the provider-neutral `json-http` transform
adapter, but AI remains off until each job explicitly sets `--ai-rewrite` or
`--ai-image-prompt` (or the corresponding web controls). Only paragraph rewrite
and ComfyUI image-prompt generation are supported. Every call contains one
strict bounded request; there is no chat history, tools, filesystem context,
workflow orchestration, or web-image search. Provider output is schema-checked
before the resolved IR or transform artifact is written. See
`packages/ai/README.md` for configuration, environment-only credentials, hard
limits, and the JSON endpoint contract.

## Desktop application

M9 adds a Tauri 2 shell around the same local web/core runtime. It provides a
native project-folder picker, drag and drop, build notifications, application
menus, debounced folder watching, and optional close-to-tray behavior. The
packaged Node 26 runtime, production dependencies, pinned Homebrewery resources,
PDF.js verifier, and Playwright Chromium are installer resources; users do not
need a separate Node or Poppler installation for desktop builds.

Desktop development requires Rust 1.98 and Tauri's platform libraries. On
Debian/Ubuntu:

```bash
sudo apt-get install libwebkit2gtk-4.1-dev build-essential curl wget file \
  libxdo-dev libssl-dev libayatana-appindicator3-dev librsvg2-dev patchelf
rustup toolchain install 1.98.0 --profile minimal
npm run desktop:dev
```

Run `npm run desktop:build` for native installers. Linux produces deb and
AppImage, Windows produces NSIS, and macOS produces app/dmg. The native GitHub
Actions matrix builds each format on its own operating system; no cross-OS
installer is claimed from a Linux host. Installer staging and Rust build output
are ignored under `apps/desktop/src-tauri`. These npm commands are for
developers building releases; end users must receive the already-packaged
artifact.

M10 will add the release-grade installation and first-run journey: versioned
published artifacts with checksums, cold-machine verification, and an in-app
wizard for choosing or safely configuring a vault. See
`DEVELOPMENT_HANDOFF.md` for the exact pickup state.

## Project status

Milestones M0–M9 are complete: repository/toolchain, deterministic
single-file rendering, AST-based Obsidian compatibility, manual/local
images, durable recoverable jobs, cached batch builds, and independently
reproduced clean-clone onboarding, optional durable ComfyUI image generation,
the local web control panel, automatic DOM-measured pagination, and explicitly
enabled bounded text transforms, and native Tauri packaging around the unchanged
core. M10 (release installers and guided first run) is `NOT STARTED`. See
`MILESTONES.md` for the authoritative tracker and `DEVELOPMENT_HANDOFF.md` for
developer/agent pickup instructions.

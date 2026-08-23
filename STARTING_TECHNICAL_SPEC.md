# Local Homebrew Document Pipeline — Starting Technical Specification

**Status:** Pre-development baseline
**Date:** 2026-08-21
**Working repository name:** `homebrew-pipeline`
**Target:** Docker-first V1; CLI + local-only web UI; Tauri desktop packaging later
**Primary development OS:** Debian 13 / Linux
**Future targets:** Windows and macOS

---

## 1. Purpose

This document defines the starting architecture, development environment, dependencies, repository structure, framework choices, and first implementation milestones for a local application that converts Markdown/text files from an existing directory—especially an Obsidian vault—into Homebrewery-compatible documents and exported PDFs.

The application must:

1. Accept an existing directory rather than importing documents into a proprietary database.
2. Discover `.md` and, later, other supported text files.
3. Parse Obsidian-compatible Markdown and local image embeds.
4. Convert the source into a normalized internal document representation.
5. Serialize that representation into Homebrewery-compatible Markdown/HTML.
6. Optionally use:
   - user-supplied local images; or
   - a separately running ComfyUI instance.
7. Render using a pinned local Homebrewery checkout.
8. Export deterministic PDFs through Chromium.
9. Support single-file and recursive directory/batch processing.
10. Cache unchanged builds.
11. Keep AI entirely optional.
12. Use deterministic code for orchestration, filesystem work, state management, rendering, verification, and ComfyUI API calls.
13. Later run behind a native Tauri desktop application without rewriting the processing core.

The current OpenClaw-based workflow is a migration source, not the new runtime architecture. Its useful deterministic behavior should be preserved, while its LLM-driven orchestration should be removed.

---

## 2. Architectural Decisions Locked for V1

### 2.1 Application control model

The canonical application interface is the **CLI**.

The local web UI calls the same application services as the CLI. It must not contain a second implementation of the workflow.

Future Tauri builds will also call the same core.

```text
                    ┌──────────────────────┐
                    │ Tauri desktop shell  │   Later
                    └──────────┬───────────┘
                               │
┌─────────────┐       ┌────────▼─────────┐       ┌───────────────┐
│     CLI     │──────►│   Core Engine    │◄──────│ Local Web UI  │
└─────────────┘       └────────┬─────────┘       └───────────────┘
                               │
          ┌────────────────────┼────────────────────┐
          │                    │                    │
     Filesystem           Homebrewery          Image Provider
     / Obsidian            Renderer              Interface
          │                    │                    │
          │                 Chromium          ┌─────┴─────┐
          │                    │              │           │
       Markdown               PDF         Local image   ComfyUI
```

### 2.2 Docker first

V1 development and deployment are Docker-first.

Docker is responsible for supplying a reproducible:

- Node runtime;
- Homebrewery dependency tree;
- Chromium/Playwright runtime;
- PDF verification dependencies;
- application web server;
- CLI environment.

The host should only need:

- Git;
- Docker Engine or Docker Desktop;
- Docker Compose;
- an IDE/editor.

Native Node development is supported but is not required just to run the application.

### 2.3 Tauri later

Tauri is the intended long-term desktop shell, but it is **not a V1 dependency**.

Do not install or introduce Rust/Tauri until the core pipeline, CLI, local web UI, batch processing, and ComfyUI adapter work independently.

The eventual desktop application should add:

- native folder selection;
- filesystem permissions;
- desktop notifications;
- native application menus;
- drag and drop;
- folder watching controls;
- native installers;
- optional tray behavior.

It should not implement document conversion logic.

### 2.4 Homebrewery is a renderer dependency, not the workflow engine

Use a pinned checkout of `naturalcrit/homebrewery`.

Do not depend on the public Homebrewery website.

The application should import/use the local Homebrewery rendering implementation and CSS, then print the result through Chromium.

Homebrewery may optionally be exposed later as an interactive local editor, but batch PDF generation must not require its full web server to be running.

### 2.5 ComfyUI is external

ComfyUI is an external image-generation service.

The document application communicates with it through HTTP.

Do not bundle:

- PyTorch;
- CUDA;
- ComfyUI;
- diffusion models;
- Python environments

inside the main application image or future Tauri binary.

A local example endpoint is:

```text
http://127.0.0.1:8188
```

A remote LAN/Tailscale endpoint may be supported later.

### 2.6 No agentic LLM workflow

An LLM must never:

- discover directories;
- select workflow stages;
- call filesystem tools;
- call ComfyUI;
- poll ComfyUI;
- manage job state;
- choose completed stages to replay;
- export PDFs;
- verify PDFs;
- run Git commands;
- recover failed jobs.

AI is an optional transform provider only.

Initially supported AI tasks, when implemented:

1. rewrite/reformat selected prose;
2. generate an image prompt from bounded document context.

V1 can be fully useful without either.

---

## 3. Required Software for Development

## 3.1 Required now

### Git

Purpose:

- source control;
- pinning Homebrewery;
- project history;
- future CI/CD.

Verify:

```bash
git --version
```

### Docker Engine + Docker Compose

On Linux, use Docker Engine with the Compose plugin.

On Windows/macOS, Docker Desktop is the simplest supported development environment.

Verify:

```bash
docker --version
docker compose version
docker run --rm hello-world
```

### IDE

Recommended:

**Visual Studio Code** or **VSCodium**

Recommended extensions:

- ESLint
- Prettier
- Docker
- EditorConfig
- GitLens — optional
- Markdown All in One — optional

Later, when Tauri development begins:

- rust-analyzer
- Tauri extension

No JetBrains IDE is required, although WebStorm/IntelliJ can be used if preferred.

---

## 3.2 Required for native development, but not required when only using Docker

### Node.js

Pin development to:

```text
Node >= 26.4
npm >= 10.8 and < 12
```

Reason: the current upstream Homebrewery package declares these engine requirements.

Use an exact version in CI/Docker rather than relying on whatever Node version is installed on the host.

Recommended repository files:

```text
.node-version
.npmrc
```

Example `.node-version`:

```text
26
```

Use npm workspaces for V1 to avoid introducing another package manager without need.

Verify:

```bash
node --version
npm --version
```

### Chromium through Playwright

Do not depend on a manually installed system Chrome version for rendering.

Install Playwright and its Chromium build as project dependencies.

Native development setup:

```bash
npx playwright install --with-deps chromium
```

The Docker image should install Chromium during image build.

---

## 3.3 Linux/Debian development utilities

Recommended host utilities:

```bash
sudo apt update
sudo apt install -y \
  git \
  curl \
  ca-certificates \
  build-essential
```

`build-essential` is useful for native Node modules and future development even though the Docker build should own most compilation.

### Poppler

The existing workflow uses:

- `pdfinfo`;
- `pdftotext`;
- `pdftoppm`.

For the first Docker build, Poppler is acceptable and gives a proven PDF verification path:

```bash
sudo apt install -y poppler-utils
```

However, Poppler must remain behind a verifier interface. Long-term desktop portability should not require users to manually install Poppler on Windows or macOS.

---

## 4. Software Explicitly Not Required for V1

Do **not** make these installation prerequisites for the first build:

- Rust
- Cargo
- Tauri CLI
- Python
- Ollama
- OpenClaw
- MCP servers
- Redis
- PostgreSQL
- MongoDB
- Electron
- AppImage tooling
- locally bundled ComfyUI
- CUDA toolkit
- PyTorch

A developer who wants to test image generation may separately run ComfyUI, but the document application itself should still start and operate if ComfyUI is absent.

---

## 5. Framework and Library Choices

The initial application should be predominantly TypeScript.

## 5.1 Runtime

**Node.js + TypeScript**

Why:

- Homebrewery is already JavaScript/Node;
- Chromium automation is mature in Node;
- Markdown tooling is mature;
- filesystem APIs are sufficient;
- avoids a premature Rust rewrite;
- same core can later run as a Tauri sidecar.

Compiler/type tooling:

- `typescript`
- `tsx` for development execution
- Node ESM modules

---

## 5.2 Monorepo/package management

Use:

**npm workspaces**

Initial root package layout:

```text
homebrew-pipeline/
├── apps/
│   ├── cli/
│   └── web/
├── packages/
│   ├── core/
│   ├── markdown/
│   ├── renderer/
│   ├── images/
│   └── ai/
├── vendor/
│   └── homebrewery/
├── workflows/
│   └── comfyui/
├── docker/
├── tests/
└── examples/
```

Later:

```text
apps/desktop/
```

for Tauri.

---

## 5.3 CLI

Use:

**Commander**

Responsibilities:

- argument parsing;
- commands/subcommands;
- stdout/stderr formatting;
- process exit codes.

Proposed initial commands:

```bash
homebrew-pipeline doctor
homebrew-pipeline init <directory>
homebrew-pipeline build <file>
homebrew-pipeline build-dir <directory>
homebrew-pipeline serve
homebrew-pipeline jobs
homebrew-pipeline job <id>
```

Later:

```bash
homebrew-pipeline watch <directory>
```

---

## 5.4 Local web API

Use:

**Fastify**

Why:

- lightweight;
- fast startup;
- straightforward local HTTP API;
- good TypeScript support;
- schema-based validation;
- appropriate for an embedded/local service.

Bind by default only to:

```text
127.0.0.1
```

Do not listen on `0.0.0.0` by default.

Initial endpoints:

```text
GET  /api/health
GET  /api/projects
POST /api/projects
GET  /api/files
POST /api/build
POST /api/build-directory
GET  /api/jobs
GET  /api/jobs/:id
GET  /api/jobs/:id/log
```

ComfyUI-specific endpoints may be introduced once the provider exists.

---

## 5.5 Web UI

Use:

**React + Vite + TypeScript**

The UI should be a control panel, not the source of truth.

Initial pages:

1. Projects
2. Source browser
3. Build
4. Batch build
5. Jobs
6. Settings
7. Diagnostics

Do not introduce a large UI framework until needed.

Start with:

- React;
- plain CSS/CSS modules;
- accessible native controls.

A component library can be selected later if the UI becomes complex.

---

## 5.6 Configuration and runtime schemas

Use:

**Zod**

All external data should be validated:

- project config;
- job manifests;
- ComfyUI request/response configuration;
- optional AI provider configuration;
- HTTP API request bodies.

Do not use unchecked `JSON.parse()` results as trusted application state.

---

## 5.7 Markdown parsing

Use a real syntax tree, not regex as the main conversion mechanism.

Recommended ecosystem:

- `unified`
- `remark-parse`
- `remark-gfm`
- `unist-util-visit`

Implement Obsidian-specific syntax through explicit parser extensions/adapters.

Required V1 constructs:

- headings;
- paragraphs;
- emphasis;
- lists;
- tables;
- fenced code;
- raw HTML where Homebrewery requires it;
- Obsidian wikilinks;
- aliased wikilinks;
- Obsidian image embeds;
- explicit `\page`;
- Homebrewery-specific constructs that must be passed through.

Target flow:

```text
Source Markdown
      │
      ▼
 Parser / Obsidian adapter
      │
      ▼
 Normalized Document IR
      │
      ▼
 Layout transforms
      │
      ▼
 Homebrewery serializer
      │
      ▼
 Homebrewery renderer
```

Do not make this the core architecture:

```text
Markdown -> regex replacement -> Homebrewery Markdown
```

Regex is acceptable only for small, well-bounded tokens.

---

## 6. Internal Document Representation

The first IR does not need to be sophisticated.

Example:

```ts
type DocumentNode =
  | HeadingNode
  | ParagraphNode
  | ListNode
  | TableNode
  | ImageNode
  | CodeBlockNode
  | RawHtmlNode
  | PageBreakNode
  | HomebreweryBlockNode;
```

Each node should preserve source-location information where practical.

Example image representation:

```ts
interface ImageNode {
  type: "image";
  sourceText: string;
  resolvedPath?: string;
  alt?: string;
  displayOptions?: string[];
  role?: "cover" | "inline";
}
```

The IR should be independent of Obsidian and Homebrewery. Both are adapters around it.

This is what later permits:

- other Markdown editors;
- plain directories;
- different output renderers;
- linting;
- deterministic layout changes.

---

## 7. Project Configuration

A directory becomes a project when it contains:

```text
.homebrew-pipeline/config.json
```

Do not require an Obsidian vault.

Example:

```json
{
  "version": 1,
  "sourceRoot": ".",
  "outputRoot": "./PDF",
  "assetRoots": [
    "./Images"
  ],
  "include": [
    "**/*.md"
  ],
  "exclude": [
    ".git/**",
    ".obsidian/**",
    ".trash/**",
    ".homebrew-pipeline/**",
    "PDF/**"
  ],
  "markdown": {
    "obsidian": true
  },
  "render": {
    "paper": "letter",
    "autoPaginate": true
  },
  "images": {
    "provider": "manual"
  }
}
```

Paths are relative to the project root unless explicitly documented otherwise.

No username, home directory, disk UUID, or machine-specific path may be hard-coded in source code.

---

## 8. Job Model

Jobs replace conversational workflow state.

Default project state directory:

```text
.homebrew-pipeline/
├── config.json
├── cache/
├── jobs/
└── logs/
```

Example job:

```text
jobs/<job-id>/
├── manifest.json
├── input/
│   └── source.md
├── document/
│   ├── normalized.json
│   └── candidate.md
├── art/
├── render/
│   ├── candidate.html
│   └── candidate.pdf
├── verification/
└── logs/
```

Example manifest concept:

```json
{
  "schema": 1,
  "id": "job-id",
  "source": "Classes/Alchemist.md",
  "sourceSha256": "...",
  "state": "rendering",
  "createdAt": "...",
  "updatedAt": "...",
  "options": {
    "imageProvider": "manual",
    "rewriteProvider": "none"
  },
  "artifacts": {}
}
```

### Rules

1. Every stage writes its output before marking itself complete.
2. Artifact generation and manifest update belong to the same application operation.
3. Completed artifact hashes are stored.
4. Source drift must prevent destructive replacement.
5. Each job has an exclusive lock while mutating.
6. A process restart must not require old chat/session data.
7. The manifest is authoritative; directory contents alone are not workflow state.

---

## 9. Proposed Deterministic Pipeline

V1:

```text
DISCOVER
   ↓
SNAPSHOT SOURCE + HASH
   ↓
PARSE
   ↓
RESOLVE LOCAL ASSETS
   ↓
NORMALIZE TO IR
   ↓
SERIALIZE HOMEBREWERY MARKDOWN
   ↓
RENDER HTML
   ↓
PAGINATE / MEASURE
   ↓
PRINT PDF
   ↓
VERIFY
   ↓
INSTALL OUTPUT
   ↓
COMPLETE
```

With ComfyUI:

```text
...
NORMALIZE TO IR
   ↓
IMAGE REQUEST
   ↓
COMFYUI SUBMIT
   ↓
POLL
   ↓
DOWNLOAD + VERIFY + INSTALL ASSET
   ↓
SERIALIZE
...
```

An LLM is not a pipeline stage unless the user explicitly selects an AI transform.

---

## 10. Filesystem Discovery

Use:

- Node `fs/promises`;
- `path`;
- `fast-glob`;
- later `chokidar` for watch mode.

Rules:

- project roots are explicit;
- symlink behavior must be configurable and safe;
- never traverse `.git`;
- never traverse the pipeline's own state/output directory;
- do not modify source files by default;
- PDF output should be separate from source until an explicit write-back feature exists.

The first build should operate read-only on the source Markdown.

This is safer than immediately reproducing the old workflow's canonical-file replacement behavior.

---

## 11. Homebrewery Integration

Keep Homebrewery in:

```text
vendor/homebrewery/
```

Recommended initial approach:

```bash
git submodule add https://github.com/naturalcrit/homebrewery.git vendor/homebrewery
```

Then pin a known tested commit.

Record the tested Homebrewery commit in:

```text
DEPENDENCIES.md
```

or programmatically in the build metadata.

Do not automatically follow Homebrewery `master` in production builds.

The renderer adapter must expose something conceptually equivalent to:

```ts
interface DocumentRenderer {
  render(markdown: string, options: RenderOptions): Promise<string>;
}
```

The adapter owns Homebrewery-specific imports and CSS.

The rest of the application must not directly import files from `vendor/homebrewery`.

---

## 12. Chromium and PDF Export

Use Playwright's Chromium.

The application should:

1. create final HTML;
2. open it in an isolated browser context;
3. disable unnecessary network access;
4. wait for fonts/assets;
5. measure layout;
6. paginate if enabled;
7. render again;
8. print to PDF;
9. verify output.

Use an explicit paper size:

```text
Letter: 8.5 × 11 inches
```

Support A4 later through configuration.

---

## 13. Automatic Pagination

Pagination must become deterministic rather than relying on an LLM to add `\page`.

Use DOM geometry after render.

Concept:

```text
render
  ↓
measure block rectangles
  ↓
overflow?
  ├─ no -> export
  └─ yes
       ↓
find safe previous block boundary
       ↓
insert page break
       ↓
render again
```

Rules needed later:

- headings should not be orphaned at the bottom of a page;
- tables may be splittable or `keepTogether`;
- statblocks should normally prefer `keepTogether`;
- explicit user `\page` must be preserved;
- a maximum pagination pass count must prevent infinite loops.

V1 may initially support manual `\page` only if necessary to reach the first end-to-end build, but automatic pagination should be the next renderer milestone rather than an AI feature.

---

## 14. PDF Verification

Create a verifier interface:

```ts
interface PdfVerifier {
  verify(input: VerifyPdfInput): Promise<VerificationResult>;
}
```

V1 Docker implementation may wrap Poppler because the current workflow already proves it works.

Check at minimum:

- PDF exists;
- file is non-zero;
- expected paper size;
- expected page count > 0;
- extractable text exists;
- expected headings are present;
- page rasterization succeeds.

Later replace or supplement Poppler with cross-platform JS libraries to reduce desktop-system dependencies.

Visual QA should eventually be exposed to the user as rendered page previews.

A vision LLM must not be required for successful export.

---

## 15. Image Provider Interface

Define one provider interface:

```ts
interface ImageProvider {
  generate(request: ImageRequest): Promise<ImageResult>;
}
```

Initial providers:

### Manual/local

User selects an existing local image.

Responsibilities:

- validate supported format;
- copy/install predictably;
- calculate checksum;
- record source;
- return canonical asset reference.

### ComfyUI

Configuration example:

```json
{
  "provider": "comfyui",
  "url": "http://127.0.0.1:8188",
  "workflow": "./workflows/comfyui/dnd-cover.json",
  "timeoutSeconds": 300
}
```

The adapter owns:

- health check;
- workflow loading;
- workflow schema validation;
- node mutation;
- prompt insertion;
- seed;
- output filename;
- submission;
- prompt ID;
- polling;
- timeout/resume state;
- image download;
- checksum;
- output verification;
- asset installation.

The model, if one is used to write the image prompt, only supplies prompt data.

---

## 16. AI Provider Boundary

AI implementation is deferred until the deterministic build path works.

When added, use a provider-neutral interface such as:

```ts
interface TextTransformProvider {
  transform(request: TextTransformRequest): Promise<TextTransformResult>;
}
```

Possible adapters later:

- Ollama;
- OpenAI-compatible HTTP APIs;
- hosted provider-specific APIs.

The request must contain bounded data.

Example art-prompt request:

```json
{
  "task": "image_prompt",
  "title": "Weapon Master",
  "summary": "...",
  "requirements": {
    "orientation": "portrait",
    "noText": true
  }
}
```

Expected structured response:

```json
{
  "prompt": "...",
  "negativePrompt": "...",
  "notes": []
}
```

Validate response schema before use.

No tool calling.

---

## 17. Cache Design

Build cache key should eventually incorporate:

```text
source contents
+ referenced asset hashes
+ project config
+ template/layout config
+ Homebrewery revision
+ renderer version
```

If the build key matches the prior successful build, skip rendering.

Example batch result:

```text
Classes/Alchemist.md        unchanged
Classes/Fighter.md          rebuilt
Items/Void Blade.md         rebuilt
Creatures/Fox Spirit.md     unchanged
```

This is required before large-directory export is considered complete.

---

## 18. Local Web UI and Docker Filesystem Rules

A browser cannot independently grant a Docker container access to arbitrary host directories.

For Docker V1, project directories must be mounted into the container.

Example concept:

```yaml
services:
  app:
    volumes:
      - /home/user/Documents/MyVault:/projects/MyVault
      - ./app-data:/data
```

The web UI may then select from configured/mounted project roots.

Do not pretend a browser folder picker has granted the container arbitrary host filesystem access.

Tauri later solves this UX issue using native folder selection and filesystem permissions.

---

## 19. Docker Layout

Initial files:

```text
docker/
├── Dockerfile
└── entrypoint.sh

compose.yaml
```

Single primary application container for V1:

```text
app
├── Fastify API
├── React static UI
├── CLI
├── Homebrewery
├── Playwright Chromium
└── Poppler verifier
```

ComfyUI is not part of this Compose project by default.

The application may connect to:

- a host ComfyUI instance;
- another container;
- another machine.

---

## 20. Development Quality Tooling

Install as development dependencies:

- TypeScript
- ESLint
- Prettier
- Vitest
- Playwright
- Zod

Recommended scripts:

```json
{
  "scripts": {
    "dev": "...",
    "build": "...",
    "test": "...",
    "test:unit": "...",
    "test:integration": "...",
    "lint": "...",
    "format": "...",
    "typecheck": "..."
  }
}
```

CI should fail on:

- type errors;
- lint errors;
- unit test failures;
- integration fixture differences;
- failed PDF smoke test.

---

## 21. Test Fixtures

Create deterministic test projects immediately.

Example:

```text
tests/fixtures/
├── basic/
├── obsidian-links/
├── images/
├── tables/
├── statblocks/
├── explicit-pages/
├── overflow/
└── broken-assets/
```

Each fixture should contain:

- source Markdown;
- assets if required;
- expected normalized representation;
- expected structural result.

Avoid relying exclusively on screenshots/golden PDFs because small Chromium changes can alter binary/render details.

Test semantic/structural properties where possible.

---

## 22. Logging and Error Model

Every failed operation must produce:

- machine-readable error code;
- human-readable message;
- job ID where relevant;
- component/stage;
- log path;
- underlying exception details in logs.

Example error codes:

```text
SOURCE_NOT_FOUND
SOURCE_OUTSIDE_PROJECT
ASSET_NOT_FOUND
MARKDOWN_PARSE_FAILED
HOMEBREWERY_RENDER_FAILED
PAGINATION_FAILED
PDF_EXPORT_FAILED
PDF_VERIFY_FAILED
COMFYUI_UNAVAILABLE
COMFYUI_TIMEOUT
COMFYUI_INVALID_WORKFLOW
SOURCE_CHANGED
JOB_LOCKED
```

Do not make an LLM interpret raw stack traces in order to decide recovery.

---

## 23. Security Baseline

Default networking:

```text
Web UI/API: 127.0.0.1 only
ComfyUI: explicitly configured endpoint
```

Rules:

- do not expose the application publicly by default;
- never copy credentials into jobs;
- never scan outside configured roots;
- normalize and validate paths before file operations;
- avoid arbitrary shell execution from Markdown;
- restrict Chromium network access during deterministic rendering;
- keep generated state outside source files unless explicitly requested;
- validate uploaded/selected image types;
- use exact file allowlists for destructive operations.

---

## 24. Initial Repository Bootstrap

Target repository:

```text
homebrew-pipeline/
```

Initial structure:

```text
homebrew-pipeline/
├── apps/
│   ├── cli/
│   └── web/
├── packages/
│   ├── core/
│   ├── markdown/
│   ├── renderer/
│   ├── images/
│   └── ai/
├── vendor/
│   └── homebrewery/
├── workflows/
│   └── comfyui/
├── docker/
├── tests/
│   └── fixtures/
├── examples/
├── .editorconfig
├── .gitignore
├── .node-version
├── compose.yaml
├── package.json
├── package-lock.json
├── tsconfig.json
└── README.md
```

Do not create `apps/desktop` yet.

---

## 25. Development Milestones

### Milestone 0 — Environment and repository

Deliverables:

- Git repository;
- npm workspace;
- TypeScript configuration;
- lint/format/test configuration;
- Dockerfile;
- Compose file;
- basic CLI;
- Fastify health endpoint;
- blank React control panel;
- pinned Homebrewery checkout.

Acceptance:

```bash
docker compose build
docker compose up
```

starts successfully and:

```bash
homebrew-pipeline doctor
```

reports core dependencies.

---

### Milestone 1 — Single-file Homebrewery render

Input:

```text
example.md
```

Output:

```text
example.pdf
```

No Obsidian-specific features.
No ComfyUI.
No AI.
No batch mode.

Acceptance:

- Markdown renders through the actual pinned Homebrewery implementation;
- Chromium creates a Letter PDF;
- verifier passes;
- same input/config produces equivalent structural output on repeated runs.

This is the first important vertical slice.

---

### Milestone 2 — Obsidian compatibility

Implement:

- project root;
- `[[wikilinks]]`;
- `[[link|alias]]`;
- `![[image.png]]`;
- asset search/resolution;
- configured exclusions.

Acceptance:

An existing Obsidian-style Markdown file can be rendered without modifying the source.

---

### Milestone 3 — Job engine and recovery

Implement:

- job directory;
- manifests;
- hashes;
- locks;
- logs;
- restart/resume;
- source drift detection.

Acceptance:

Terminate a build mid-process and restart it without using previous conversational context.

---

### Milestone 4 — Batch build and cache

Implement:

```bash
homebrew-pipeline build-dir <directory>
```

Add:

- recursive discovery;
- include/exclude globs;
- build hashes;
- unchanged-file skipping;
- summary reporting.

---

### Milestone 5 — Layout measurement and pagination

Implement:

- DOM measurement;
- overflow detection;
- deterministic page-break insertion;
- maximum retry count;
- page preview artifacts.

Start with conservative block-boundary pagination.

---

### Milestone 6 — ComfyUI integration

Implement:

- provider configuration;
- health checks;
- API workflow validation;
- submit;
- poll;
- bounded timeout;
- resume;
- download;
- verification;
- asset installation.

Prompt is manually entered by the user at this milestone.

No LLM yet.

---

### Milestone 7 — Functional local web UI

Implement control panels for:

- project selection;
- source selection;
- build options;
- batch processing;
- ComfyUI prompt;
- job status;
- rendered preview;
- logs/settings.

The web UI must use the same core APIs as the CLI.

---

### Milestone 8 — Optional AI transforms

Only after the deterministic pipeline is stable.

Implement:

- provider-neutral AI configuration;
- art-prompt generation;
- optional prose rewrite;
- strict schemas;
- token/input bounds;
- explicit user enablement.

No AI web-image-search in this milestone.

---

### Milestone 9 — Tauri desktop packaging

Only now install:

- Rust;
- Cargo;
- Tauri prerequisites;
- Tauri CLI.

Tauri wraps the existing application/core.

Targets:

- Linux AppImage/deb;
- Windows installer;
- macOS app/dmg.

Build each OS artifact on the corresponding CI runner where practical.

---

## 26. First Development Session

The first development session should **not** attempt the entire converter.

Do only this:

1. Create the repository.
2. Configure npm workspaces and TypeScript.
3. Add Docker.
4. Add `apps/cli`.
5. Add `packages/core`.
6. Add `packages/renderer`.
7. Pin Homebrewery.
8. Write one static `tests/fixtures/basic/example.md`.
9. Render it through Homebrewery.
10. Open generated HTML in Playwright Chromium.
11. Export `example.pdf`.
12. Verify that the PDF exists and has the correct page size.

If this vertical slice works, the most important technical uncertainty—using Homebrewery as a deterministic local rendering dependency—is resolved before building the UI, state machine, Obsidian parser, or AI integrations.

---

## 27. Definition of V1

V1 is complete when a user can:

```bash
homebrew-pipeline init /path/to/existing/directory
homebrew-pipeline build SomeDocument.md
homebrew-pipeline build-dir .
```

and/or perform the same actions from a local browser UI.

V1 must support:

- arbitrary configured source directory;
- Markdown;
- common Obsidian syntax;
- local images;
- Homebrewery rendering;
- Letter PDF;
- deterministic jobs;
- batch processing;
- caching;
- user-supplied images;
- optional ComfyUI integration.

V1 does **not** require:

- Tauri;
- AppImage;
- hosted AI;
- Ollama;
- web image search;
- Git publication;
- automatic source rewriting;
- multi-user accounts;
- cloud synchronization.

---

## 28. Immediate Installation Checklist — Debian 13

Minimum host setup for Docker-first development:

```bash
sudo apt update
sudo apt install -y \
  git \
  curl \
  ca-certificates \
  build-essential

git --version
docker --version
docker compose version
```

Docker should be installed from Docker's supported Debian repository rather than relying on obsolete standalone Compose packages.

Install VS Code or VSCodium and the recommended extensions.

If native Node development is desired in addition to Docker:

```bash
node --version
npm --version
```

Confirm Node is at least `26.4` and npm is at least `10.8` but below `12`.

After project dependencies exist:

```bash
npm install
npx playwright install --with-deps chromium
```

For the initial Poppler-backed verifier:

```bash
sudo apt install -y poppler-utils
```

---

## 29. Later Tauri Host Requirements

Do not install these for Milestones 0–8 unless desktop work begins.

### Linux

Tauri currently requires Rust plus platform development libraries including WebKitGTK and build dependencies.

### Windows

Desktop development requires:

- Rust MSVC toolchain;
- Microsoft C++ Build Tools;
- WebView2.

### macOS

Desktop development requires:

- Rust;
- Xcode Command Line Tools or Xcode.

The final repository should use a CI matrix to build native artifacts on Linux, Windows, and macOS rather than treating cross-compilation from one OS as the primary release path.

---

## 30. Upstream Baselines Checked Before Development

### Homebrewery

Repository:

`naturalcrit/homebrewery`

Current upstream package metadata checked on 2026-08-21 reports:

- Homebrewery version `3.22.0`;
- Node engine `>=26.4.0`;
- npm engine `>=10.8 <12`;
- MIT license.

The project must still pin and test an exact commit rather than automatically consume `master`.

### ComfyUI

Repository:

`Comfy-Org/ComfyUI`

ComfyUI remains a Python/PyTorch application with a substantial independent ML runtime. It therefore remains outside the packaged document-processing core.

### Playwright

Use Playwright's project-managed Chromium installation so the renderer does not depend on a user's arbitrary Chrome/Chromium version.

### Docker

Use the Docker Compose plugin (`docker compose`) rather than the legacy standalone `docker-compose` installation.

### Tauri

Tauri 2 remains the intended desktop packaging framework. Its platform prerequisites are deliberately deferred until the desktop milestone.

---

## 31. Migration Rules from the Current OpenClaw Workflow

Preserve:

- immutable source snapshots;
- SHA-256 source drift checks;
- atomic file installation;
- persistent job manifests;
- explicit stage state;
- local-only defaults;
- Homebrewery's real renderer;
- bounded ComfyUI polling;
- PDF structural verification;
- precise asset paths.

Replace:

- hard-coded usernames;
- hard-coded vault roots;
- hard-coded Chromium revisions;
- hard-coded ComfyUI storage paths;
- LLM stage orchestration;
- chat history as operational context;
- prose-only workflow contracts;
- manual manifest recording;
- zero-byte/external workflow assumptions;
- output path allowlist mismatches;
- LLM-managed pagination;
- implicit visual-QA completion.

A component that creates an artifact must also transactionally record that artifact and its state.

---

## 32. Development Principle

The core rule for implementation is:

> **If a task can be expressed as a parser, state machine, filesystem operation, renderer operation, API call, validator, or deterministic transformation, it must not be delegated to an LLM.**

AI should improve document content where requested. It should not make the application function.

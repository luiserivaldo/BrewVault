# M10b completion report — managed file import and export

Date: 2026-08-24
Branch: `feature/m10b-managed-import-export`

## Outcome

M10b adds the deliberately narrow Open Markdown File workflow without treating
the selected file's directory as a project. BrewVault creates a private managed
workspace under OS app data, imports one Markdown file and only its uniquely
resolved supported local images, builds and previews through the existing core,
and exports only the completed verified PDF. Source files are never modified.

## Implementation evidence

- `extractMarkdownImageReferences()` uses the existing Markdown AST boundary to
  identify standard Markdown images and Obsidian embeds while ignoring syntax
  inside code nodes.
- `ManagedWorkspaceService` canonicalizes the selected `.md` path, creates a
  no-clobber workspace below canonical app data, and installs private
  `Source`, `Assets`, `PDF`, and configuration directories. A redirected
  workspaces symlink is rejected.
- Only the selected Markdown file is copied. Local assets are copied only after
  unique resolution and format/content validation. Remote, unsupported,
  unresolved, and ambiguous references remain visible in the managed document
  and are recorded as typed manifest warnings.
- The versioned manifest contains exactly one composition-ready document entry,
  source and managed hashes, installed assets, and warnings. Standard Markdown
  and Obsidian image references are both rewritten in the managed copy to the
  isolated asset names expected by the existing build path.
- `ExportService` requires a complete job with completed verify/install stages
  and both verification/output artifacts. It re-hashes the installed PDF,
  copies to a private temporary file, rechecks that digest, and atomically
  installs it. Existing destinations return confirmation-required until the
  second explicit confirmation; symbolic-link destinations are rejected.
- The PDF preview endpoint now also re-hashes the installed output immediately
  before serving it, returning `JOB_OUTPUT_CHANGED` after post-build mutation.
- Managed removal requires an explicit keep or delete choice and confirmation.
  Deletion validates the workspace as a direct managed child before removal;
  linked projects remain unregister-only.
- Desktop Open Markdown and Save PDF use native picker seams. Web development
  accepts absolute paths for the same APIs.

## Automated verification

Using Node 26.7.0 and npm 11.19.0:

- `npm run typecheck` — passed.
- `npm run lint` — passed.
- `npm run format:check` — passed.
- `npm run test:unit` — 20 files, 56 tests passed.
- `npm run test:integration` — 8 files, 8 tests passed with temporary loopback
  and Chromium permission.
- `cargo fmt --check --manifest-path apps/desktop/src-tauri/Cargo.toml` — passed
  with Rust 1.98.0.

Focused tests inspect workspace contents and private modes directly, hash the
original Markdown and every referenced local fixture before and after import,
prove sibling Markdown is absent, cover both image syntaxes and every warning
class, reject workspace-root symlink redirection, exercise keep/delete choices,
and verify export overwrite, symlink, incomplete-job, and changed-digest
behavior. The new real-render integration imports both image syntaxes, builds a
verified Homebrewery PDF, and rechecks all originals.

Native Linux `cargo check` remains unavailable on this host because the Tauri
GTK/WebKit development headers documented in the M10a report require an
interactive sudo install. No Rust source changed in M10b; Rust formatting and
all TypeScript acceptance checks pass.

## Rendered UI verification

The production app was exercised in the local browser against an independent
temporary folder whose name contained spaces:

1. Welcome exposed both Choose a Vault and Open one Markdown file.
2. The web-development absolute-path branch imported `Selected Guide.md` and
   showed the expected remote-image warning.
3. The ready workspace listed only the selected document; its sibling Markdown
   was absent from the private workspace.
4. A real build completed, the verification-gated PDF preview loaded, and Save
   PDF exported a valid one-page PDF to a separate destination.
5. Advanced Projects identified the private managed copy and showed distinct
   Keep workspace and Delete workspace actions.
6. Direct workspace inspection found only configuration, the selected source,
   its copied local asset, the generated PDF, and the manifest.

The practical D&D vault was not modified.

## Commit and publication

Feature commit `8f69f5f` merged locally to `develop` (`f8a9d5d`) and `main`
(`d7eef70`), and the annotated local tag `m10b-complete` was created. The
required `git push origin develop main m10b-complete` attempt failed with
`fatal: could not read Username for 'https://github.com': No such device or
address`. No remote publication is claimed, and the feature branch is retained
until a successful push. M10c was not started; work stopped at this milestone
at the user's request pending a revised approach.

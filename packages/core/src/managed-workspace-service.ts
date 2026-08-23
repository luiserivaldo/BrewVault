import { createHash, randomUUID } from "node:crypto";
import { access, mkdir, readFile, realpath, rename, rm, stat, writeFile } from "node:fs/promises";
import path from "node:path";
import { z } from "zod";
import { ManualImageProvider } from "@homebrew-pipeline/images";
import {
  extractMarkdownImageReferences,
  type MarkdownImageReference,
} from "@homebrew-pipeline/markdown";
import { DEFAULT_PROJECT_CONFIG } from "./project-config-service.js";
import { projectConfigSchema } from "./project-config.js";

const SUPPORTED_IMAGE_EXTENSIONS = new Set([".png", ".jpg", ".jpeg", ".gif", ".webp", ".svg"]);
const workspaceIdSchema = z.string().regex(/^[a-zA-Z0-9][a-zA-Z0-9._-]*$/);

export const managedWorkspaceWarningSchema = z
  .object({
    code: z.enum(["remote-image", "unsupported-image", "unresolved-image", "ambiguous-image"]),
    reference: z.string(),
    message: z.string(),
  })
  .strict();

export const managedWorkspaceManifestSchema = z
  .object({
    version: z.literal(1),
    kind: z.literal("managed"),
    workspaceId: workspaceIdSchema,
    createdAt: z.string().datetime(),
    source: z
      .object({
        originalPath: z.string().min(1),
        sha256: z.string().regex(/^[a-f0-9]{64}$/),
      })
      .strict(),
    documents: z
      .array(
        z
          .object({
            id: z.string().min(1),
            sourceFile: z.string().min(1),
            outputFile: z.string().min(1),
            originalName: z.string().min(1),
            managedSha256: z.string().regex(/^[a-f0-9]{64}$/),
          })
          .strict(),
      )
      .length(1),
    assets: z.array(
      z
        .object({
          reference: z.string(),
          sourcePath: z.string().min(1),
          managedPath: z.string().min(1),
          sha256: z.string().regex(/^[a-f0-9]{64}$/),
        })
        .strict(),
    ),
    warnings: z.array(managedWorkspaceWarningSchema),
  })
  .strict();

export type ManagedWorkspaceManifest = z.infer<typeof managedWorkspaceManifestSchema>;
export type ManagedWorkspaceWarning = z.infer<typeof managedWorkspaceWarningSchema>;

export interface ImportManagedFileInput {
  sourcePath: string;
  workspaceId?: string;
}

export interface ImportedManagedWorkspace {
  workspaceId: string;
  workspaceRoot: string;
  configPath: string;
  sourceFile: string;
  manifest: ManagedWorkspaceManifest;
}

function sha256(contents: Buffer | string) {
  return createHash("sha256").update(contents).digest("hex");
}

function isWithin(root: string, candidate: string) {
  const relative = path.relative(root, candidate);
  return relative === "" || (!relative.startsWith("..") && !path.isAbsolute(relative));
}

function safeFilename(filename: string) {
  const safe = filename.replace(/[^a-zA-Z0-9._-]+/g, "-").replace(/^-+|-+$/g, "");
  return safe || "Document.md";
}

function classifyReference(
  reference: MarkdownImageReference,
): { status: "local"; target: string } | { status: "warning"; warning: ManagedWorkspaceWarning } {
  const original = reference.target.trim();
  if (/^(?:https?:)?\/\//i.test(original)) {
    return {
      status: "warning",
      warning: {
        code: "remote-image",
        reference: reference.target,
        message: `Remote image was not imported: ${reference.target}`,
      },
    };
  }
  if (/^[a-z][a-z0-9+.-]*:/i.test(original) || path.isAbsolute(original)) {
    return {
      status: "warning",
      warning: {
        code: "unsupported-image",
        reference: reference.target,
        message: `Absolute paths and URI image schemes are not imported: ${reference.target}`,
      },
    };
  }
  const withoutSuffix = reference.syntax === "markdown" ? original.split(/[?#]/, 1)[0]! : original;
  let target: string;
  try {
    target = decodeURIComponent(withoutSuffix).trim();
  } catch {
    return {
      status: "warning",
      warning: {
        code: "unsupported-image",
        reference: reference.target,
        message: `Image reference has invalid URL encoding: ${reference.target}`,
      },
    };
  }
  if (!target || target.includes("\0")) {
    return {
      status: "warning",
      warning: {
        code: "unsupported-image",
        reference: reference.target,
        message: `Image reference is empty or invalid: ${reference.target}`,
      },
    };
  }
  const extension = path.extname(target).toLowerCase();
  if (extension && !SUPPORTED_IMAGE_EXTENSIONS.has(extension)) {
    return {
      status: "warning",
      warning: {
        code: "unsupported-image",
        reference: reference.target,
        message: `Unsupported image format ${extension}: ${reference.target}`,
      },
    };
  }
  return { status: "local", target };
}

function warningFromResolution(reference: string, error: unknown): ManagedWorkspaceWarning {
  const message = error instanceof Error ? error.message : String(error);
  return {
    code: message.includes("ambiguous")
      ? "ambiguous-image"
      : /unsupported image|contents do not match supported format/i.test(message)
        ? "unsupported-image"
        : "unresolved-image",
    reference,
    message,
  };
}

function applyReplacements(
  source: string,
  replacements: Array<{ reference: MarkdownImageReference; value: string }>,
) {
  let output = source;
  for (const replacement of replacements.sort(
    (left, right) => right.reference.startOffset - left.reference.startOffset,
  )) {
    output =
      output.slice(0, replacement.reference.startOffset) +
      replacement.value +
      output.slice(replacement.reference.endOffset);
  }
  return output;
}

export class ManagedWorkspaceService {
  readonly appDataRoot: string;
  readonly workspacesRoot: string;

  constructor(
    appDataRoot: string,
    private readonly now: () => Date = () => new Date(),
    private readonly imageProvider = new ManualImageProvider(),
  ) {
    this.appDataRoot = path.resolve(appDataRoot);
    this.workspacesRoot = path.join(this.appDataRoot, "workspaces");
  }

  async importFile(input: ImportManagedFileInput): Promise<ImportedManagedWorkspace> {
    const sourcePath = await realpath(path.resolve(input.sourcePath));
    if (!(await stat(sourcePath)).isFile() || path.extname(sourcePath).toLowerCase() !== ".md") {
      throw new Error(`Managed import requires one Markdown file: ${sourcePath}`);
    }
    const workspaceId = workspaceIdSchema.parse(input.workspaceId ?? randomUUID());
    let workspaceRoot = path.join(this.workspacesRoot, workspaceId);
    if (!isWithin(this.workspacesRoot, workspaceRoot)) {
      throw new Error(`Managed workspace escapes app data: ${workspaceId}`);
    }
    try {
      await access(workspaceRoot);
      throw new Error(`Managed workspace already exists: ${workspaceId}`);
    } catch (error) {
      if (!(error instanceof Error && "code" in error && error.code === "ENOENT")) throw error;
    }

    await mkdir(this.workspacesRoot, { recursive: true, mode: 0o700 });
    const [canonicalAppDataRoot, canonicalWorkspacesRoot] = await Promise.all([
      realpath(this.appDataRoot),
      realpath(this.workspacesRoot),
    ]);
    if (path.dirname(canonicalWorkspacesRoot) !== canonicalAppDataRoot) {
      throw new Error(`Managed workspaces directory escapes app data: ${this.workspacesRoot}`);
    }
    workspaceRoot = path.join(canonicalWorkspacesRoot, workspaceId);
    try {
      await access(workspaceRoot);
      throw new Error(`Managed workspace already exists: ${workspaceId}`);
    } catch (error) {
      if (!(error instanceof Error && "code" in error && error.code === "ENOENT")) throw error;
    }
    const temporaryRoot = path.join(
      canonicalWorkspacesRoot,
      `.${workspaceId}.${process.pid}.${Date.now()}.tmp`,
    );
    await mkdir(temporaryRoot, { mode: 0o700 });
    try {
      const sourceDirectory = path.join(temporaryRoot, "Source");
      const assetsDirectory = path.join(temporaryRoot, "Assets");
      const outputDirectory = path.join(temporaryRoot, "PDF");
      const configDirectory = path.join(temporaryRoot, ".homebrew-pipeline");
      await Promise.all(
        [sourceDirectory, assetsDirectory, outputDirectory, configDirectory].map((directory) =>
          mkdir(directory, { mode: 0o700 }),
        ),
      );

      const original = await readFile(sourcePath);
      const originalSha256 = sha256(original);
      const markdown = original.toString("utf8");
      const references = extractMarkdownImageReferences(markdown);
      const warnings: ManagedWorkspaceWarning[] = [];
      const warningKeys = new Set<string>();
      const assets = new Map<
        string,
        { reference: string; sourcePath: string; managedPath: string; sha256: string }
      >();
      const resolutions = new Map<
        string,
        | { status: "resolved"; installedName: string }
        | { status: "warning"; warning: ManagedWorkspaceWarning }
      >();
      const replacements: Array<{ reference: MarkdownImageReference; value: string }> = [];

      for (const reference of references) {
        const classified = classifyReference(reference);
        if (classified.status === "warning") {
          const key = `${classified.warning.code}\0${classified.warning.reference}`;
          if (!warningKeys.has(key)) {
            warnings.push(classified.warning);
            warningKeys.add(key);
          }
          continue;
        }
        let resolution = resolutions.get(classified.target);
        if (!resolution) {
          try {
            const result = await this.imageProvider.provide({
              requestedPath: classified.target,
              sourceFile: sourcePath,
              projectRoot: path.parse(sourcePath).root,
              assetRoots: [path.dirname(sourcePath)],
              destinationRoot: assetsDirectory,
            });
            const installedName = path.basename(result.installedPath);
            resolution = { status: "resolved", installedName };
            assets.set(result.sourcePath, {
              reference: reference.target,
              sourcePath: result.sourcePath,
              managedPath: path.posix.join("Assets", installedName),
              sha256: result.checksum,
            });
          } catch (error) {
            resolution = {
              status: "warning",
              warning: warningFromResolution(reference.target, error),
            };
          }
          resolutions.set(classified.target, resolution);
        }
        if (resolution.status === "warning") {
          const key = `${resolution.warning.code}\0${resolution.warning.reference}`;
          if (!warningKeys.has(key)) {
            warnings.push(resolution.warning);
            warningKeys.add(key);
          }
          continue;
        }
        const display = reference.displayOptions.length
          ? `|${reference.displayOptions.join("|")}`
          : "";
        replacements.push({
          reference,
          value: `![[${resolution.installedName}${display}]]`,
        });
      }

      if (sha256(await readFile(sourcePath)) !== originalSha256) {
        throw new Error(`Source Markdown changed during managed import: ${sourcePath}`);
      }
      const managedMarkdown = applyReplacements(markdown, replacements);
      const sourceName = safeFilename(path.basename(sourcePath));
      const managedSourcePath = path.join(sourceDirectory, sourceName);
      await writeFile(managedSourcePath, managedMarkdown, { mode: 0o600, flag: "wx" });

      const config = projectConfigSchema.parse({
        ...DEFAULT_PROJECT_CONFIG,
        sourceRoot: "./Source",
        outputRoot: "./PDF",
        assetRoots: ["./Assets"],
        include: [sourceName],
      });
      const configPath = path.join(configDirectory, "config.json");
      await writeFile(configPath, `${JSON.stringify(config, null, 2)}\n`, {
        mode: 0o600,
        flag: "wx",
      });

      const outputName = `${path.basename(sourceName, path.extname(sourceName))}.pdf`;
      const manifest = managedWorkspaceManifestSchema.parse({
        version: 1,
        kind: "managed",
        workspaceId,
        createdAt: this.now().toISOString(),
        source: { originalPath: sourcePath, sha256: originalSha256 },
        documents: [
          {
            id: "document-1",
            sourceFile: path.posix.join("Source", sourceName),
            outputFile: path.posix.join("PDF", outputName),
            originalName: path.basename(sourcePath),
            managedSha256: sha256(managedMarkdown),
          },
        ],
        assets: [...assets.values()].sort((left, right) =>
          left.managedPath.localeCompare(right.managedPath),
        ),
        warnings,
      });
      await writeFile(
        path.join(temporaryRoot, "workspace.json"),
        `${JSON.stringify(manifest, null, 2)}\n`,
        { mode: 0o600, flag: "wx" },
      );
      await rename(temporaryRoot, workspaceRoot);
      return {
        workspaceId,
        workspaceRoot,
        configPath: path.join(workspaceRoot, ".homebrew-pipeline/config.json"),
        sourceFile: path.join(workspaceRoot, "Source", sourceName),
        manifest,
      };
    } catch (error) {
      await rm(temporaryRoot, { recursive: true, force: true });
      throw error;
    }
  }

  async readManifest(workspaceRootArgument: string) {
    const workspaceRoot = await realpath(path.resolve(workspaceRootArgument));
    const canonicalWorkspacesRoot = await realpath(this.workspacesRoot);
    if (
      path.dirname(workspaceRoot) !== canonicalWorkspacesRoot ||
      !isWithin(canonicalWorkspacesRoot, workspaceRoot)
    ) {
      throw new Error(`Managed workspace is outside app data: ${workspaceRoot}`);
    }
    const manifest = managedWorkspaceManifestSchema.parse(
      JSON.parse(await readFile(path.join(workspaceRoot, "workspace.json"), "utf8")),
    );
    if (path.basename(workspaceRoot) !== manifest.workspaceId) {
      throw new Error(`Managed workspace ID does not match its directory: ${workspaceRoot}`);
    }
    return { workspaceRoot, manifest };
  }

  async deleteWorkspace(workspaceRootArgument: string, confirmed: boolean) {
    if (!confirmed) throw new Error("Managed workspace deletion requires explicit confirmation");
    const inspected = await this.readManifest(workspaceRootArgument);
    await rm(inspected.workspaceRoot, { recursive: true });
    return inspected.manifest;
  }
}

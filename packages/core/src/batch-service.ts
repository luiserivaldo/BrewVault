import { createHash } from "node:crypto";
import type { Dirent } from "node:fs";
import { mkdir, readFile, readdir, rename, stat, writeFile } from "node:fs/promises";
import path from "node:path";
import { parseObsidianMarkdown } from "@homebrew-pipeline/markdown";
import { HOMEBREWERY_REVISION, RENDERER_VERSION } from "@homebrew-pipeline/renderer";
import { minimatch } from "minimatch";
import { z } from "zod";
import {
  BuildService,
  resolvePipelineStateRoot,
  type BuildOptions,
  type BuildResult,
} from "./build-service.js";
import { PipelineError } from "./errors.js";
import { findProjectConfig, type ResolvedProjectConfig } from "./project-config.js";

const IMAGE_EXTENSIONS = new Set([".png", ".jpg", ".jpeg", ".gif", ".webp", ".svg"]);

export interface ProjectScan {
  sources: string[];
  assets: string[];
}

export interface ScanHooks {
  onScan?: () => void;
}

function isWithin(root: string, candidate: string) {
  const relative = path.relative(root, candidate);
  return relative === "" || (!relative.startsWith("..") && !path.isAbsolute(relative));
}

export async function scanProjectDirectory(
  config: ResolvedProjectConfig,
  directory: string,
  hooks: ScanHooks = {},
): Promise<ProjectScan> {
  const scanRoot = path.resolve(directory);
  if (!isWithin(config.resolvedSourceRoot, scanRoot)) {
    throw new PipelineError(
      "SOURCE_OUTSIDE_PROJECT",
      `Batch directory is outside configured sourceRoot: ${scanRoot}`,
      { component: "batch-service" },
    );
  }
  hooks.onScan?.();
  const sources: string[] = [];
  const assets: string[] = [];

  async function walk(current: string): Promise<void> {
    let entries: Dirent[];
    try {
      entries = await readdir(current, { withFileTypes: true });
    } catch (error) {
      throw new PipelineError("SOURCE_NOT_FOUND", `Unable to scan directory: ${current}`, {
        component: "batch-service",
        cause: error,
      });
    }
    for (const entry of entries) {
      if (entry.isSymbolicLink()) continue;
      const target = path.join(current, entry.name);
      if (entry.isDirectory()) {
        if ([".git", ".obsidian", ".trash", ".homebrew-pipeline"].includes(entry.name)) continue;
        if (path.resolve(target) === path.resolve(config.resolvedOutputRoot)) continue;
        await walk(target);
        continue;
      }
      if (!entry.isFile()) continue;
      const extension = path.extname(entry.name).toLowerCase();
      if (IMAGE_EXTENSIONS.has(extension)) assets.push(target);
      if (extension !== ".md") continue;
      const portable = path.relative(config.resolvedSourceRoot, target).split(path.sep).join("/");
      const included = config.include.some((pattern) =>
        minimatch(portable, pattern, { dot: true }),
      );
      const excluded = config.exclude.some((pattern) =>
        minimatch(portable, pattern, { dot: true }),
      );
      if (isWithin(scanRoot, target) && included && !excluded) sources.push(target);
    }
  }

  await walk(config.projectRoot);
  return { sources: sources.sort(), assets: assets.sort() };
}

const cacheSchema = z
  .object({
    schema: z.literal(1),
    entries: z.record(
      z.string(),
      z.object({
        key: z.string().regex(/^[a-f0-9]{64}$/),
        outputPath: z.string(),
        jobId: z.string().regex(/^[a-f0-9]{24}$/),
        updatedAt: z.string().datetime(),
      }),
    ),
  })
  .strict();

type BuildCache = z.infer<typeof cacheSchema>;

async function readCache(cachePath: string): Promise<BuildCache> {
  try {
    return cacheSchema.parse(JSON.parse(await readFile(cachePath, "utf8")));
  } catch (error) {
    if (error instanceof Error && "code" in error && error.code === "ENOENT") {
      return { schema: 1, entries: {} };
    }
    throw new PipelineError("INTERNAL_ERROR", `Invalid build cache: ${cachePath}`, {
      component: "batch-service",
      cause: error,
    });
  }
}

async function writeCache(cachePath: string, cache: BuildCache) {
  await mkdir(path.dirname(cachePath), { recursive: true });
  const temporary = `${cachePath}.${process.pid}.${Date.now()}.tmp`;
  await writeFile(temporary, `${JSON.stringify(cacheSchema.parse(cache), null, 2)}\n`);
  await rename(temporary, cachePath);
}

async function exists(filePath: string) {
  try {
    return (await stat(filePath)).isFile();
  } catch {
    return false;
  }
}

async function buildKey(
  sourcePath: string,
  config: ResolvedProjectConfig,
  scannedAssets: string[],
  options: BatchBuildOptions,
) {
  const source = await readFile(sourcePath);
  const document = parseObsidianMarkdown(source.toString("utf8"), sourcePath);
  const references = document.children
    .filter((node) => node.type === "image")
    .map((node) => node.sourceText.toLocaleLowerCase("en-US"));
  const assetHashes: { path: string; sha256: string }[] = [];
  for (const reference of references) {
    const base = path.basename(reference, path.extname(reference));
    const matches = scannedAssets.filter((asset) => {
      const name = path.basename(asset).toLocaleLowerCase("en-US");
      return name === path.basename(reference) || path.basename(name, path.extname(name)) === base;
    });
    for (const asset of matches) {
      const contents = await readFile(asset);
      assetHashes.push({
        path: path.relative(config.projectRoot, asset).split(path.sep).join("/"),
        sha256: createHash("sha256").update(contents).digest("hex"),
      });
    }
  }
  const keyMaterial = {
    sourceSha256: createHash("sha256").update(source).digest("hex"),
    assets: assetHashes.sort((left, right) => left.path.localeCompare(right.path)),
    config: {
      version: config.version,
      sourceRoot: config.sourceRoot,
      outputRoot: config.outputRoot,
      assetRoots: config.assetRoots,
      include: config.include,
      exclude: config.exclude,
      markdown: config.markdown,
      images: config.images,
      ai: config.ai,
    },
    layout: { template: "5ePHB", ...config.render },
    homebreweryRevision: HOMEBREWERY_REVISION,
    rendererVersion: RENDERER_VERSION,
    imagePrompt: options.imagePrompt ?? null,
    imageSeed: options.imageSeed ?? null,
    rewriteInstruction: options.rewriteInstruction ?? null,
    aiImagePrompt: options.aiImagePrompt ?? false,
  };
  return createHash("sha256").update(JSON.stringify(keyMaterial)).digest("hex");
}

interface BatchBuilder {
  build(source: string, output?: string, options?: BuildOptions): Promise<BuildResult>;
}

export type BatchFileStatus = "unchanged" | "rebuilt" | "failed";

export interface BatchFileResult {
  sourcePath: string;
  outputPath: string;
  status: BatchFileStatus;
  error?: string;
}

export interface BatchResult {
  files: BatchFileResult[];
  counts: Record<BatchFileStatus, number>;
}

export interface BatchBuildOptions {
  stateRoot?: string;
  imagePrompt?: string;
  imageSeed?: number;
  rewriteInstruction?: string;
  aiImagePrompt?: boolean;
}

export class BatchBuildService {
  constructor(
    private readonly builder: BatchBuilder = new BuildService(),
    private readonly scanHooks: ScanHooks = {},
  ) {}

  async buildDirectory(
    directoryArgument: string,
    options: BatchBuildOptions = {},
  ): Promise<BatchResult> {
    const directory = path.resolve(directoryArgument);
    const config = await findProjectConfig(path.join(directory, ".batch-source.md"));
    if (!config) {
      throw new PipelineError(
        "SOURCE_NOT_FOUND",
        `No .homebrew-pipeline/config.json found for ${directory}`,
        { component: "batch-service" },
      );
    }
    const scan = await scanProjectDirectory(config, directory, this.scanHooks);
    const stateRoot = options.stateRoot
      ? path.resolve(options.stateRoot)
      : resolvePipelineStateRoot(config.projectRoot);
    const cachePath = path.join(stateRoot, "cache/index.json");
    const cache = await readCache(cachePath);
    const files: BatchFileResult[] = [];

    for (const sourcePath of scan.sources) {
      const relative = path.relative(config.resolvedSourceRoot, sourcePath);
      const outputPath = path.join(config.resolvedOutputRoot, relative.replace(/\.md$/i, ".pdf"));
      try {
        const key = await buildKey(sourcePath, config, scan.assets, options);
        const cacheId = relative.split(path.sep).join("/");
        const cached = cache.entries[cacheId];
        if (cached?.key === key && cached.outputPath === outputPath && (await exists(outputPath))) {
          files.push({ sourcePath, outputPath, status: "unchanged" });
          continue;
        }
        const result = await this.builder.build(sourcePath, outputPath, {
          identity: key,
          stateRoot,
          ...(options.imagePrompt ? { imagePrompt: options.imagePrompt } : {}),
          ...(options.imageSeed === undefined ? {} : { imageSeed: options.imageSeed }),
          ...(options.rewriteInstruction ? { rewriteInstruction: options.rewriteInstruction } : {}),
          ...(options.aiImagePrompt ? { aiImagePrompt: true } : {}),
        });
        cache.entries[cacheId] = {
          key,
          outputPath,
          jobId: result.jobId,
          updatedAt: new Date().toISOString(),
        };
        await writeCache(cachePath, cache);
        files.push({ sourcePath, outputPath, status: "rebuilt" });
      } catch (error) {
        files.push({
          sourcePath,
          outputPath,
          status: "failed",
          error: error instanceof Error ? error.message : String(error),
        });
      }
    }
    return {
      files,
      counts: {
        unchanged: files.filter((file) => file.status === "unchanged").length,
        rebuilt: files.filter((file) => file.status === "rebuilt").length,
        failed: files.filter((file) => file.status === "failed").length,
      },
    };
  }
}

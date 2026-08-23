import { access, readFile } from "node:fs/promises";
import path from "node:path";
import { minimatch } from "minimatch";
import { z } from "zod";
import { jsonHttpTransformConfigSchema } from "@homebrew-pipeline/ai";
import { comfyUiConfigSchema } from "@homebrew-pipeline/images";

const secretKey = /api[_-]?key|token|secret|password/i;

function containsSecretKey(value: unknown): boolean {
  if (!value || typeof value !== "object") return false;
  return Object.entries(value).some(
    ([key, child]) => secretKey.test(key) || containsSecretKey(child),
  );
}

export const projectConfigSchema = z
  .object({
    version: z.literal(1),
    sourceRoot: z.string().min(1).default("."),
    outputRoot: z.string().min(1).default("./PDF"),
    assetRoots: z.array(z.string().min(1)).default([]),
    include: z.array(z.string().min(1)).default(["**/*.md"]),
    exclude: z
      .array(z.string().min(1))
      .default([".git/**", ".obsidian/**", ".trash/**", ".homebrew-pipeline/**", "PDF/**"]),
    markdown: z.object({ obsidian: z.boolean().default(true) }).default({ obsidian: true }),
    render: z
      .object({
        paper: z.literal("letter").default("letter"),
        autoPaginate: z.boolean().default(false),
      })
      .default({ paper: "letter", autoPaginate: false }),
    images: z
      .union([z.object({ provider: z.literal("manual") }).strict(), comfyUiConfigSchema])
      .default({ provider: "manual" }),
    ai: z
      .union([z.object({ provider: z.literal("none") }).strict(), jsonHttpTransformConfigSchema])
      .default({ provider: "none" }),
  })
  .strict()
  .superRefine((value, context) => {
    if (containsSecretKey(value)) {
      context.addIssue({
        code: "custom",
        message: "Project configuration must not contain credentials or secret-like keys",
      });
    }
  });

export type ProjectConfig = z.infer<typeof projectConfigSchema>;

export interface ResolvedProjectConfig extends ProjectConfig {
  configPath: string;
  projectRoot: string;
  resolvedSourceRoot: string;
  resolvedOutputRoot: string;
  resolvedAssetRoots: string[];
  resolvedWorkflowPath?: string;
}

function resolveInside(projectRoot: string, configuredPath: string, field: string) {
  const resolved = path.resolve(projectRoot, configuredPath);
  const relative = path.relative(projectRoot, resolved);
  if (relative.startsWith("..") || path.isAbsolute(relative)) {
    throw new Error(`${field} escapes the project root: ${configuredPath}`);
  }
  return resolved;
}

export async function loadProjectConfig(configPath: string): Promise<ResolvedProjectConfig> {
  let parsed: unknown;
  try {
    parsed = JSON.parse(await readFile(configPath, "utf8"));
  } catch (error) {
    throw new Error(
      `Unable to read project config ${configPath}: ${error instanceof Error ? error.message : String(error)}`,
      { cause: error },
    );
  }
  const config = projectConfigSchema.parse(parsed);
  const projectRoot = path.dirname(path.dirname(path.resolve(configPath)));
  const resolved = {
    ...config,
    configPath: path.resolve(configPath),
    projectRoot,
    resolvedSourceRoot: resolveInside(projectRoot, config.sourceRoot, "sourceRoot"),
    resolvedOutputRoot: resolveInside(projectRoot, config.outputRoot, "outputRoot"),
    resolvedAssetRoots: config.assetRoots.map((root) =>
      resolveInside(projectRoot, root, "assetRoots"),
    ),
  };
  return config.images.provider === "comfyui"
    ? {
        ...resolved,
        resolvedWorkflowPath: resolveInside(projectRoot, config.images.workflow, "images.workflow"),
      }
    : resolved;
}

export async function findProjectConfig(
  sourcePath: string,
): Promise<ResolvedProjectConfig | undefined> {
  let directory = path.dirname(path.resolve(sourcePath));
  while (true) {
    const candidate = path.join(directory, ".homebrew-pipeline/config.json");
    try {
      await access(candidate);
      return loadProjectConfig(candidate);
    } catch (error) {
      if (error instanceof Error && !error.message.includes("ENOENT")) throw error;
    }
    const parent = path.dirname(directory);
    if (parent === directory) return undefined;
    directory = parent;
  }
}

export function assertSourceAllowed(sourcePath: string, config: ResolvedProjectConfig) {
  const relative = path.relative(config.resolvedSourceRoot, path.resolve(sourcePath));
  if (relative.startsWith("..") || path.isAbsolute(relative)) {
    throw new Error(`Source is outside configured sourceRoot: ${sourcePath}`);
  }
  const portable = relative.split(path.sep).join("/");
  const included = config.include.some((pattern) => minimatch(portable, pattern, { dot: true }));
  const excluded = config.exclude.some((pattern) => minimatch(portable, pattern, { dot: true }));
  if (!included || excluded)
    throw new Error(`Source is excluded by project configuration: ${portable}`);
  return portable;
}

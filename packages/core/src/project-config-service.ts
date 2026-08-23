import { createHash } from "node:crypto";
import {
  link,
  lstat,
  mkdir,
  readFile,
  realpath,
  rename,
  stat,
  unlink,
  writeFile,
} from "node:fs/promises";
import path from "node:path";
import {
  loadProjectConfig,
  projectConfigSchema,
  type ProjectConfig,
  type ResolvedProjectConfig,
} from "./project-config.js";

export const DEFAULT_PROJECT_CONFIG: ProjectConfig = projectConfigSchema.parse({
  version: 1,
  sourceRoot: ".",
  outputRoot: "./PDF",
  assetRoots: ["."],
  include: ["**/*.md"],
  exclude: [".git/**", ".obsidian/**", ".trash/**", ".homebrew-pipeline/**", "PDF/**"],
  markdown: { obsidian: true },
  render: { paper: "letter", autoPaginate: true },
  images: { provider: "manual" },
  ai: { provider: "none" },
});

export type ProjectConfigInspectionStatus = "valid" | "missing" | "invalid";

export interface ProjectConfigInspection {
  status: ProjectConfigInspectionStatus;
  projectRoot: string;
  configPath: string;
  digest: string;
  suggestedConfig: ProjectConfig;
  config?: ProjectConfig;
  error?: string;
}

export interface ConfigureProjectInput {
  projectRoot: string;
  expectedDigest: string;
  action: "create" | "reset";
  config: ProjectConfig;
  confirmed: boolean;
}

export interface ConfigureProjectResult {
  configPath: string;
  config: ResolvedProjectConfig;
  backupPath?: string;
}

function digest(status: ProjectConfigInspectionStatus, root: string, contents = "") {
  return createHash("sha256").update(`${status}\0${root}\0${contents}`).digest("hex");
}

function isWithin(root: string, candidate: string) {
  const relative = path.relative(root, candidate);
  return relative === "" || (!relative.startsWith("..") && !path.isAbsolute(relative));
}

function errorCode(error: unknown) {
  return error instanceof Error && "code" in error ? error.code : undefined;
}

async function existingAncestor(candidate: string) {
  let current = candidate;
  while (true) {
    try {
      await lstat(current);
      return current;
    } catch (error) {
      if (errorCode(error) !== "ENOENT") throw error;
      const parent = path.dirname(current);
      if (parent === current) throw error;
      current = parent;
    }
  }
}

async function assertPathSafe(projectRoot: string, configuredPath: string, field: string) {
  const resolved = path.resolve(projectRoot, configuredPath);
  if (!isWithin(projectRoot, resolved)) {
    throw new Error(`${field} escapes the project root: ${configuredPath}`);
  }
  const ancestor = await existingAncestor(resolved);
  const canonicalAncestor = await realpath(ancestor);
  if (!isWithin(projectRoot, canonicalAncestor)) {
    throw new Error(`${field} escapes the project root through a symlink: ${configuredPath}`);
  }
}

async function validateConfigPaths(projectRoot: string, input: ProjectConfig) {
  const config = projectConfigSchema.parse(input);
  await assertPathSafe(projectRoot, config.sourceRoot, "sourceRoot");
  await assertPathSafe(projectRoot, config.outputRoot, "outputRoot");
  await Promise.all(
    config.assetRoots.map((assetRoot) => assertPathSafe(projectRoot, assetRoot, "assetRoots")),
  );
  if (config.images.provider === "comfyui") {
    await assertPathSafe(projectRoot, config.images.workflow, "images.workflow");
  }
  return config;
}

async function writeTemporary(configPath: string, contents: string) {
  const temporary = `${configPath}.${process.pid}.${Date.now()}.tmp`;
  await writeFile(temporary, contents, { flag: "wx" });
  return temporary;
}

async function installWithoutClobber(temporary: string, destination: string) {
  try {
    await link(temporary, destination);
  } catch (error) {
    if (errorCode(error) === "EEXIST") {
      throw new Error(`Refusing to overwrite existing project config: ${destination}`, {
        cause: error,
      });
    }
    throw error;
  } finally {
    await unlink(temporary).catch(() => undefined);
  }
}

export class ProjectConfigService {
  constructor(private readonly now: () => Date = () => new Date()) {}

  async inspect(projectRootArgument: string): Promise<ProjectConfigInspection> {
    const requestedRoot = path.resolve(projectRootArgument);
    const projectRoot = await realpath(requestedRoot);
    if (!(await stat(projectRoot)).isDirectory()) {
      throw new Error(`Project root is not a directory: ${projectRoot}`);
    }
    const configPath = path.join(projectRoot, ".homebrew-pipeline/config.json");
    let contents: string;
    try {
      contents = await readFile(configPath, "utf8");
    } catch (error) {
      if (errorCode(error) !== "ENOENT") throw error;
      return {
        status: "missing",
        projectRoot,
        configPath,
        digest: digest("missing", projectRoot),
        suggestedConfig: structuredClone(DEFAULT_PROJECT_CONFIG),
      };
    }

    try {
      const config = projectConfigSchema.parse(JSON.parse(contents));
      await validateConfigPaths(projectRoot, config);
      return {
        status: "valid",
        projectRoot,
        configPath,
        digest: digest("valid", projectRoot, contents),
        suggestedConfig: structuredClone(config),
        config,
      };
    } catch (error) {
      return {
        status: "invalid",
        projectRoot,
        configPath,
        digest: digest("invalid", projectRoot, contents),
        suggestedConfig: structuredClone(DEFAULT_PROJECT_CONFIG),
        error: error instanceof Error ? error.message : String(error),
      };
    }
  }

  async configure(input: ConfigureProjectInput): Promise<ConfigureProjectResult> {
    if (!input.confirmed) throw new Error("Project configuration requires explicit confirmation");
    const inspection = await this.inspect(input.projectRoot);
    if (inspection.digest !== input.expectedDigest) {
      throw new Error("Project configuration changed since it was inspected; review it again");
    }
    if (input.action === "create" && inspection.status !== "missing") {
      throw new Error(`Cannot create project config while status is ${inspection.status}`);
    }
    if (input.action === "reset" && inspection.status !== "invalid") {
      throw new Error(`Cannot reset project config while status is ${inspection.status}`);
    }

    const config = await validateConfigPaths(
      inspection.projectRoot,
      projectConfigSchema.parse(input.config),
    );
    const configDirectory = path.dirname(inspection.configPath);
    await assertPathSafe(inspection.projectRoot, ".homebrew-pipeline", "config directory");
    await mkdir(configDirectory, { recursive: true });
    const contents = `${JSON.stringify(config, null, 2)}\n`;
    const temporary = await writeTemporary(inspection.configPath, contents);
    try {
      const finalInspection = await this.inspect(inspection.projectRoot);
      if (finalInspection.digest !== input.expectedDigest) {
        throw new Error("Project configuration changed since it was inspected; review it again");
      }
    } catch (error) {
      await unlink(temporary).catch(() => undefined);
      throw error;
    }

    if (input.action === "create") {
      await installWithoutClobber(temporary, inspection.configPath);
      return {
        configPath: inspection.configPath,
        config: await loadProjectConfig(inspection.configPath),
      };
    }

    const timestamp = this.now().toISOString().replace(/[.:]/g, "-");
    const backupPath = path.join(configDirectory, `config.invalid-${timestamp}.json.bak`);
    try {
      await link(inspection.configPath, backupPath);
      try {
        await rename(temporary, inspection.configPath);
      } catch (error) {
        await unlink(backupPath).catch(() => undefined);
        throw error;
      }
    } finally {
      await unlink(temporary).catch(() => undefined);
    }
    return {
      configPath: inspection.configPath,
      config: await loadProjectConfig(inspection.configPath),
      backupPath,
    };
  }
}

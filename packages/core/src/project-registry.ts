import { constants } from "node:fs";
import { access, mkdir, readFile, rename, writeFile } from "node:fs/promises";
import path from "node:path";
import { z } from "zod";
import { loadProjectConfig, type ResolvedProjectConfig } from "./project-config.js";

export const projectSourceSchema = z
  .object({
    id: z.string().regex(/^[a-zA-Z0-9][a-zA-Z0-9._-]*$/),
    root: z.string().min(1),
    readOnly: z.boolean().default(true),
    kind: z.enum(["linked", "managed"]).default("linked"),
    displayName: z.string().min(1).optional(),
    workspaceId: z
      .string()
      .regex(/^[a-zA-Z0-9][a-zA-Z0-9._-]*$/)
      .optional(),
  })
  .strict();

const recentDocumentSchema = z
  .object({ projectId: z.string().min(1), file: z.string().min(1) })
  .strict();

const sourceRegistryV1Schema = z
  .object({
    version: z.literal(1),
    sources: z.array(
      z
        .object({
          id: z.string().regex(/^[a-zA-Z0-9][a-zA-Z0-9._-]*$/),
          root: z.string().min(1),
          readOnly: z.boolean().default(true),
        })
        .strict(),
    ),
  })
  .strict();

export const sourceRegistrySchema = z
  .object({
    version: z.literal(2),
    sources: z.array(projectSourceSchema),
    activeProjectId: z.string().min(1).nullable().default(null),
    recentDocuments: z.array(recentDocumentSchema).max(20).default([]),
  })
  .strict();

export type ProjectSource = z.infer<typeof projectSourceSchema>;
export type SourceRegistry = z.infer<typeof sourceRegistrySchema>;

export interface RegisteredProject extends ProjectSource {
  available: boolean;
  configured: boolean;
  error?: string;
}

export interface ProjectRegistryState {
  activeProjectId: string | null;
  recentDocuments: Array<{ projectId: string; file: string }>;
}

async function atomicWrite(filePath: string, contents: string) {
  await mkdir(path.dirname(filePath), { recursive: true });
  const temporary = `${filePath}.${process.pid}.${Date.now()}.tmp`;
  await writeFile(temporary, contents);
  await rename(temporary, filePath);
}

function normalizeSource(input: z.input<typeof projectSourceSchema>): ProjectSource {
  const parsed = projectSourceSchema.parse({ ...input, root: path.resolve(input.root) });
  return {
    ...parsed,
    displayName: parsed.displayName ?? parsed.id,
    workspaceId: parsed.workspaceId ?? parsed.id,
  };
}

function migrateV1(input: z.infer<typeof sourceRegistryV1Schema>): SourceRegistry {
  return sourceRegistrySchema.parse({
    version: 2,
    sources: input.sources.map((source) => normalizeSource({ ...source, kind: "linked" })),
    activeProjectId: null,
    recentDocuments: [],
  });
}

export class ProjectRegistry {
  readonly registryPath: string;
  readonly appDataRoot: string | undefined;

  constructor(
    registryPath = path.resolve("config/sources.local.json"),
    appDataRoot = process.env.BREWVAULT_APP_DATA,
  ) {
    this.registryPath = path.resolve(registryPath);
    this.appDataRoot = appDataRoot ? path.resolve(appDataRoot) : undefined;
  }

  private async read(): Promise<SourceRegistry> {
    try {
      const parsed: unknown = JSON.parse(await readFile(this.registryPath, "utf8"));
      const version = z.object({ version: z.number() }).passthrough().parse(parsed).version;
      if (version === 1) return migrateV1(sourceRegistryV1Schema.parse(parsed));
      return sourceRegistrySchema.parse(parsed);
    } catch (error) {
      if (error instanceof Error && "code" in error && error.code === "ENOENT") {
        return { version: 2, sources: [], activeProjectId: null, recentDocuments: [] };
      }
      throw new Error(
        `Unable to read project registry ${this.registryPath}: ${error instanceof Error ? error.message : String(error)}`,
        { cause: error },
      );
    }
  }

  private async write(registry: SourceRegistry) {
    const validated = sourceRegistrySchema.parse(registry);
    await atomicWrite(this.registryPath, `${JSON.stringify(validated, null, 2)}\n`);
  }

  async entries() {
    return (await this.read()).sources;
  }

  async state(): Promise<ProjectRegistryState> {
    const registry = await this.read();
    return {
      activeProjectId: registry.activeProjectId,
      recentDocuments: registry.recentDocuments,
    };
  }

  async updateState(input: {
    activeProjectId?: string | null | undefined;
    recentDocument?: string | undefined;
    projectId?: string | undefined;
  }) {
    const registry = await this.read();
    const activeProjectId = Object.hasOwn(input, "activeProjectId")
      ? (input.activeProjectId ?? null)
      : registry.activeProjectId;
    if (activeProjectId && !registry.sources.some((source) => source.id === activeProjectId)) {
      throw new Error(`Unknown active project: ${activeProjectId}`);
    }
    registry.activeProjectId = activeProjectId;
    if (input.recentDocument) {
      const projectId = input.projectId ?? activeProjectId;
      if (!projectId || !registry.sources.some((source) => source.id === projectId)) {
        throw new Error("A registered project is required for a recent document");
      }
      registry.recentDocuments = [
        { projectId, file: input.recentDocument },
        ...registry.recentDocuments.filter(
          (entry) => entry.projectId !== projectId || entry.file !== input.recentDocument,
        ),
      ].slice(0, 20);
    }
    await this.write(registry);
    return this.state();
  }

  async list(): Promise<RegisteredProject[]> {
    return Promise.all(
      (await this.entries()).map(async (source) => {
        const root = path.resolve(source.root);
        try {
          await access(root, constants.R_OK);
        } catch {
          return { ...source, root, available: false, configured: false };
        }
        try {
          await loadProjectConfig(path.join(root, ".homebrew-pipeline/config.json"));
          return { ...source, root, available: true, configured: true };
        } catch (error) {
          return {
            ...source,
            root,
            available: true,
            configured: false,
            error: error instanceof Error ? error.message : String(error),
          };
        }
      }),
    );
  }

  async add(input: z.input<typeof projectSourceSchema>) {
    const source = normalizeSource(input);
    await access(source.root, constants.R_OK);
    await loadProjectConfig(path.join(source.root, ".homebrew-pipeline/config.json"));
    const registry = await this.read();
    if (registry.sources.some((existing) => existing.id === source.id)) {
      throw new Error(`Project ID already exists: ${source.id}`);
    }
    if (registry.sources.some((existing) => path.resolve(existing.root) === source.root)) {
      throw new Error(`Project root is already registered: ${source.root}`);
    }
    if (
      registry.sources.some(
        (existing) => (existing.workspaceId ?? existing.id) === (source.workspaceId ?? source.id),
      )
    ) {
      throw new Error(`Project workspace ID already exists: ${source.workspaceId ?? source.id}`);
    }
    registry.sources.push(source);
    registry.sources.sort((left, right) => left.id.localeCompare(right.id));
    registry.activeProjectId ??= source.id;
    await this.write(registry);
    return source;
  }

  async remove(id: string) {
    const registry = await this.read();
    const index = registry.sources.findIndex((source) => source.id === id);
    if (index < 0) throw new Error(`Unknown project: ${id}`);
    const [removed] = registry.sources.splice(index, 1);
    if (registry.activeProjectId === id) registry.activeProjectId = registry.sources[0]?.id ?? null;
    registry.recentDocuments = registry.recentDocuments.filter((entry) => entry.projectId !== id);
    await this.write(registry);
    return removed!;
  }

  async resolve(
    id: string,
  ): Promise<{ source: ProjectSource; config: ResolvedProjectConfig; stateRoot: string }> {
    const source = (await this.entries()).find((entry) => entry.id === id);
    if (!source) throw new Error(`Unknown project: ${id}`);
    const resolvedSource = { ...source, root: path.resolve(source.root) };
    const config = await loadProjectConfig(
      path.join(resolvedSource.root, ".homebrew-pipeline/config.json"),
    );
    const stateRoot = this.appDataRoot
      ? path.join(this.appDataRoot, "projects", source.workspaceId ?? source.id, "state")
      : path.resolve(
          process.env.PIPELINE_STATE_ROOT ?? path.join(config.projectRoot, ".homebrew-pipeline"),
        );
    return { source: resolvedSource, config, stateRoot };
  }
}

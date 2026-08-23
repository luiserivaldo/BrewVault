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
  })
  .strict();

export const sourceRegistrySchema = z
  .object({
    version: z.literal(1),
    sources: z.array(projectSourceSchema),
  })
  .strict();

export type ProjectSource = z.infer<typeof projectSourceSchema>;

export interface RegisteredProject extends ProjectSource {
  available: boolean;
  configured: boolean;
  error?: string;
}

async function atomicWrite(filePath: string, contents: string) {
  await mkdir(path.dirname(filePath), { recursive: true });
  const temporary = `${filePath}.${process.pid}.${Date.now()}.tmp`;
  await writeFile(temporary, contents);
  await rename(temporary, filePath);
}

export class ProjectRegistry {
  constructor(readonly registryPath = path.resolve("config/sources.local.json")) {}

  private async read() {
    try {
      return sourceRegistrySchema.parse(JSON.parse(await readFile(this.registryPath, "utf8")));
    } catch (error) {
      if (error instanceof Error && "code" in error && error.code === "ENOENT") {
        return { version: 1 as const, sources: [] };
      }
      throw new Error(
        `Unable to read project registry ${this.registryPath}: ${error instanceof Error ? error.message : String(error)}`,
        { cause: error },
      );
    }
  }

  async entries() {
    return (await this.read()).sources;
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

  async add(input: ProjectSource) {
    const source = projectSourceSchema.parse({ ...input, root: path.resolve(input.root) });
    await access(source.root, constants.R_OK);
    await loadProjectConfig(path.join(source.root, ".homebrew-pipeline/config.json"));
    const registry = await this.read();
    if (registry.sources.some((existing) => existing.id === source.id)) {
      throw new Error(`Project ID already exists: ${source.id}`);
    }
    if (registry.sources.some((existing) => path.resolve(existing.root) === source.root)) {
      throw new Error(`Project root is already registered: ${source.root}`);
    }
    registry.sources.push(source);
    registry.sources.sort((left, right) => left.id.localeCompare(right.id));
    await atomicWrite(this.registryPath, `${JSON.stringify(registry, null, 2)}\n`);
    return source;
  }

  async resolve(id: string): Promise<{ source: ProjectSource; config: ResolvedProjectConfig }> {
    const source = (await this.entries()).find((entry) => entry.id === id);
    if (!source) throw new Error(`Unknown project: ${id}`);
    return {
      source: { ...source, root: path.resolve(source.root) },
      config: await loadProjectConfig(
        path.join(path.resolve(source.root), ".homebrew-pipeline/config.json"),
      ),
    };
  }
}

import { createHash } from "node:crypto";
import { access, readFile, realpath } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";
import fastifyStatic from "@fastify/static";
import {
  BatchBuildService,
  BuildService,
  ExportService,
  JobStore,
  ManagedWorkspaceService,
  PipelineError,
  ProjectConfigService,
  ProjectRegistry,
  listJobManifests,
  projectSourceSchema,
  projectConfigSchema,
  scanProjectDirectory,
  type BatchResult,
  type BuildOptions,
  type BuildResult,
} from "@homebrew-pipeline/core";
import Fastify from "fastify";
import { z } from "zod";
import { FolderWatchService, type FolderWatchController } from "./watch-service.js";

const projectQuerySchema = z.object({ project: z.string().min(1) });
const filesQuerySchema = projectQuerySchema.extend({ directory: z.string().optional() });
const buildBodySchema = z
  .object({
    projectId: z.string().min(1),
    file: z.string().min(1),
    imagePrompt: z.string().min(1).optional(),
    imageSeed: z.number().int().nonnegative().optional(),
    rewriteInstruction: z.string().min(1).max(1_000).optional(),
    aiImagePrompt: z.boolean().optional(),
  })
  .strict();
const batchBodySchema = z
  .object({
    projectId: z.string().min(1),
    directory: z.string().default("."),
    imagePrompt: z.string().min(1).optional(),
    imageSeed: z.number().int().nonnegative().optional(),
    rewriteInstruction: z.string().min(1).max(1_000).optional(),
    aiImagePrompt: z.boolean().optional(),
  })
  .strict();
const jobParamsSchema = z.object({ id: z.string().regex(/^[a-f0-9]{24}$/) });
const watchBodySchema = z
  .object({ projectId: z.string().min(1), directory: z.string().default(".") })
  .strict();
const inspectProjectBodySchema = z.object({ root: z.string().min(1) }).strict();
const configureProjectBodySchema = z
  .object({
    id: z.string().regex(/^[a-zA-Z0-9][a-zA-Z0-9._-]*$/),
    root: z.string().min(1),
    displayName: z.string().min(1).optional(),
    expectedDigest: z.string().regex(/^[a-f0-9]{64}$/),
    action: z.enum(["register", "create", "reset"]),
    config: z.unknown().optional(),
    confirmed: z.boolean(),
  })
  .strict();
const appStateBodySchema = z
  .object({
    activeProjectId: z.string().min(1).nullable().optional(),
    projectId: z.string().min(1).optional(),
    recentDocument: z.string().min(1).optional(),
  })
  .strict();
const projectParamsSchema = z.object({ id: z.string().min(1) });
const importFileBodySchema = z
  .object({
    sourcePath: z.string().min(1),
    id: z
      .string()
      .regex(/^[a-zA-Z0-9][a-zA-Z0-9._-]*$/)
      .optional(),
    displayName: z.string().min(1).optional(),
  })
  .strict();
const exportBodySchema = z
  .object({
    projectId: z.string().min(1),
    destinationPath: z.string().min(1),
    overwriteConfirmed: z.boolean(),
  })
  .strict();
const removeProjectQuerySchema = z
  .object({
    mode: z.enum(["keep", "delete"]).optional(),
    confirmed: z.enum(["true", "false"]).optional(),
  })
  .strict();

interface Builder {
  build(source: string, output?: string, options?: BuildOptions): Promise<BuildResult>;
}

interface BatchBuilder {
  buildDirectory(directory: string, options?: BuildOptions): Promise<BatchResult>;
}

export interface WebAppOptions {
  registry?: ProjectRegistry;
  builder?: Builder;
  batchBuilder?: BatchBuilder;
  watchController?: FolderWatchController;
  configService?: ProjectConfigService;
  managedWorkspaceService?: ManagedWorkspaceService;
  exportService?: ExportService;
  clientRoot?: string;
  logger?: boolean;
}

function resolveInside(root: string, relativePath: string, label: string) {
  if (path.isAbsolute(relativePath)) throw new Error(`${label} must be relative to the project`);
  const resolved = path.resolve(root, relativePath);
  const relative = path.relative(root, resolved);
  if (relative.startsWith("..") || path.isAbsolute(relative)) {
    throw new Error(`${label} escapes the project: ${relativePath}`);
  }
  return resolved;
}

function isWithin(root: string, candidate: string) {
  const relative = path.relative(root, candidate);
  return relative === "" || (!relative.startsWith("..") && !path.isAbsolute(relative));
}

function buildOptions(input: {
  imagePrompt: string | undefined;
  imageSeed: number | undefined;
  rewriteInstruction: string | undefined;
  aiImagePrompt: boolean | undefined;
  stateRoot?: string;
}): BuildOptions {
  return {
    ...(input.stateRoot ? { stateRoot: input.stateRoot } : {}),
    ...(input.imagePrompt ? { imagePrompt: input.imagePrompt } : {}),
    ...(input.imageSeed === undefined ? {} : { imageSeed: input.imageSeed }),
    ...(input.rewriteInstruction ? { rewriteInstruction: input.rewriteInstruction } : {}),
    ...(input.aiImagePrompt ? { aiImagePrompt: true } : {}),
  };
}

export async function createWebApp(options: WebAppOptions = {}) {
  const app = Fastify({ logger: options.logger ?? false });
  const registry = options.registry ?? new ProjectRegistry(process.env.PIPELINE_SOURCES_CONFIG);
  const builder = options.builder ?? new BuildService();
  const batchBuilder = options.batchBuilder ?? new BatchBuildService();
  const watchController = options.watchController ?? new FolderWatchService(batchBuilder);
  const configService = options.configService ?? new ProjectConfigService();
  const managedWorkspaceService =
    options.managedWorkspaceService ??
    new ManagedWorkspaceService(registry.appDataRoot ?? path.resolve("output/app-data"));
  const exportService = options.exportService ?? new ExportService();

  app.addHook("onClose", async () => watchController.stopAll());

  app.setErrorHandler((error, _request, reply) => {
    if (error instanceof z.ZodError) {
      return reply.code(400).send({ error: "INVALID_REQUEST", message: z.prettifyError(error) });
    }
    if (error instanceof PipelineError) {
      const status =
        error.code === "JOB_LOCKED" ? 409 : error.code.startsWith("COMFYUI_") ? 503 : 400;
      return reply
        .code(status)
        .send({ error: error.code, message: error.message, jobId: error.jobId });
    }
    const message = error instanceof Error ? error.message : String(error);
    return reply.code(400).send({ error: "REQUEST_FAILED", message });
  });

  app.get("/api/health", async () => {
    const projects = await registry.list();
    return {
      status: "ok",
      bind: "127.0.0.1",
      node: process.version,
      projects: {
        registered: projects.length,
        ready: projects.filter((project) => project.available && project.configured).length,
      },
      comfyui: process.env.COMFYUI_URL ? "configured" : "not-configured",
    };
  });

  app.get("/api/bootstrap", async () => {
    const [projects, state] = await Promise.all([registry.list(), registry.state()]);
    const ready = projects.filter((project) => project.available && project.configured);
    return {
      onboardingRequired: ready.length === 0,
      localOnly: true,
      bind: "127.0.0.1",
      projects,
      state,
      diagnostics: {
        service: "ok",
        registry: "readable",
        readyProjects: ready.length,
      },
    };
  });

  app.get("/api/projects", async () => ({ projects: await registry.list() }));

  app.post("/api/projects/inspect", async (request) => {
    const { root } = inspectProjectBodySchema.parse(request.body);
    return { inspection: await configService.inspect(root) };
  });

  app.post("/api/projects/configure", async (request, reply) => {
    const body = configureProjectBodySchema.parse(request.body);
    const inspection = await configService.inspect(body.root);
    if (inspection.digest !== body.expectedDigest) {
      throw new Error("Project configuration changed since it was inspected; review it again");
    }
    let backupPath: string | undefined;
    if (body.action === "register") {
      if (!body.confirmed) throw new Error("Project registration requires explicit confirmation");
      if (inspection.status !== "valid" || !inspection.config) {
        throw new Error(`Cannot register project while config status is ${inspection.status}`);
      }
    } else {
      const result = await configService.configure({
        projectRoot: body.root,
        expectedDigest: body.expectedDigest,
        action: body.action,
        config: projectConfigSchema.parse(body.config),
        confirmed: body.confirmed,
      });
      backupPath = result.backupPath;
    }
    const project = await registry.add({
      id: body.id,
      root: inspection.projectRoot,
      readOnly: true,
      kind: "linked",
      displayName: body.displayName ?? body.id,
      workspaceId: body.id,
    });
    await registry.updateState({ activeProjectId: project.id });
    return reply.code(201).send({
      project,
      ...(backupPath ? { backupPath } : {}),
    });
  });

  app.post("/api/projects", async (request, reply) => {
    const project = await registry.add(projectSourceSchema.parse(request.body));
    return reply.code(201).send({ project });
  });

  app.post("/api/workspaces/import-file", async (request, reply) => {
    const body = importFileBodySchema.parse(request.body);
    const imported = await managedWorkspaceService.importFile({ sourcePath: body.sourcePath });
    const id = body.id ?? `managed-${imported.workspaceId.slice(0, 8)}`;
    try {
      const project = await registry.add({
        id,
        root: imported.workspaceRoot,
        readOnly: false,
        kind: "managed",
        displayName:
          body.displayName ?? path.basename(body.sourcePath, path.extname(body.sourcePath)),
        workspaceId: imported.workspaceId,
      });
      await registry.updateState({
        activeProjectId: project.id,
        projectId: project.id,
        recentDocument: path.basename(imported.sourceFile),
      });
      return reply.code(201).send({ project, workspace: imported });
    } catch (error) {
      await managedWorkspaceService
        .deleteWorkspace(imported.workspaceRoot, true)
        .catch(() => undefined);
      throw error;
    }
  });

  app.patch("/api/app-state", async (request) => ({
    state: await registry.updateState(appStateBodySchema.parse(request.body)),
  }));

  app.delete("/api/projects/:id", async (request) => {
    const { id } = projectParamsSchema.parse(request.params);
    const query = removeProjectQuerySchema.parse(request.query);
    const source = (await registry.entries()).find((entry) => entry.id === id);
    if (!source) throw new Error(`Unknown project: ${id}`);
    if (source.kind === "linked") {
      if (query.mode === "delete") {
        throw new Error("Linked projects can only be unregistered; vault files are never deleted");
      }
      await watchController.stop(id);
      return { project: await registry.remove(id), workspaceDisposition: "unregistered" };
    }
    if (!query.mode) throw new Error("Managed project removal requires a keep or delete choice");
    if (query.confirmed !== "true") {
      throw new Error(`Managed workspace ${query.mode} requires explicit confirmation`);
    }
    if (query.mode === "delete") await managedWorkspaceService.readManifest(source.root);
    await watchController.stop(id);
    const project = await registry.remove(id);
    if (query.mode === "delete") {
      try {
        await managedWorkspaceService.deleteWorkspace(source.root, true);
      } catch (error) {
        await registry.add(source).catch(() => undefined);
        throw error;
      }
    }
    return { project, workspaceDisposition: query.mode === "delete" ? "deleted" : "kept" };
  });

  app.get("/api/files", async (request) => {
    const query = filesQuerySchema.parse(request.query);
    const { config } = await registry.resolve(query.project);
    const directory = resolveInside(
      config.resolvedSourceRoot,
      query.directory ?? ".",
      "Source directory",
    );
    const scan = await scanProjectDirectory(config, directory);
    return {
      projectId: query.project,
      files: scan.sources.map((source) =>
        path.relative(config.resolvedSourceRoot, source).split(path.sep).join("/"),
      ),
    };
  });

  app.post("/api/build", async (request) => {
    const body = buildBodySchema.parse(request.body);
    const { config, stateRoot } = await registry.resolve(body.projectId);
    const source = resolveInside(config.resolvedSourceRoot, body.file, "Source file");
    return {
      result: await builder.build(
        source,
        undefined,
        buildOptions({
          imagePrompt: body.imagePrompt,
          imageSeed: body.imageSeed,
          rewriteInstruction: body.rewriteInstruction,
          aiImagePrompt: body.aiImagePrompt,
          stateRoot,
        }),
      ),
    };
  });

  app.post("/api/build-directory", async (request) => {
    const body = batchBodySchema.parse(request.body);
    const { config, stateRoot } = await registry.resolve(body.projectId);
    const directory = resolveInside(config.resolvedSourceRoot, body.directory, "Source directory");
    return {
      result: await batchBuilder.buildDirectory(
        directory,
        buildOptions({
          imagePrompt: body.imagePrompt,
          imageSeed: body.imageSeed,
          rewriteInstruction: body.rewriteInstruction,
          aiImagePrompt: body.aiImagePrompt,
          stateRoot,
        }),
      ),
    };
  });

  app.get("/api/watch", async (request) => {
    const { project } = projectQuerySchema.parse(request.query);
    return { watch: watchController.status(project) };
  });

  app.post("/api/watch/start", async (request) => {
    const body = watchBodySchema.parse(request.body);
    const { config, stateRoot } = await registry.resolve(body.projectId);
    const directory = resolveInside(config.resolvedSourceRoot, body.directory, "Watch directory");
    return { watch: await watchController.start(body.projectId, directory, { stateRoot }) };
  });

  app.post("/api/watch/stop", async (request) => {
    const { projectId } = watchBodySchema.pick({ projectId: true }).parse(request.body);
    return { watch: await watchController.stop(projectId) };
  });

  async function projectJobRoots(projectId?: string) {
    const projects = projectId
      ? [await registry.resolve(projectId)]
      : await Promise.all((await registry.entries()).map((entry) => registry.resolve(entry.id)));
    return projects.map(({ source, stateRoot }) => ({
      projectId: source.id,
      stateRoot,
    }));
  }

  app.get("/api/jobs", async (request) => {
    const query = z.object({ project: z.string().optional() }).parse(request.query);
    const jobs = new Map<string, { projectId: string; manifest: unknown }>();
    for (const location of await projectJobRoots(query.project)) {
      for (const manifest of await listJobManifests(location.stateRoot)) {
        jobs.set(`${location.stateRoot}\0${manifest.id}`, {
          projectId: location.projectId,
          manifest,
        });
      }
    }
    return {
      jobs: [...jobs.values()].sort((a, b) => {
        const left = a.manifest as { updatedAt: string };
        const right = b.manifest as { updatedAt: string };
        return right.updatedAt.localeCompare(left.updatedAt);
      }),
    };
  });

  async function findJob(id: string, projectId?: string) {
    for (const location of await projectJobRoots(projectId)) {
      const store = new JobStore(location.stateRoot, id);
      try {
        return { projectId: location.projectId, store, manifest: await store.readManifest() };
      } catch {
        // Continue across registered project roots; a missing job is expected here.
      }
    }
    throw new Error(`Unknown job: ${id}`);
  }

  async function canonicalJobOutput(projectId: string, outputPathArgument: string) {
    const { config } = await registry.resolve(projectId);
    const outputPath = path.resolve(outputPathArgument);
    const [canonicalOutputRoot, canonicalOutputPath] = await Promise.all([
      realpath(config.resolvedOutputRoot),
      realpath(outputPath),
    ]);
    if (!isWithin(canonicalOutputRoot, canonicalOutputPath)) {
      throw new Error(`Job output is outside the configured output root: ${outputPath}`);
    }
    return canonicalOutputPath;
  }

  app.get("/api/jobs/:id", async (request) => {
    const { id } = jobParamsSchema.parse(request.params);
    const query = z.object({ project: z.string().optional() }).parse(request.query);
    const job = await findJob(id, query.project);
    return { projectId: job.projectId, manifest: job.manifest };
  });

  app.get("/api/jobs/:id/log", async (request, reply) => {
    const { id } = jobParamsSchema.parse(request.params);
    const query = z.object({ project: z.string().optional() }).parse(request.query);
    const job = await findJob(id, query.project);
    try {
      return { projectId: job.projectId, id, log: await readFile(job.store.logPath, "utf8") };
    } catch {
      return reply.code(404).send({ error: "LOG_NOT_FOUND", message: `No log for job ${id}` });
    }
  });

  app.get("/api/jobs/:id/output", async (request, reply) => {
    const { id } = jobParamsSchema.parse(request.params);
    const query = z.object({ project: z.string().min(1) }).parse(request.query);
    const job = await findJob(id, query.project);
    if (job.manifest.state !== "complete") {
      return reply.code(409).send({
        error: "JOB_NOT_COMPLETE",
        message: `Job ${id} is ${job.manifest.state}, not complete`,
      });
    }
    if (
      job.manifest.stages.verify.status !== "completed" ||
      job.manifest.stages.install.status !== "completed" ||
      !job.manifest.artifacts.verification ||
      !job.manifest.artifacts.outputPdf
    ) {
      return reply.code(409).send({
        error: "JOB_NOT_VERIFIED",
        message: `Job ${id} has no completed PDF verification and install evidence`,
      });
    }
    const canonicalOutputPath = await canonicalJobOutput(job.projectId, job.manifest.outputPath);
    const filename = path.basename(canonicalOutputPath);
    const contents = await readFile(canonicalOutputPath);
    if (
      createHash("sha256").update(contents).digest("hex") !==
      job.manifest.artifacts.outputPdf.sha256
    ) {
      return reply.code(409).send({
        error: "JOB_OUTPUT_CHANGED",
        message: `Verified output for job ${id} changed after completion`,
      });
    }
    return reply
      .type("application/pdf")
      .header("content-disposition", `inline; filename*=UTF-8''${encodeURIComponent(filename)}`)
      .send(contents);
  });

  app.post("/api/jobs/:id/export", async (request) => {
    const { id } = jobParamsSchema.parse(request.params);
    const body = exportBodySchema.parse(request.body);
    const job = await findJob(id, body.projectId);
    const canonicalOutputPath = await canonicalJobOutput(job.projectId, job.manifest.outputPath);
    return {
      projectId: job.projectId,
      id,
      result: await exportService.exportPdf({
        job: { ...job.manifest, outputPath: canonicalOutputPath },
        destinationPath: body.destinationPath,
        overwriteConfirmed: body.overwriteConfirmed,
      }),
    };
  });

  const clientRoot = options.clientRoot ?? fileURLToPath(new URL("../../client/", import.meta.url));
  try {
    await access(path.join(clientRoot, "index.html"));
    await app.register(fastifyStatic, { root: clientRoot });
    app.setNotFoundHandler((request, reply) => {
      if (request.url.startsWith("/api/")) {
        return reply.code(404).send({ error: "NOT_FOUND", message: "Unknown API endpoint" });
      }
      return reply.sendFile("index.html");
    });
  } catch {
    // API-only mode is useful in tests and before the Vite client has been built.
  }

  return app;
}

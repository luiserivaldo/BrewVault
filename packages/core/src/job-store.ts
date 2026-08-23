import { createHash } from "node:crypto";
import {
  appendFile,
  mkdir,
  open,
  readFile,
  readdir,
  rename,
  rm,
  stat,
  writeFile,
} from "node:fs/promises";
import type { Dirent } from "node:fs";
import os from "node:os";
import path from "node:path";
import { z } from "zod";
import { PipelineError, type PipelineErrorCode } from "./errors.js";
import {
  JOB_STAGES,
  artifactRelativePathSchema,
  artifactReferenceSchema,
  createJobManifest,
  jobManifestSchema,
  type ArtifactReference,
  type JobManifest,
  type JobStage,
} from "./job-manifest.js";

const lockSchema = z.object({
  pid: z.number().int().positive(),
  hostname: z.string(),
  createdAt: z.string().datetime(),
});

function sha256(contents: string | Buffer) {
  return createHash("sha256").update(contents).digest("hex");
}

async function atomicWrite(filePath: string, contents: string | Buffer) {
  await mkdir(path.dirname(filePath), { recursive: true });
  const temporary = `${filePath}.${process.pid}.${Date.now()}.tmp`;
  await writeFile(temporary, contents);
  await rename(temporary, filePath);
}

function isProcessAlive(pid: number) {
  try {
    process.kill(pid, 0);
    return true;
  } catch (error) {
    return !(error instanceof Error && "code" in error && error.code === "ESRCH");
  }
}

export class JobStore {
  readonly stateRoot: string;
  readonly jobRoot: string;
  readonly manifestPath: string;
  readonly logPath: string;
  private readonly lockPath: string;
  private lockHandle: Awaited<ReturnType<typeof open>> | undefined;

  constructor(stateRoot: string, jobId: string) {
    this.stateRoot = path.resolve(stateRoot);
    this.jobRoot = path.join(this.stateRoot, "jobs", jobId);
    this.manifestPath = path.join(this.jobRoot, "manifest.json");
    this.logPath = path.join(this.jobRoot, "logs/job.log");
    this.lockPath = path.join(this.jobRoot, "job.lock");
  }

  static async openOrCreate(
    stateRoot: string,
    input: Parameters<typeof createJobManifest>[0],
  ): Promise<JobStore> {
    const store = new JobStore(stateRoot, input.id);
    await mkdir(store.jobRoot, { recursive: true });
    try {
      await stat(store.manifestPath);
    } catch {
      await store.writeManifest(createJobManifest(input));
    }
    return store;
  }

  static async findResumable(
    stateRoot: string,
    sourcePath: string,
    outputPath: string,
  ): Promise<JobStore | undefined> {
    const jobsRoot = path.join(path.resolve(stateRoot), "jobs");
    let entries: Dirent[];
    try {
      entries = await readdir(jobsRoot, { withFileTypes: true });
    } catch {
      return undefined;
    }
    for (const entry of entries) {
      if (!entry.isDirectory()) continue;
      const store = new JobStore(stateRoot, entry.name);
      const manifest = await store.readManifest();
      if (
        manifest.state !== "complete" &&
        manifest.source.absolutePath === sourcePath &&
        manifest.outputPath === outputPath
      ) {
        return store;
      }
    }
    return undefined;
  }

  async readManifest(): Promise<JobManifest> {
    let parsed: unknown;
    try {
      parsed = JSON.parse(await readFile(this.manifestPath, "utf8"));
    } catch (error) {
      throw new PipelineError("INTERNAL_ERROR", `Invalid JSON in ${this.manifestPath}`, {
        component: "job-store",
        logPath: this.logPath,
        cause: error,
      });
    }
    const result = jobManifestSchema.safeParse(parsed);
    if (!result.success) {
      const issues = result.error.issues
        .map((issue) => `${issue.path.join(".") || "manifest"}: ${issue.message}`)
        .join("; ");
      throw new PipelineError("INTERNAL_ERROR", `Invalid job manifest: ${issues}`, {
        component: "job-store",
        logPath: this.logPath,
        cause: result.error,
      });
    }
    return result.data;
  }

  async writeManifest(manifest: JobManifest) {
    const validated = jobManifestSchema.parse({ ...manifest, updatedAt: new Date().toISOString() });
    await atomicWrite(this.manifestPath, `${JSON.stringify(validated, null, 2)}\n`);
  }

  async acquireLock() {
    await mkdir(this.jobRoot, { recursive: true });
    const attempt = async () => {
      this.lockHandle = await open(this.lockPath, "wx");
      await this.lockHandle.writeFile(
        `${JSON.stringify({ pid: process.pid, hostname: os.hostname(), createdAt: new Date().toISOString() })}\n`,
      );
    };
    try {
      await attempt();
    } catch (error) {
      if (!(error instanceof Error && "code" in error && error.code === "EEXIST")) throw error;
      let stale: boolean;
      try {
        const lock = lockSchema.parse(JSON.parse(await readFile(this.lockPath, "utf8")));
        stale = lock.hostname === os.hostname() && !isProcessAlive(lock.pid);
      } catch {
        stale = false;
      }
      if (stale) {
        await rm(this.lockPath);
        await attempt();
        return;
      }
      throw new PipelineError("JOB_LOCKED", `Job ${path.basename(this.jobRoot)} is locked`, {
        jobId: path.basename(this.jobRoot),
        component: "job-store",
        logPath: this.logPath,
        cause: error,
      });
    }
  }

  async releaseLock() {
    await this.lockHandle?.close();
    this.lockHandle = undefined;
    await rm(this.lockPath, { force: true });
  }

  async withLock<T>(action: () => Promise<T>): Promise<T> {
    await this.acquireLock();
    try {
      return await action();
    } finally {
      await this.releaseLock();
    }
  }

  resolveArtifact(relativePath: string) {
    artifactRelativePathSchema.parse(relativePath);
    return path.join(this.jobRoot, relativePath);
  }

  async writeArtifact(relativePath: string, contents: string | Buffer): Promise<ArtifactReference> {
    const filePath = this.resolveArtifact(relativePath);
    await atomicWrite(filePath, contents);
    const buffer = Buffer.isBuffer(contents) ? contents : Buffer.from(contents);
    return artifactReferenceSchema.parse({
      relativePath,
      sha256: sha256(buffer),
      size: buffer.length,
    });
  }

  async referenceArtifact(relativePath: string): Promise<ArtifactReference> {
    const contents = await readFile(this.resolveArtifact(relativePath));
    return artifactReferenceSchema.parse({
      relativePath,
      sha256: sha256(contents),
      size: contents.length,
    });
  }

  async recordLog(event: Record<string, unknown>) {
    await mkdir(path.dirname(this.logPath), { recursive: true });
    await appendFile(
      this.logPath,
      `${JSON.stringify({ at: new Date().toISOString(), ...event })}\n`,
    );
  }

  async assertSourceUnchanged() {
    const manifest = await this.readManifest();
    const contents = await readFile(manifest.source.absolutePath);
    if (sha256(contents) !== manifest.source.sha256) {
      throw new PipelineError(
        "SOURCE_CHANGED",
        `Source changed after job ${manifest.id} was created`,
        {
          jobId: manifest.id,
          component: "job-store",
          logPath: this.logPath,
        },
      );
    }
  }

  async runStage(
    stage: JobStage,
    failureCode: PipelineErrorCode,
    action: () => Promise<Record<string, ArtifactReference>>,
  ) {
    let manifest = await this.readManifest();
    if (manifest.stages[stage].status === "completed") return false;
    const stageIndex = JOB_STAGES.indexOf(stage);
    const incompletePredecessor = JOB_STAGES.slice(0, stageIndex).find(
      (previous) => manifest.stages[previous].status !== "completed",
    );
    if (incompletePredecessor) {
      throw new PipelineError(
        "INTERNAL_ERROR",
        `Cannot start ${stage} before ${incompletePredecessor}`,
        {
          jobId: manifest.id,
          component: "job-store",
          stage,
          logPath: this.logPath,
        },
      );
    }
    const manifestWithoutError = { ...manifest };
    delete manifestWithoutError.error;
    manifest = {
      ...manifestWithoutError,
      state: "running",
      currentStage: stage,
      stages: {
        ...manifest.stages,
        [stage]: { status: "running", startedAt: new Date().toISOString() },
      },
    };
    await this.writeManifest(manifest);
    await this.recordLog({ event: "stage.started", jobId: manifest.id, stage });
    try {
      const artifacts = await action();
      manifest = await this.readManifest();
      manifest = {
        ...manifest,
        artifacts: { ...manifest.artifacts, ...artifacts },
        stages: {
          ...manifest.stages,
          [stage]: {
            ...manifest.stages[stage],
            status: "completed",
            completedAt: new Date().toISOString(),
          },
        },
      };
      await this.writeManifest(manifest);
      await this.recordLog({ event: "stage.completed", jobId: manifest.id, stage });
      return true;
    } catch (error) {
      const wrapped =
        error instanceof PipelineError
          ? error
          : new PipelineError(failureCode, error instanceof Error ? error.message : String(error), {
              jobId: manifest.id,
              component: "build-service",
              stage,
              logPath: this.logPath,
              cause: error,
            });
      manifest = await this.readManifest();
      manifest = {
        ...manifest,
        state: "failed",
        currentStage: stage,
        error: {
          code: wrapped.code,
          message: wrapped.message,
          ...(wrapped.component ? { component: wrapped.component } : {}),
          ...(wrapped.stage ? { stage: wrapped.stage } : {}),
        },
        stages: { ...manifest.stages, [stage]: { ...manifest.stages[stage], status: "failed" } },
      };
      await this.writeManifest(manifest);
      await this.recordLog({
        event: "stage.failed",
        jobId: manifest.id,
        stage,
        error: wrapped.toJSON(),
      });
      throw wrapped;
    }
  }

  async markComplete() {
    const manifest = await this.readManifest();
    if (JOB_STAGES.some((stage) => manifest.stages[stage].status !== "completed")) {
      throw new PipelineError("INTERNAL_ERROR", "Cannot complete a job with unfinished stages", {
        jobId: manifest.id,
        component: "job-store",
        logPath: this.logPath,
      });
    }
    const finished = { ...manifest };
    delete finished.currentStage;
    delete finished.error;
    await this.writeManifest({ ...finished, state: "complete" });
    await this.recordLog({ event: "job.completed", jobId: manifest.id });
  }
}

export async function listJobManifests(stateRoot: string) {
  const jobsRoot = path.join(path.resolve(stateRoot), "jobs");
  let entries: Dirent[];
  try {
    entries = await readdir(jobsRoot, { withFileTypes: true });
  } catch {
    return [];
  }
  const manifests = await Promise.all(
    entries
      .filter((entry) => entry.isDirectory())
      .map((entry) => new JobStore(stateRoot, entry.name).readManifest()),
  );
  return manifests.sort((left, right) => right.updatedAt.localeCompare(left.updatedAt));
}

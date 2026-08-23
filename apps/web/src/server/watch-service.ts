import { watch, type FSWatcher } from "node:fs";
import path from "node:path";
import type { BatchBuildOptions, BatchResult } from "@homebrew-pipeline/core";

export interface WatchBatchBuilder {
  buildDirectory(directory: string, options?: BatchBuildOptions): Promise<BatchResult>;
}

export interface FolderWatchStatus {
  projectId: string;
  directory: string;
  active: boolean;
  building: boolean;
  lastEventAt?: string;
  lastBuildAt?: string;
  lastError?: string;
  counts?: BatchResult["counts"];
}

export interface FolderWatchController {
  start(
    projectId: string,
    directory: string,
    options?: BatchBuildOptions,
  ): Promise<FolderWatchStatus>;
  stop(projectId: string): Promise<FolderWatchStatus>;
  status(projectId: string): FolderWatchStatus;
  stopAll(): Promise<void>;
}

interface WatchHandle {
  close(): void;
}

type WatchFactory = (
  directory: string,
  listener: (event: string, filename: string | Buffer | null) => void,
) => WatchHandle;

interface ActiveWatch {
  status: FolderWatchStatus;
  watcher: WatchHandle;
  timer: ReturnType<typeof setTimeout> | undefined;
  pending: boolean;
  generation: number;
  buildOptions: BatchBuildOptions;
}

export class FolderWatchService implements FolderWatchController {
  private readonly watches = new Map<string, ActiveWatch>();
  private generation = 0;

  constructor(
    private readonly builder: WatchBatchBuilder,
    private readonly options: {
      debounceMs?: number;
      watchFactory?: WatchFactory;
    } = {},
  ) {}

  async start(projectId: string, directory: string, buildOptions: BatchBuildOptions = {}) {
    await this.stop(projectId);
    const status: FolderWatchStatus = {
      projectId,
      directory,
      active: true,
      building: false,
    };
    const generation = ++this.generation;
    const listener = (_event: string, filename: string | Buffer | null) => {
      const name = filename?.toString();
      if (name && path.extname(name).toLowerCase() !== ".md") return;
      this.schedule(projectId, generation);
    };
    const watcher = (this.options.watchFactory ?? defaultWatchFactory)(directory, listener);
    this.watches.set(projectId, {
      status,
      watcher,
      timer: undefined,
      pending: false,
      generation,
      buildOptions,
    });
    return { ...status };
  }

  async stop(projectId: string) {
    const active = this.watches.get(projectId);
    if (!active) {
      return { projectId, directory: "", active: false, building: false };
    }
    if (active.timer) clearTimeout(active.timer);
    active.watcher.close();
    active.status.active = false;
    active.pending = false;
    this.watches.delete(projectId);
    return { ...active.status };
  }

  status(projectId: string) {
    const active = this.watches.get(projectId);
    return active
      ? { ...active.status }
      : { projectId, directory: "", active: false, building: false };
  }

  async stopAll() {
    await Promise.all([...this.watches.keys()].map((projectId) => this.stop(projectId)));
  }

  private schedule(projectId: string, generation: number) {
    const active = this.watches.get(projectId);
    if (!active || active.generation !== generation) return;
    active.status.lastEventAt = new Date().toISOString();
    if (active.status.building) {
      active.pending = true;
      return;
    }
    if (active.timer) clearTimeout(active.timer);
    active.timer = setTimeout(
      () => void this.build(projectId, generation),
      this.options.debounceMs ?? 750,
    );
  }

  private async build(projectId: string, generation: number) {
    const active = this.watches.get(projectId);
    if (!active || active.generation !== generation) return;
    active.timer = undefined;
    active.status.building = true;
    delete active.status.lastError;
    try {
      const result = Object.keys(active.buildOptions).length
        ? await this.builder.buildDirectory(active.status.directory, active.buildOptions)
        : await this.builder.buildDirectory(active.status.directory);
      active.status.counts = result.counts;
      active.status.lastBuildAt = new Date().toISOString();
    } catch (error) {
      active.status.lastError = error instanceof Error ? error.message : String(error);
      active.status.lastBuildAt = new Date().toISOString();
    } finally {
      active.status.building = false;
      if (active.pending) {
        active.pending = false;
        this.schedule(projectId, generation);
      }
    }
  }
}

function defaultWatchFactory(
  directory: string,
  listener: (event: string, filename: string | Buffer | null) => void,
): FSWatcher {
  return watch(directory, { recursive: true }, listener);
}

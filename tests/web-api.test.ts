import { mkdir, mkdtemp, readFile, writeFile } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { JobStore, ProjectRegistry } from "@homebrew-pipeline/core";
import { afterEach, describe, expect, it, vi } from "vitest";
import { createWebApp } from "../apps/web/src/server/app.js";
import type { FolderWatchController } from "../apps/web/src/server/watch-service.js";
import { WEB_HOST } from "../apps/web/src/server/index.js";

const previousStateRoot = process.env.PIPELINE_STATE_ROOT;
afterEach(() => {
  if (previousStateRoot === undefined) delete process.env.PIPELINE_STATE_ROOT;
  else process.env.PIPELINE_STATE_ROOT = previousStateRoot;
});

async function fixture() {
  const root = await mkdtemp(path.join(os.tmpdir(), "pipeline-web-api-"));
  const projectRoot = path.join(root, "project");
  await mkdir(path.join(projectRoot, ".homebrew-pipeline"), { recursive: true });
  await writeFile(
    path.join(projectRoot, ".homebrew-pipeline/config.json"),
    `${JSON.stringify({
      version: 1,
      sourceRoot: ".",
      outputRoot: "./PDF",
      assetRoots: [],
      include: ["**/*.md"],
      exclude: [".homebrew-pipeline/**", "PDF/**"],
      markdown: { obsidian: true },
      render: { paper: "letter", autoPaginate: false },
      images: { provider: "manual" },
    })}\n`,
  );
  await mkdir(path.join(projectRoot, "Notes"));
  await writeFile(path.join(projectRoot, "Notes/Guide.md"), "# Guide\n");
  const registry = new ProjectRegistry(path.join(root, "sources.json"));
  await registry.add({ id: "fixture", root: projectRoot, readOnly: true });
  return { root, projectRoot, registry };
}

describe("M7 local web API", () => {
  it("keeps the packaged server entrypoint aligned with TypeScript output", async () => {
    const packageJson = JSON.parse(await readFile("apps/web/package.json", "utf8")) as {
      scripts: { start: string };
    };
    expect(packageJson.scripts.start).toBe("node dist/server/server/index.js");
  });

  it("keeps the production bind on loopback and exposes projects/files/health", async () => {
    const { registry } = await fixture();
    const app = await createWebApp({ registry });
    expect(WEB_HOST).toBe("127.0.0.1");
    expect((await app.inject({ url: "/api/health" })).json()).toMatchObject({
      status: "ok",
      bind: "127.0.0.1",
      projects: { registered: 1, ready: 1 },
    });
    expect((await app.inject({ url: "/api/projects" })).json().projects[0]).toMatchObject({
      id: "fixture",
      configured: true,
    });
    expect((await app.inject({ url: "/api/files?project=fixture" })).json().files).toEqual([
      "Notes/Guide.md",
    ]);
    await app.close();
  });

  it("delegates build actions to injected core services and rejects traversal", async () => {
    const { projectRoot, registry } = await fixture();
    const build = vi.fn(async () => ({
      jobId: "a".repeat(24),
      sourcePath: path.join(projectRoot, "Notes/Guide.md"),
      outputPath: path.join(projectRoot, "PDF/Notes/Guide.pdf"),
      stateRoot: path.join(projectRoot, ".homebrew-pipeline"),
      verification: {
        valid: true,
        pageCount: 1,
        widthPoints: 612,
        heightPoints: 792,
        text: "Guide",
        errors: [],
      },
    }));
    const buildDirectory = vi.fn(async () => ({
      files: [],
      counts: { unchanged: 0, rebuilt: 0, failed: 0 },
    }));
    const app = await createWebApp({
      registry,
      builder: { build },
      batchBuilder: { buildDirectory },
    });

    const single = await app.inject({
      method: "POST",
      url: "/api/build",
      payload: { projectId: "fixture", file: "Notes/Guide.md", imageSeed: 42 },
    });
    expect(single.statusCode).toBe(200);
    expect(build).toHaveBeenCalledWith(path.join(projectRoot, "Notes/Guide.md"), undefined, {
      imageSeed: 42,
    });

    const batch = await app.inject({
      method: "POST",
      url: "/api/build-directory",
      payload: { projectId: "fixture", directory: "Notes" },
    });
    expect(batch.statusCode).toBe(200);
    expect(buildDirectory).toHaveBeenCalledWith(path.join(projectRoot, "Notes"), {});

    const traversal = await app.inject({
      method: "POST",
      url: "/api/build",
      payload: { projectId: "fixture", file: "../../outside.md" },
    });
    expect(traversal.statusCode).toBe(400);
    expect(traversal.json().message).toContain("escapes the project");
    await app.close();
  });

  it("serves durable manifests and JSONL logs from JobStore", async () => {
    const { root, projectRoot, registry } = await fixture();
    const stateRoot = path.join(root, "state");
    process.env.PIPELINE_STATE_ROOT = stateRoot;
    const id = "b".repeat(24);
    const store = await JobStore.openOrCreate(stateRoot, {
      id,
      sourcePath: path.join(projectRoot, "Notes/Guide.md"),
      sourceDisplayPath: "Notes/Guide.md",
      sourceSha256: "c".repeat(64),
      outputPath: path.join(projectRoot, "PDF/Notes/Guide.pdf"),
    });
    await store.recordLog({ event: "test.event", jobId: id });
    const app = await createWebApp({ registry });
    const jobs = (await app.inject({ url: "/api/jobs?project=fixture" })).json().jobs;
    expect(jobs[0].manifest.id).toBe(id);
    const detail = await app.inject({ url: `/api/jobs/${id}?project=fixture` });
    expect(detail.json().manifest.source.path).toBe("Notes/Guide.md");
    const log = await app.inject({ url: `/api/jobs/${id}/log?project=fixture` });
    expect(log.json().log).toContain("test.event");
    expect(await readFile(store.logPath, "utf8")).toBe(log.json().log);
    await app.close();
  });

  it("resolves and controls a project-scoped folder watch", async () => {
    const { projectRoot, registry } = await fixture();
    const start = vi.fn(async (projectId: string, directory: string) => ({
      projectId,
      directory,
      active: true,
      building: false,
    }));
    const stop = vi.fn(async (projectId: string) => ({
      projectId,
      directory: "",
      active: false,
      building: false,
    }));
    const stopAll = vi.fn(async () => undefined);
    const watchController: FolderWatchController = {
      start,
      stop,
      stopAll,
      status: (projectId) => ({
        projectId,
        directory: path.join(projectRoot, "Notes"),
        active: true,
        building: false,
      }),
    };
    const app = await createWebApp({ registry, watchController });

    const started = await app.inject({
      method: "POST",
      url: "/api/watch/start",
      payload: { projectId: "fixture", directory: "Notes" },
    });
    expect(started.statusCode).toBe(200);
    expect(start).toHaveBeenCalledWith("fixture", path.join(projectRoot, "Notes"));
    expect((await app.inject({ url: "/api/watch?project=fixture" })).json().watch.active).toBe(
      true,
    );
    expect(
      (
        await app.inject({
          method: "POST",
          url: "/api/watch/start",
          payload: { projectId: "fixture", directory: "../../outside" },
        })
      ).statusCode,
    ).toBe(400);
    await app.inject({
      method: "POST",
      url: "/api/watch/stop",
      payload: { projectId: "fixture" },
    });
    expect(stop).toHaveBeenCalledWith("fixture");
    await app.close();
    expect(stopAll).toHaveBeenCalledOnce();
  });
});

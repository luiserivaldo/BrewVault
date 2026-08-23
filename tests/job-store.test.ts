import { createHash } from "node:crypto";
import { mkdtemp, readFile, writeFile } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { JobStore, PipelineError } from "../packages/core/src/index.js";

function hash(contents: string) {
  return createHash("sha256").update(contents).digest("hex");
}

async function fixture() {
  const root = await mkdtemp(path.join(os.tmpdir(), "pipeline-job-"));
  const sourcePath = path.join(root, "source.md");
  const source = "# Durable job\n";
  await writeFile(sourcePath, source);
  const store = await JobStore.openOrCreate(path.join(root, "state"), {
    id: "0123456789abcdef01234567",
    sourcePath,
    sourceDisplayPath: "source.md",
    sourceSha256: hash(source),
    outputPath: path.join(root, "output.pdf"),
  });
  return { root, sourcePath, store };
}

describe("durable job store", () => {
  it("enforces one exclusive writer", async () => {
    const { root, store } = await fixture();
    const contender = new JobStore(path.join(root, "state"), "0123456789abcdef01234567");
    await store.acquireLock();
    try {
      await expect(contender.acquireLock()).rejects.toMatchObject<Partial<PipelineError>>({
        code: "JOB_LOCKED",
      });
    } finally {
      await store.releaseLock();
    }
  });

  it("reports the exact invalid manifest field", async () => {
    const { store } = await fixture();
    const manifest = JSON.parse(await readFile(store.manifestPath, "utf8")) as {
      source: { sha256: string };
    };
    manifest.source.sha256 = "broken";
    await writeFile(store.manifestPath, JSON.stringify(manifest));
    await expect(store.readManifest()).rejects.toThrow("source.sha256");
  });

  it("re-runs an interrupted stage and rejects source drift", async () => {
    const { sourcePath, store } = await fixture();
    const manifest = await store.readManifest();
    await store.writeManifest({
      ...manifest,
      state: "running",
      currentStage: "snapshot",
      stages: {
        ...manifest.stages,
        snapshot: { status: "running", startedAt: new Date().toISOString() },
      },
    });
    let executions = 0;
    await store.runStage("snapshot", "SOURCE_NOT_FOUND", async () => {
      executions += 1;
      return { source: await store.writeArtifact("input/source.md", "# Durable job\n") };
    });
    expect(executions).toBe(1);
    expect((await store.readManifest()).stages.snapshot.status).toBe("completed");

    await writeFile(sourcePath, "# Changed\n");
    await expect(store.assertSourceUnchanged()).rejects.toMatchObject<Partial<PipelineError>>({
      code: "SOURCE_CHANGED",
    });
  });
});

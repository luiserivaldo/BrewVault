import { access, mkdir, mkdtemp, readFile, stat, writeFile } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { JobStore, ProjectRegistry } from "@homebrew-pipeline/core";
import { describe, expect, it } from "vitest";
import { createWebApp } from "../apps/web/src/server/app.js";

async function sourceFixture(root: string) {
  const sourceRoot = path.join(root, "source");
  await mkdir(sourceRoot);
  const sourcePath = path.join(sourceRoot, "Selected.md");
  await writeFile(sourcePath, "# Selected\n\n![Image](image.png)\n");
  await writeFile(path.join(sourceRoot, "Sibling.md"), "# Sibling\n");
  await writeFile(path.join(sourceRoot, "image.png"), Buffer.from("89504e470d0a1a0a", "hex"));
  return sourcePath;
}

async function markVerifiedJob(
  registry: ProjectRegistry,
  projectId: string,
  sourceFile: string,
  outputPath: string,
) {
  const { stateRoot } = await registry.resolve(projectId);
  const id = "c".repeat(24);
  const store = await JobStore.openOrCreate(stateRoot, {
    id,
    sourcePath: sourceFile,
    sourceDisplayPath: path.basename(sourceFile),
    sourceSha256: "a".repeat(64),
    outputPath,
  });
  const verification = await store.writeArtifact("verification/result.json", "{}\n");
  const outputPdf = await store.writeArtifact("candidate/candidate.pdf", "%PDF-managed");
  const manifest = await store.readManifest();
  const timestamp = new Date().toISOString();
  await store.writeManifest({
    ...manifest,
    state: "complete",
    stages: Object.fromEntries(
      Object.keys(manifest.stages).map((stage) => [
        stage,
        { status: "completed", startedAt: timestamp, completedAt: timestamp },
      ]),
    ) as typeof manifest.stages,
    artifacts: { verification, outputPdf },
  });
  return id;
}

describe("M10b managed workspace API", () => {
  it("imports one file and supports explicit keep and delete removal choices", async () => {
    const root = await mkdtemp(path.join(os.tmpdir(), "brewvault-m10b-api-"));
    const sourcePath = await sourceFixture(root);
    const appDataRoot = path.join(root, "app-data");
    const registry = new ProjectRegistry(path.join(root, "sources.json"), appDataRoot);
    const app = await createWebApp({ registry });

    const imported = await app.inject({
      method: "POST",
      url: "/api/workspaces/import-file",
      payload: { sourcePath, id: "managed-keep", displayName: "Managed Keep" },
    });
    expect(imported.statusCode).toBe(201);
    expect(imported.json().project).toMatchObject({
      id: "managed-keep",
      kind: "managed",
      displayName: "Managed Keep",
    });
    const keptRoot = imported.json().workspace.workspaceRoot as string;
    expect((await app.inject({ url: "/api/files?project=managed-keep" })).json().files).toEqual([
      "Selected.md",
    ]);
    expect(
      (await app.inject({ method: "DELETE", url: "/api/projects/managed-keep" })).statusCode,
    ).toBe(400);
    const kept = await app.inject({
      method: "DELETE",
      url: "/api/projects/managed-keep?mode=keep&confirmed=true",
    });
    expect(kept.json().workspaceDisposition).toBe("kept");
    expect((await stat(keptRoot)).isDirectory()).toBe(true);

    const importedDelete = await app.inject({
      method: "POST",
      url: "/api/workspaces/import-file",
      payload: { sourcePath, id: "managed-delete" },
    });
    const deletedRoot = importedDelete.json().workspace.workspaceRoot as string;
    expect(
      (
        await app.inject({
          method: "DELETE",
          url: "/api/projects/managed-delete?mode=delete&confirmed=false",
        })
      ).statusCode,
    ).toBe(400);
    const deleted = await app.inject({
      method: "DELETE",
      url: "/api/projects/managed-delete?mode=delete&confirmed=true",
    });
    expect(deleted.json().workspaceDisposition).toBe("deleted");
    await expect(access(deletedRoot)).rejects.toThrow();
    expect(await readFile(sourcePath, "utf8")).toContain("# Selected");
    await app.close();
  });

  it("exports a completed verified managed PDF without implicit overwrite", async () => {
    const root = await mkdtemp(path.join(os.tmpdir(), "brewvault-m10b-export-api-"));
    const sourcePath = await sourceFixture(root);
    const registry = new ProjectRegistry(
      path.join(root, "sources.json"),
      path.join(root, "app-data"),
    );
    const app = await createWebApp({ registry });
    const imported = await app.inject({
      method: "POST",
      url: "/api/workspaces/import-file",
      payload: { sourcePath, id: "managed-export" },
    });
    const workspaceRoot = imported.json().workspace.workspaceRoot as string;
    const managedSource = imported.json().workspace.sourceFile as string;
    const outputPath = path.join(workspaceRoot, "PDF/Selected.pdf");
    await writeFile(outputPath, "%PDF-managed");
    const id = await markVerifiedJob(registry, "managed-export", managedSource, outputPath);
    const destinationPath = path.join(root, "exported/Selected.pdf");
    await mkdir(path.dirname(destinationPath));
    await writeFile(destinationPath, "existing");

    const first = await app.inject({
      method: "POST",
      url: `/api/jobs/${id}/export`,
      payload: { projectId: "managed-export", destinationPath, overwriteConfirmed: false },
    });
    expect(first.json().result.status).toBe("confirmation-required");
    expect(await readFile(destinationPath, "utf8")).toBe("existing");

    const confirmed = await app.inject({
      method: "POST",
      url: `/api/jobs/${id}/export`,
      payload: { projectId: "managed-export", destinationPath, overwriteConfirmed: true },
    });
    expect(confirmed.json().result).toMatchObject({ status: "exported", destinationPath });
    expect(await readFile(destinationPath, "utf8")).toBe("%PDF-managed");
    await app.close();
  });
});

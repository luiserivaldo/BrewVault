import { access, mkdir, mkdtemp, readFile, symlink, writeFile } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { ExportService, JobStore } from "../packages/core/src/index.js";

async function completedJob(root: string, state: "complete" | "running" = "complete") {
  const outputPath = path.join(root, "PDF/Guide.pdf");
  await mkdir(path.dirname(outputPath), { recursive: true });
  await writeFile(outputPath, "%PDF-verified");
  const store = await JobStore.openOrCreate(path.join(root, "state"), {
    id: "f".repeat(24),
    sourcePath: path.join(root, "Guide.md"),
    sourceDisplayPath: "Guide.md",
    sourceSha256: "e".repeat(64),
    outputPath,
  });
  const verification = await store.writeArtifact("verification/result.json", "{}\n");
  const outputPdf = await store.writeArtifact("candidate/candidate.pdf", "%PDF-verified");
  const manifest = await store.readManifest();
  const timestamp = new Date().toISOString();
  await store.writeManifest({
    ...manifest,
    state,
    stages: Object.fromEntries(
      Object.keys(manifest.stages).map((stage) => [
        stage,
        { status: "completed", startedAt: timestamp, completedAt: timestamp },
      ]),
    ) as typeof manifest.stages,
    artifacts: { verification, outputPdf },
  });
  return store.readManifest();
}

describe("ExportService", () => {
  it("requires a completed verified job and a second confirmation before overwrite", async () => {
    const root = await mkdtemp(path.join(os.tmpdir(), "brewvault-export-"));
    const service = new ExportService();
    const unverified = await completedJob(root, "running");
    await expect(
      service.exportPdf({
        job: unverified,
        destinationPath: path.join(root, "Exports/Guide.pdf"),
        overwriteConfirmed: false,
      }),
    ).rejects.toThrow("completed verification");

    const verified = await completedJob(root);
    const destinationPath = path.join(root, "Exports/Guide.pdf");
    await mkdir(path.dirname(destinationPath));
    await writeFile(destinationPath, "existing");
    expect(
      await service.exportPdf({ job: verified, destinationPath, overwriteConfirmed: false }),
    ).toEqual({ status: "confirmation-required", destinationPath });
    expect(await readFile(destinationPath, "utf8")).toBe("existing");

    const result = await service.exportPdf({
      job: verified,
      destinationPath,
      overwriteConfirmed: true,
    });
    expect(result).toMatchObject({ status: "exported", destinationPath, size: 13 });
    expect(await readFile(destinationPath, "utf8")).toBe("%PDF-verified");
  });

  it("refuses to overwrite a symbolic link", async () => {
    const root = await mkdtemp(path.join(os.tmpdir(), "brewvault-export-link-"));
    const verified = await completedJob(root);
    const outside = path.join(root, "outside.pdf");
    const destinationPath = path.join(root, "linked.pdf");
    await writeFile(outside, "outside");
    await symlink(outside, destinationPath);

    await expect(
      new ExportService().exportPdf({
        job: verified,
        destinationPath,
        overwriteConfirmed: true,
      }),
    ).rejects.toThrow("symbolic link");
    expect(await readFile(outside, "utf8")).toBe("outside");
  });

  it("refuses to export an output whose digest changed after verification", async () => {
    const root = await mkdtemp(path.join(os.tmpdir(), "brewvault-export-tamper-"));
    const verified = await completedJob(root);
    const destinationPath = path.join(root, "Exports/Guide.pdf");
    await writeFile(verified.outputPath, "%PDF-changed");

    await expect(
      new ExportService().exportPdf({
        job: verified,
        destinationPath,
        overwriteConfirmed: false,
      }),
    ).rejects.toThrow("changed after job");
    await expect(access(destinationPath)).rejects.toThrow();
  });
});

import { mkdir, mkdtemp, readFile, writeFile } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import {
  BatchBuildService,
  BuildService,
  ProjectRegistry,
  listJobManifests,
} from "@homebrew-pipeline/core";
import { afterEach, describe, expect, it } from "vitest";
import { createWebApp } from "../../apps/web/src/server/app.js";

const previousStateRoot = process.env.PIPELINE_STATE_ROOT;
afterEach(() => {
  if (previousStateRoot === undefined) delete process.env.PIPELINE_STATE_ROOT;
  else process.env.PIPELINE_STATE_ROOT = previousStateRoot;
});

describe("M7 web/CLI service parity", () => {
  it("uses the same batch service and leaves the same manifest/job layout", async () => {
    const root = await mkdtemp(path.join(os.tmpdir(), "pipeline-web-parity-"));
    const projectRoot = path.join(root, "project");
    const stateRoot = path.join(root, "state");
    process.env.PIPELINE_STATE_ROOT = stateRoot;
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
    await writeFile(path.join(projectRoot, "Guide.md"), "# Web parity\n\nOne service path.\n");

    const service = new BuildService({
      renderer: { render: async (markdown) => `<html><body>${markdown}</body></html>` },
      exporter: {
        export: async ({ outputPath }) => void (await writeFile(outputPath, "%PDF-fake\n")),
      },
      verifier: {
        verify: async () => ({
          valid: true,
          pageCount: 1,
          widthPoints: 612,
          heightPoints: 792,
          text: "Web parity",
          errors: [],
        }),
      },
    });
    const sharedBatchService = new BatchBuildService(service);
    const registry = new ProjectRegistry(path.join(root, "sources.json"));
    await registry.add({ id: "parity", root: projectRoot, readOnly: true });
    const app = await createWebApp({ registry, batchBuilder: sharedBatchService });

    const response = await app.inject({
      method: "POST",
      url: "/api/build-directory",
      payload: { projectId: "parity", directory: "." },
    });
    expect(response.statusCode, response.body).toBe(200);
    expect(response.json().result.counts).toEqual({ unchanged: 0, rebuilt: 1, failed: 0 });
    const [manifest] = await listJobManifests(stateRoot);
    expect(manifest?.state).toBe("complete");
    const manifestPath = path.join(stateRoot, "jobs", manifest!.id, "manifest.json");
    const afterWeb = await readFile(manifestPath, "utf8");

    const directResult = await sharedBatchService.buildDirectory(projectRoot);
    expect(directResult.counts).toEqual({ unchanged: 1, rebuilt: 0, failed: 0 });
    expect(await readFile(manifestPath, "utf8")).toBe(afterWeb);
    expect(Object.keys(manifest!.artifacts).sort()).toEqual([
      "candidateHtml",
      "candidateMarkdown",
      "candidatePdf",
      "normalizedDocument",
      "outputPdf",
      "resolvedDocument",
      "source",
      "verification",
    ]);
    await app.close();
  });
});

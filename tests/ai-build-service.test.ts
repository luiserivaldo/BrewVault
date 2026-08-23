import { access, mkdir, mkdtemp, readFile, writeFile } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import type { TextTransformProvider } from "@homebrew-pipeline/ai";
import { BuildService, JobStore, PipelineError } from "@homebrew-pipeline/core";
import { describe, expect, it, vi } from "vitest";

async function project(sourceName: string) {
  const root = await mkdtemp(path.join(os.tmpdir(), "pipeline-ai-build-"));
  await mkdir(path.join(root, ".homebrew-pipeline"));
  await writeFile(
    path.join(root, ".homebrew-pipeline/config.json"),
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
      ai: { provider: "none" },
    })}\n`,
  );
  const sourcePath = path.join(root, sourceName);
  await writeFile(sourcePath, "# Alchemist\n\nOriginal rules prose.\n");
  return { root, sourcePath };
}

function service(provider: TextTransformProvider) {
  return new BuildService({
    textTransformProvider: provider,
    renderer: { render: async (markdown) => `<html>${markdown}</html>` },
    exporter: { export: async ({ outputPath }) => void (await writeFile(outputPath, "%PDF\n")) },
    verifier: {
      verify: async () => ({
        valid: true,
        pageCount: 1,
        widthPoints: 612,
        heightPoints: 792,
        text: "Alchemist",
        errors: [],
      }),
    },
  });
}

describe("explicit per-job AI enablement", () => {
  it("does not call an available provider when AI options are absent", async () => {
    const fixture = await project("Disabled.md");
    const transform = vi.fn<TextTransformProvider["transform"]>();
    const result = await service({ transform }).build(fixture.sourcePath);
    expect(transform).not.toHaveBeenCalled();
    const manifest = await new JobStore(result.stateRoot, result.jobId).readManifest();
    expect(manifest.options.rewriteProvider).toBe("none");
  });

  it("writes only schema-validated rewrite output to the resolved IR", async () => {
    const fixture = await project("Enabled.md");
    const transform = vi.fn<TextTransformProvider["transform"]>(async (request) => {
      expect(Object.keys(request).sort()).toEqual([
        "instruction",
        "maxOutputTokens",
        "task",
        "text",
      ]);
      return { task: "rewrite", text: "Rewritten rules prose.", notes: ["bounded"] };
    });
    const result = await service({ transform }).build(fixture.sourcePath, undefined, {
      rewriteInstruction: "Clarify without changing mechanics",
    });
    expect(transform).toHaveBeenCalledTimes(1);
    const store = new JobStore(result.stateRoot, result.jobId);
    const manifest = await store.readManifest();
    expect(manifest.options.rewriteProvider).toBe("json-http");
    const resolved = await readFile(
      store.resolveArtifact(manifest.artifacts.resolvedDocument!.relativePath),
      "utf8",
    );
    expect(resolved).toContain("Rewritten rules prose.");
    expect(resolved).not.toContain("Original rules prose.");
    expect(manifest.artifacts.aiTransforms).toBeDefined();
  });

  it("rejects malformed output before a transformed IR artifact is written", async () => {
    const fixture = await project("Malformed.md");
    let failure: PipelineError | undefined;
    try {
      await service({ transform: async () => ({ arbitrary: "invalid" }) }).build(
        fixture.sourcePath,
        undefined,
        { rewriteInstruction: "Clarify" },
      );
    } catch (error) {
      failure = error as PipelineError;
    }
    expect(failure).toMatchObject({ code: "AI_INVALID_RESPONSE", stage: "assets" });
    const store = new JobStore(path.join(fixture.root, ".homebrew-pipeline"), failure!.jobId!);
    await expect(access(store.resolveArtifact("document/resolved.json"))).rejects.toMatchObject({
      code: "ENOENT",
    });
    expect((await store.readManifest()).artifacts.resolvedDocument).toBeUndefined();
  });
});

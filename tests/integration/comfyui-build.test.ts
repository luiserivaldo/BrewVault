import { createServer } from "node:http";
import { mkdir, mkdtemp, readFile, writeFile } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { describe, expect, it, vi } from "vitest";
import { BuildService, JobStore, PipelineError } from "../../packages/core/src/index.js";

describe("ComfyUI build-service wiring", () => {
  it("routes configured image nodes through ComfyUI and records its taxonomy", async () => {
    const root = await mkdtemp(path.join(os.tmpdir(), "pipeline-comfy-build-"));
    await mkdir(path.join(root, ".homebrew-pipeline"));
    await writeFile(path.join(root, "source.md"), "# Generated Bestiary\n\n![[generated.png]]\n");
    await writeFile(
      path.join(root, "workflow.json"),
      JSON.stringify({
        "1": { class_type: "CLIPTextEncode", inputs: { text: "" } },
        "2": { class_type: "KSampler", inputs: { seed: 0 } },
        "3": { class_type: "SaveImage", inputs: { filename_prefix: "" } },
      }),
    );
    let submissions = 0;
    let submittedPrompt = "";
    const server = createServer(async (request, response) => {
      const url = new URL(request.url ?? "/", "http://127.0.0.1");
      if (url.pathname === "/system_stats") {
        response.writeHead(200, { "content-type": "application/json" }).end("{}");
      } else if (url.pathname === "/prompt") {
        submissions += 1;
        const chunks: Buffer[] = [];
        for await (const chunk of request) {
          chunks.push(Buffer.from(chunk));
        }
        const body = JSON.parse(Buffer.concat(chunks).toString("utf8")) as {
          prompt: Record<string, { inputs: { text?: string } }>;
        };
        submittedPrompt = body.prompt["1"]?.inputs.text ?? "";
        response
          .writeHead(200, { "content-type": "application/json" })
          .end(JSON.stringify({ prompt_id: "build-prompt" }));
      } else if (url.pathname === "/history/build-prompt") {
        response.writeHead(200, { "content-type": "application/json" }).end(
          JSON.stringify({
            "build-prompt": {
              outputs: {
                "3": {
                  images: [{ filename: "owl.png", subfolder: "", type: "output" }],
                },
              },
            },
          }),
        );
      } else if (url.pathname === "/view") {
        response.writeHead(200, { "content-type": "image/png" });
        response.end(Buffer.from("89504e470d0a1a0a", "hex"));
      } else {
        response.writeHead(404).end();
      }
    });
    await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
    const address = server.address();
    if (!address || typeof address === "string") throw new Error("Mock server did not bind");
    await writeFile(
      path.join(root, ".homebrew-pipeline/config.json"),
      JSON.stringify({
        version: 1,
        sourceRoot: ".",
        outputRoot: "./PDF",
        assetRoots: [],
        include: ["**/*.md"],
        exclude: [".homebrew-pipeline/**", "PDF/**"],
        markdown: { obsidian: true },
        render: { paper: "letter", autoPaginate: false },
        images: {
          provider: "comfyui",
          url: `http://127.0.0.1:${address.port}`,
          workflow: "workflow.json",
          timeoutSeconds: 5,
          pollIntervalMs: 5,
          nodes: { prompt: "1", seed: "2", filenamePrefix: "3" },
        },
      }),
    );
    const transform = vi.fn(async () => ({
      task: "image_prompt" as const,
      prompt: "an AI-authored owlbear illuminated manuscript",
      negativePrompt: "letters",
      notes: [],
    }));
    const service = new BuildService({
      textTransformProvider: { transform },
      renderer: { render: async (markdown) => `<html>${markdown}</html>` },
      exporter: {
        export: async ({ outputPath }) => writeFile(outputPath, "%PDF-1.4 fake\n"),
      },
      verifier: {
        verify: async () => ({
          valid: true,
          pageCount: 1,
          widthPoints: 612,
          heightPoints: 792,
          text: "Generated Bestiary",
          errors: [],
        }),
      },
    });
    try {
      const sourcePath = path.join(root, "source.md");
      const outputPath = path.join(root, "PDF/result.pdf");
      const result = await service.build(sourcePath, outputPath, {
        aiImagePrompt: true,
        imageSeed: 42,
      });
      expect(submissions).toBe(1);
      expect(transform).toHaveBeenCalledTimes(1);
      expect(transform.mock.calls[0]?.[0]).toMatchObject({
        task: "image_prompt",
        requirements: { orientation: "portrait", noText: true },
      });
      expect(submittedPrompt).toBe("an AI-authored owlbear illuminated manuscript");
      const store = new JobStore(result.stateRoot, result.jobId);
      const manifest = await store.readManifest();
      expect(manifest.options.imageProvider).toBe("comfyui");
      const resolved = JSON.parse(
        await readFile(store.resolveArtifact("document/resolved.json"), "utf8"),
      ) as { children: Array<{ resolvedPath?: string }> };
      expect(resolved.children.find((node) => node.resolvedPath)?.resolvedPath).toMatch(
        /^\/pipeline-assets\//,
      );

      await writeFile(path.join(root, "source.md"), "# Missing Prompt\n\n![[other.png]]\n");
      await expect(
        service.build(sourcePath, path.join(root, "PDF/missing-prompt.pdf")),
      ).rejects.toMatchObject<Partial<PipelineError>>({ code: "COMFYUI_INVALID_WORKFLOW" });
    } finally {
      await new Promise<void>((resolve, reject) =>
        server.close((error) => (error ? reject(error) : resolve())),
      );
    }
  }, 30_000);
});

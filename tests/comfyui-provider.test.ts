import { mkdtemp, readFile, readdir, writeFile } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { describe, expect, it } from "vitest";
import {
  ComfyUiImageProvider,
  ComfyUiProviderError,
  comfyUiConfigSchema,
  mutateComfyUiWorkflow,
} from "../packages/images/src/index.js";

const workflow = {
  "1": { class_type: "CLIPTextEncode", inputs: { text: "old prompt" } },
  "2": { class_type: "KSampler", inputs: { seed: 1 } },
  "3": { class_type: "SaveImage", inputs: { filename_prefix: "old" } },
};

const config = {
  provider: "comfyui" as const,
  url: "http://127.0.0.1:8188",
  workflow: "workflow.json",
  timeoutSeconds: 5,
  pollIntervalMs: 1,
  nodes: { prompt: "1", seed: "2", filenamePrefix: "3" },
};

describe("ComfyUI image provider", () => {
  it("validates configuration and mutates a clone of the API workflow", () => {
    expect(() => comfyUiConfigSchema.parse({ ...config, url: "ftp://example.test" })).toThrow(
      "http or https",
    );
    expect(() =>
      comfyUiConfigSchema.parse({ ...config, url: "http://user:secret@example.test" }),
    ).toThrow("must not contain credentials");
    const mutated = mutateComfyUiWorkflow(workflow, config.nodes, {
      prompt: "paint a brass owl",
      seed: 42,
      filenamePrefix: "brewvault",
    });
    expect(mutated["1"]?.inputs.text).toBe("paint a brass owl");
    expect(mutated["2"]?.inputs.seed).toBe(42);
    expect(mutated["3"]?.inputs.filename_prefix).toBe("brewvault");
    expect(workflow["1"].inputs.text).toBe("old prompt");
    expect(() =>
      mutateComfyUiWorkflow(
        workflow,
        { ...config.nodes, prompt: "missing" },
        {
          prompt: "x",
          seed: 1,
          filenamePrefix: "x",
        },
      ),
    ).toThrowError(
      expect.objectContaining<Partial<ComfyUiProviderError>>({
        code: "COMFYUI_INVALID_WORKFLOW",
      }),
    );
  });

  it("submits, polls, validates, installs, and records resumable state", async () => {
    const root = await mkdtemp(path.join(os.tmpdir(), "pipeline-comfy-unit-"));
    const workflowPath = path.join(root, "workflow.json");
    const statePath = path.join(root, "state/resume.json");
    const destinationRoot = path.join(root, "assets");
    await writeFile(workflowPath, JSON.stringify(workflow));
    let historyCalls = 0;
    let submittedBody: unknown;
    const fetcher: typeof fetch = async (input, init) => {
      const url = new URL(input instanceof Request ? input.url : input.toString());
      if (url.pathname === "/system_stats") return Response.json({});
      if (url.pathname === "/prompt") {
        submittedBody = JSON.parse(String(init?.body));
        return Response.json({ prompt_id: "prompt-1" });
      }
      if (url.pathname === "/history/prompt-1") {
        historyCalls += 1;
        return Response.json(
          historyCalls === 1
            ? { "prompt-1": { outputs: {} } }
            : {
                "prompt-1": {
                  outputs: {
                    "3": {
                      images: [{ filename: "owl.png", subfolder: "", type: "output" }],
                    },
                  },
                },
              },
        );
      }
      if (url.pathname === "/view") {
        return new Response(Buffer.from("89504e470d0a1a0a", "hex"));
      }
      return new Response("not found", { status: 404 });
    };
    const provider = new ComfyUiImageProvider({
      config,
      workflowPath,
      prompt: "paint a brass owl",
      seed: 42,
      filenamePrefix: "brewvault",
      resumeStatePath: statePath,
      fetcher,
    });
    const result = await provider.provide({
      requestedPath: "generated.png",
      sourceFile: path.join(root, "source.md"),
      projectRoot: root,
      assetRoots: [],
      destinationRoot,
    });
    expect(result.canonicalReference).toMatch(/^\/pipeline-assets\//);
    expect(await readdir(destinationRoot)).toHaveLength(1);
    expect(JSON.parse(await readFile(statePath, "utf8"))).toMatchObject({
      promptId: "prompt-1",
      status: "complete",
    });
    expect(submittedBody).toMatchObject({
      prompt: {
        "1": { inputs: { text: "paint a brass owl" } },
        "2": { inputs: { seed: 42 } },
        "3": { inputs: { filename_prefix: "brewvault" } },
      },
    });
  });

  it("reports an unavailable service with its taxonomy code", async () => {
    const provider = new ComfyUiImageProvider({
      config,
      workflowPath: "unused.json",
      prompt: "owl",
      resumeStatePath: "unused-state.json",
      fetcher: async () => {
        throw new Error("offline");
      },
    });
    await expect(provider.healthCheck()).rejects.toMatchObject<Partial<ComfyUiProviderError>>({
      code: "COMFYUI_UNAVAILABLE",
    });
  });

  it("times out without losing the submitted prompt ID", async () => {
    const root = await mkdtemp(path.join(os.tmpdir(), "pipeline-comfy-timeout-"));
    const workflowPath = path.join(root, "workflow.json");
    const statePath = path.join(root, "resume.json");
    await writeFile(workflowPath, JSON.stringify(workflow));
    let submissions = 0;
    const provider = new ComfyUiImageProvider({
      config: { ...config, timeoutSeconds: 1, pollIntervalMs: 10 },
      workflowPath,
      prompt: "slow owl",
      seed: 42,
      resumeStatePath: statePath,
      fetcher: async (input) => {
        const url = new URL(input instanceof Request ? input.url : input.toString());
        if (url.pathname === "/system_stats") return Response.json({});
        if (url.pathname === "/prompt") {
          submissions += 1;
          return Response.json({ prompt_id: "slow-prompt" });
        }
        return Response.json({ "slow-prompt": { outputs: {} } });
      },
    });
    await expect(
      provider.provide({
        requestedPath: "generated.png",
        sourceFile: path.join(root, "source.md"),
        projectRoot: root,
        assetRoots: [],
        destinationRoot: path.join(root, "assets"),
      }),
    ).rejects.toMatchObject<Partial<ComfyUiProviderError>>({ code: "COMFYUI_TIMEOUT" });
    expect(submissions).toBe(1);
    expect(JSON.parse(await readFile(statePath, "utf8"))).toMatchObject({
      promptId: "slow-prompt",
      status: "polling",
    });
  });
});

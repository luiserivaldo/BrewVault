import { createHash, randomUUID } from "node:crypto";
import { mkdir, readFile, rename, stat, writeFile } from "node:fs/promises";
import path from "node:path";
import { z } from "zod";
import type { ImageProvider, ImageRequest, ImageResult } from "./image-provider.js";
import { validateImageContents } from "./image-provider.js";

export const comfyUiConfigSchema = z
  .object({
    provider: z.literal("comfyui"),
    url: z
      .url()
      .refine((value) => ["http:", "https:"].includes(new URL(value).protocol), {
        message: "ComfyUI URL must use http or https",
      })
      .refine((value) => !new URL(value).username && !new URL(value).password, {
        message: "ComfyUI URL must not contain credentials",
      }),
    workflow: z.string().min(1),
    timeoutSeconds: z.number().int().positive().max(3600).default(300),
    pollIntervalMs: z.number().int().positive().max(30_000).default(1000),
    nodes: z
      .object({
        prompt: z.string().min(1),
        seed: z.string().min(1),
        filenamePrefix: z.string().min(1),
      })
      .strict(),
  })
  .strict();

export type ComfyUiConfig = z.infer<typeof comfyUiConfigSchema>;

const workflowNodeSchema = z
  .object({
    class_type: z.string().min(1),
    inputs: z.record(z.string(), z.unknown()),
  })
  .passthrough();

export const comfyUiWorkflowSchema = z.record(z.string(), workflowNodeSchema);
export type ComfyUiWorkflow = z.infer<typeof comfyUiWorkflowSchema>;

const submitResponseSchema = z.object({ prompt_id: z.string().min(1) });
const imageDescriptorSchema = z.object({
  filename: z.string().min(1),
  subfolder: z.string().default(""),
  type: z.string().default("output"),
});
const historySchema = z.record(
  z.string(),
  z.object({
    outputs: z.record(
      z.string(),
      z.object({ images: z.array(imageDescriptorSchema).optional() }).passthrough(),
    ),
  }),
);
const resumeStateSchema = z
  .object({
    schema: z.literal(1),
    promptId: z.string().min(1),
    clientId: z.string().min(1),
    submittedAt: z.string().datetime(),
    status: z.enum(["polling", "complete"]),
    request: z
      .object({
        promptSha256: z.string().regex(/^[a-f0-9]{64}$/),
        workflowSha256: z.string().regex(/^[a-f0-9]{64}$/),
        seed: z.number().int().nonnegative(),
        filenamePrefix: z.string().min(1),
      })
      .strict(),
    image: imageDescriptorSchema.optional(),
  })
  .strict();

export type ComfyUiErrorCode =
  "COMFYUI_UNAVAILABLE" | "COMFYUI_TIMEOUT" | "COMFYUI_INVALID_WORKFLOW";

export class ComfyUiProviderError extends Error {
  constructor(
    readonly code: ComfyUiErrorCode,
    message: string,
    options: ErrorOptions = {},
  ) {
    super(message, options);
    this.name = "ComfyUiProviderError";
  }
}

export interface ComfyUiProviderOptions {
  config: ComfyUiConfig;
  workflowPath: string;
  prompt: string;
  seed?: number;
  filenamePrefix?: string;
  resumeStatePath: string;
  fetcher?: typeof fetch;
}

function endpoint(base: string, pathname: string) {
  return new URL(pathname, base.endsWith("/") ? base : `${base}/`);
}

async function atomicWrite(filePath: string, contents: string | Buffer) {
  await mkdir(path.dirname(filePath), { recursive: true });
  const temporary = `${filePath}.${process.pid}.${Date.now()}.tmp`;
  await writeFile(temporary, contents);
  await rename(temporary, filePath);
}

export function mutateComfyUiWorkflow(
  workflow: ComfyUiWorkflow,
  nodes: ComfyUiConfig["nodes"],
  values: { prompt: string; seed: number; filenamePrefix: string },
) {
  const mutated = structuredClone(workflow);
  const promptNode = mutated[nodes.prompt];
  const seedNode = mutated[nodes.seed];
  const filenameNode = mutated[nodes.filenamePrefix];
  if (!promptNode)
    throw new ComfyUiProviderError(
      "COMFYUI_INVALID_WORKFLOW",
      `Prompt node ${nodes.prompt} is missing from the workflow`,
    );
  if (!seedNode)
    throw new ComfyUiProviderError(
      "COMFYUI_INVALID_WORKFLOW",
      `Seed node ${nodes.seed} is missing from the workflow`,
    );
  if (!filenameNode)
    throw new ComfyUiProviderError(
      "COMFYUI_INVALID_WORKFLOW",
      `Filename-prefix node ${nodes.filenamePrefix} is missing from the workflow`,
    );
  promptNode.inputs.text = values.prompt;
  seedNode.inputs.seed = values.seed;
  filenameNode.inputs.filename_prefix = values.filenamePrefix;
  return mutated;
}

function firstImage(history: z.infer<typeof historySchema>, promptId: string) {
  const outputs = history[promptId]?.outputs;
  if (!outputs) return undefined;
  for (const nodeId of Object.keys(outputs).sort()) {
    const image = outputs[nodeId]?.images?.[0];
    if (image) return image;
  }
  return undefined;
}

export class ComfyUiImageProvider implements ImageProvider {
  private readonly config: ComfyUiConfig;
  private readonly fetcher: typeof fetch;

  constructor(private readonly options: ComfyUiProviderOptions) {
    this.config = comfyUiConfigSchema.parse(options.config);
    this.fetcher = options.fetcher ?? fetch;
    if (!options.prompt.trim()) {
      throw new ComfyUiProviderError(
        "COMFYUI_INVALID_WORKFLOW",
        "A non-empty manual image prompt is required",
      );
    }
    if (options.seed !== undefined && (!Number.isSafeInteger(options.seed) || options.seed < 0)) {
      throw new ComfyUiProviderError(
        "COMFYUI_INVALID_WORKFLOW",
        "ComfyUI seed must be a non-negative safe integer",
      );
    }
  }

  private async request(url: URL, init?: RequestInit) {
    try {
      const response = await this.fetcher(url, {
        ...init,
        signal: AbortSignal.timeout(Math.min(this.config.timeoutSeconds * 1000, 30_000)),
      });
      if (!response.ok) {
        throw new Error(`${response.status} ${response.statusText}`);
      }
      return response;
    } catch (error) {
      if (error instanceof ComfyUiProviderError) throw error;
      throw new ComfyUiProviderError(
        "COMFYUI_UNAVAILABLE",
        `ComfyUI request failed at ${url}: ${error instanceof Error ? error.message : String(error)}`,
        { cause: error },
      );
    }
  }

  async healthCheck() {
    await this.request(endpoint(this.config.url, "system_stats"));
    return true;
  }

  private async loadWorkflow() {
    try {
      const contents = await readFile(this.options.workflowPath);
      return {
        workflow: comfyUiWorkflowSchema.parse(JSON.parse(contents.toString("utf8"))),
        checksum: createHash("sha256").update(contents).digest("hex"),
      };
    } catch (error) {
      if (error instanceof ComfyUiProviderError) throw error;
      throw new ComfyUiProviderError(
        "COMFYUI_INVALID_WORKFLOW",
        `Invalid ComfyUI workflow ${this.options.workflowPath}: ${error instanceof Error ? error.message : String(error)}`,
        { cause: error },
      );
    }
  }

  private async readResumeState() {
    try {
      return resumeStateSchema.parse(
        JSON.parse(await readFile(this.options.resumeStatePath, "utf8")),
      );
    } catch (error) {
      if (error instanceof Error && "code" in error && error.code === "ENOENT") return undefined;
      throw new ComfyUiProviderError(
        "COMFYUI_INVALID_WORKFLOW",
        `Invalid ComfyUI resume state: ${error instanceof Error ? error.message : String(error)}`,
        { cause: error },
      );
    }
  }

  private async writeResumeState(state: z.input<typeof resumeStateSchema>) {
    const validated = resumeStateSchema.parse(state);
    await atomicWrite(this.options.resumeStatePath, `${JSON.stringify(validated, null, 2)}\n`);
  }

  private async submit() {
    await this.healthCheck();
    const loaded = await this.loadWorkflow();
    const seed = this.options.seed ?? Math.floor(Math.random() * Number.MAX_SAFE_INTEGER);
    const filenamePrefix = this.options.filenamePrefix ?? "homebrew-pipeline";
    const workflow = mutateComfyUiWorkflow(loaded.workflow, this.config.nodes, {
      prompt: this.options.prompt,
      seed,
      filenamePrefix,
    });
    const clientId = randomUUID();
    const response = await this.request(endpoint(this.config.url, "prompt"), {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ prompt: workflow, client_id: clientId }),
    });
    let submitted: z.infer<typeof submitResponseSchema>;
    try {
      submitted = submitResponseSchema.parse(await response.json());
    } catch (error) {
      throw new ComfyUiProviderError(
        "COMFYUI_UNAVAILABLE",
        "ComfyUI returned an invalid submit response",
        { cause: error },
      );
    }
    const state = {
      schema: 1 as const,
      promptId: submitted.prompt_id,
      clientId,
      submittedAt: new Date().toISOString(),
      status: "polling" as const,
      request: {
        promptSha256: createHash("sha256").update(this.options.prompt).digest("hex"),
        workflowSha256: loaded.checksum,
        seed,
        filenamePrefix,
      },
    };
    await this.writeResumeState(state);
    return state;
  }

  async provide(request: ImageRequest): Promise<ImageResult> {
    let state = await this.readResumeState();
    if (state) {
      const loaded = await this.loadWorkflow();
      const promptSha256 = createHash("sha256").update(this.options.prompt).digest("hex");
      const requestedPrefix = this.options.filenamePrefix ?? "homebrew-pipeline";
      const mismatch =
        state.request.promptSha256 !== promptSha256 ||
        state.request.workflowSha256 !== loaded.checksum ||
        state.request.filenamePrefix !== requestedPrefix ||
        (this.options.seed !== undefined && state.request.seed !== this.options.seed);
      if (mismatch) {
        throw new ComfyUiProviderError(
          "COMFYUI_INVALID_WORKFLOW",
          "ComfyUI resume state does not match the current prompt, seed, prefix, or workflow",
        );
      }
    }
    if (!state) state = await this.submit();
    const deadline = Date.now() + this.config.timeoutSeconds * 1000;
    let image = state.image;
    while (!image && Date.now() < deadline) {
      const response = await this.request(
        endpoint(this.config.url, `history/${encodeURIComponent(state.promptId)}`),
      );
      try {
        image = firstImage(historySchema.parse(await response.json()), state.promptId);
      } catch (error) {
        throw new ComfyUiProviderError(
          "COMFYUI_UNAVAILABLE",
          "ComfyUI returned invalid history data",
          { cause: error },
        );
      }
      if (!image) {
        await new Promise((resolve) => setTimeout(resolve, this.config.pollIntervalMs));
      }
    }
    if (!image) {
      throw new ComfyUiProviderError(
        "COMFYUI_TIMEOUT",
        `ComfyUI prompt ${state.promptId} did not complete within ${this.config.timeoutSeconds}s; rerun to resume polling`,
      );
    }

    const view = endpoint(this.config.url, "view");
    view.searchParams.set("filename", image.filename);
    view.searchParams.set("subfolder", image.subfolder);
    view.searchParams.set("type", image.type);
    const contents = Buffer.from(await (await this.request(view)).arrayBuffer());
    try {
      validateImageContents(contents, image.filename);
    } catch (error) {
      throw new ComfyUiProviderError(
        "COMFYUI_INVALID_WORKFLOW",
        `ComfyUI output validation failed: ${error instanceof Error ? error.message : String(error)}`,
        { cause: error },
      );
    }
    const checksum = createHash("sha256").update(contents).digest("hex");
    const safeName = path.basename(image.filename).replace(/[^a-zA-Z0-9._-]+/g, "-");
    const installedName = `${checksum.slice(0, 12)}-${safeName}`;
    const installedPath = path.join(request.destinationRoot, installedName);
    try {
      await stat(installedPath);
    } catch {
      await atomicWrite(installedPath, contents);
    }
    await this.writeResumeState({ ...state, status: "complete", image });
    return {
      sourcePath: `comfyui:${state.promptId}/${image.filename}`,
      installedPath,
      canonicalReference: `/pipeline-assets/${encodeURIComponent(installedName)}`,
      checksum,
    };
  }
}

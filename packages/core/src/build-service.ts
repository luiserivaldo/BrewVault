import { createHash } from "node:crypto";
import { mkdir, readFile, rename, writeFile } from "node:fs/promises";
import path from "node:path";
import {
  JsonHttpTextTransformProvider,
  TextTransformError,
  TextTransformService,
  type TextTransformProvider,
} from "@homebrew-pipeline/ai";
import {
  ComfyUiImageProvider,
  ComfyUiProviderError,
  ManualImageProvider,
  resolveDocumentImages,
  type ImageProvider,
} from "@homebrew-pipeline/images";
import {
  parseObsidianMarkdown,
  serializeHomebrewery,
  type DocumentIr,
} from "@homebrew-pipeline/markdown";
import {
  HomebreweryDocumentRenderer,
  PlaywrightLayoutMeasurer,
  PlaywrightPdfExporter,
  PortablePdfVerifier,
  type DocumentRenderer,
  type LayoutMeasurer,
  type PdfVerifier,
  type VerificationResult,
} from "@homebrew-pipeline/renderer";
import { PipelineError } from "./errors.js";
import { JobStore } from "./job-store.js";
import { PaginationService } from "./pagination-service.js";
import { assertSourceAllowed, findProjectConfig } from "./project-config.js";

interface PdfExporter {
  export(input: { html: string; outputPath: string; assetRoot?: string }): Promise<void>;
}

export interface BuildServiceDependencies {
  renderer?: DocumentRenderer;
  exporter?: PdfExporter;
  verifier?: PdfVerifier;
  layoutMeasurer?: LayoutMeasurer;
  textTransformProvider?: TextTransformProvider;
}

export interface BuildResult {
  jobId: string;
  sourcePath: string;
  outputPath: string;
  verification: VerificationResult;
  stateRoot: string;
}

export interface BuildOptions {
  identity?: string;
  stateRoot?: string;
  imagePrompt?: string;
  imageSeed?: number;
  rewriteInstruction?: string;
  aiImagePrompt?: boolean;
}

function sha256(contents: string | Buffer) {
  return createHash("sha256").update(contents).digest("hex");
}

async function atomicInstall(sourcePath: string, outputPath: string) {
  await mkdir(path.dirname(outputPath), { recursive: true });
  const temporary = `${outputPath}.${process.pid}.${Date.now()}.tmp`;
  await writeFile(temporary, await readFile(sourcePath));
  await rename(temporary, outputPath);
}

function parseJson<T>(contents: Buffer): T {
  return JSON.parse(contents.toString("utf8")) as T;
}

export function resolvePipelineStateRoot(projectRoot?: string) {
  return path.resolve(
    process.env.PIPELINE_STATE_ROOT ??
      (projectRoot ? path.join(projectRoot, ".homebrew-pipeline") : ".homebrew-pipeline"),
  );
}

export class BuildService {
  private readonly renderer: DocumentRenderer;
  private readonly exporter: PdfExporter;
  private readonly verifier: PdfVerifier;
  private readonly layoutMeasurer: LayoutMeasurer;
  private readonly textTransformProvider: TextTransformProvider | undefined;

  constructor(dependencies: BuildServiceDependencies = {}) {
    this.renderer = dependencies.renderer ?? new HomebreweryDocumentRenderer();
    this.exporter = dependencies.exporter ?? new PlaywrightPdfExporter();
    this.verifier = dependencies.verifier ?? new PortablePdfVerifier();
    this.layoutMeasurer = dependencies.layoutMeasurer ?? new PlaywrightLayoutMeasurer();
    this.textTransformProvider = dependencies.textTransformProvider;
  }

  async build(
    sourceArgument: string,
    outputArgument?: string,
    options: BuildOptions = {},
  ): Promise<BuildResult> {
    const sourcePath = path.resolve(sourceArgument);
    if (path.extname(sourcePath).toLowerCase() !== ".md") {
      throw new PipelineError("SOURCE_NOT_FOUND", `Source must be a Markdown file: ${sourcePath}`, {
        component: "build-service",
      });
    }

    let source: Buffer;
    try {
      source = await readFile(sourcePath);
    } catch (error) {
      throw new PipelineError("SOURCE_NOT_FOUND", `Unable to read source: ${sourcePath}`, {
        component: "build-service",
        cause: error,
      });
    }

    const project = await findProjectConfig(sourcePath);
    let sourceRelative: string | undefined;
    if (project) {
      try {
        sourceRelative = assertSourceAllowed(sourcePath, project);
      } catch (error) {
        throw new PipelineError(
          "SOURCE_OUTSIDE_PROJECT",
          error instanceof Error ? error.message : String(error),
          { component: "build-service", cause: error },
        );
      }
    }
    const outputPath = outputArgument
      ? path.resolve(outputArgument)
      : project && sourceRelative
        ? path.join(project.resolvedOutputRoot, sourceRelative.replace(/\.md$/i, ".pdf"))
        : path.resolve("output", `${path.basename(sourcePath, path.extname(sourcePath))}.pdf`);
    const stateRoot = options.stateRoot
      ? path.resolve(options.stateRoot)
      : resolvePipelineStateRoot(project?.projectRoot);
    const sourceHash = sha256(source);
    const existing = await JobStore.findResumable(stateRoot, sourcePath, outputPath);
    const jobId = existing
      ? path.basename(existing.jobRoot)
      : sha256(
          `${sourcePath}\0${sourceHash}\0${outputPath}\0${options.identity ?? ""}\0${options.imagePrompt ?? ""}\0${options.imageSeed ?? ""}\0${options.rewriteInstruction ?? ""}\0${options.aiImagePrompt ?? false}`,
        ).slice(0, 24);
    const store =
      existing ??
      (await JobStore.openOrCreate(stateRoot, {
        id: jobId,
        sourcePath,
        sourceDisplayPath: sourceRelative ?? path.basename(sourcePath),
        sourceSha256: sourceHash,
        outputPath,
        imageProvider: project?.images.provider ?? "manual",
        rewriteProvider:
          options.rewriteInstruction || options.aiImagePrompt
            ? project?.ai.provider === "json-http" || this.textTransformProvider
              ? "json-http"
              : "none"
            : "none",
      }));

    return store.withLock(async () => {
      await store.assertSourceUnchanged();
      await store.recordLog({ event: "job.started", jobId });

      await store.runStage("snapshot", "SOURCE_NOT_FOUND", async () => ({
        source: await store.writeArtifact("input/source.md", source),
      }));

      await store.runStage("parse", "MARKDOWN_PARSE_FAILED", async () => {
        const document = parseObsidianMarkdown(source.toString("utf8"), sourcePath);
        return {
          normalizedDocument: await store.writeArtifact(
            "document/normalized.json",
            `${JSON.stringify(document, null, 2)}\n`,
          ),
        };
      });

      await store.runStage("assets", "ASSET_NOT_FOUND", async () => {
        const manifest = await store.readManifest();
        let document = parseJson<DocumentIr>(
          await readFile(
            store.resolveArtifact(manifest.artifacts.normalizedDocument!.relativePath),
          ),
        );
        const transformRecords: Array<Record<string, unknown>> = [];
        let effectiveImagePrompt = options.imagePrompt;
        if (options.rewriteInstruction || options.aiImagePrompt) {
          const configuredProvider =
            project?.ai.provider === "json-http"
              ? new JsonHttpTextTransformProvider(project.ai)
              : undefined;
          const provider = this.textTransformProvider ?? configuredProvider;
          if (!provider) {
            throw new PipelineError(
              "AI_UNAVAILABLE",
              "AI transforms were enabled for this job, but no transform provider is configured",
              { jobId, component: "text-transform", stage: "assets", logPath: store.logPath },
            );
          }
          const transforms = new TextTransformService(provider);
          try {
            if (options.rewriteInstruction) {
              const rewritten = structuredClone(document);
              for (const [index, node] of rewritten.children.entries()) {
                if (node.type !== "paragraph") continue;
                const result = await transforms.transform({
                  task: "rewrite",
                  text: node.markdown,
                  instruction: options.rewriteInstruction,
                  maxOutputTokens:
                    project?.ai.provider === "json-http" ? project.ai.maxOutputTokens : 512,
                });
                if (result.task !== "rewrite") continue;
                node.markdown = result.text;
                transformRecords.push({ task: result.task, nodeIndex: index, notes: result.notes });
              }
              document = rewritten;
            }
            if (options.aiImagePrompt) {
              const title =
                document.children.find((node) => node.type === "heading")?.markdown ??
                path.basename(sourcePath, path.extname(sourcePath));
              const summary = document.children
                .filter((node) => node.type === "paragraph")
                .map((node) => node.markdown)
                .join("\n\n")
                .slice(0, 6_000);
              const result = await transforms.transform({
                task: "image_prompt",
                title: title.replace(/^#{1,6}\s+/, "").slice(0, 200),
                summary: summary || title,
                requirements: { orientation: "portrait", noText: true },
                maxOutputTokens:
                  project?.ai.provider === "json-http" ? project.ai.maxOutputTokens : 512,
              });
              if (result.task === "image_prompt") {
                effectiveImagePrompt = result.prompt;
                transformRecords.push({
                  task: result.task,
                  prompt: result.prompt,
                  negativePrompt: result.negativePrompt,
                  notes: result.notes,
                });
              }
            }
          } catch (error) {
            if (error instanceof TextTransformError) {
              throw new PipelineError(error.code, error.message, {
                jobId,
                component: "text-transform",
                stage: "assets",
                logPath: store.logPath,
                cause: error,
              });
            }
            throw error;
          }
        }
        const assetRoot = store.resolveArtifact("art/assets");
        let provider: ImageProvider = new ManualImageProvider();
        if (project?.images.provider === "comfyui") {
          if (!effectiveImagePrompt) {
            throw new PipelineError(
              "COMFYUI_INVALID_WORKFLOW",
              "ComfyUI builds require --image-prompt",
              { jobId, component: "comfyui-provider", stage: "assets", logPath: store.logPath },
            );
          }
          provider = new ComfyUiImageProvider({
            config: project.images,
            workflowPath: project.resolvedWorkflowPath!,
            prompt: effectiveImagePrompt,
            ...(options.imageSeed === undefined ? {} : { seed: options.imageSeed }),
            resumeStatePath: store.resolveArtifact("art/comfyui/resume.json"),
          });
          const imageCount = document.children.filter((node) => node.type === "image").length;
          if (imageCount > 1) {
            throw new PipelineError(
              "COMFYUI_INVALID_WORKFLOW",
              "M6 accepts one generated image embed per build because the CLI supplies one manual prompt",
              { jobId, component: "comfyui-provider", stage: "assets", logPath: store.logPath },
            );
          }
        }
        let resolved: DocumentIr;
        try {
          resolved = project
            ? await resolveDocumentImages(document, provider, {
                sourceFile: sourcePath,
                projectRoot: project.projectRoot,
                assetRoots: project.resolvedAssetRoots,
                destinationRoot: assetRoot,
              })
            : document;
        } catch (error) {
          if (error instanceof ComfyUiProviderError) {
            throw new PipelineError(error.code, error.message, {
              jobId,
              component: "comfyui-provider",
              stage: "assets",
              logPath: store.logPath,
              cause: error,
            });
          }
          throw error;
        }
        return {
          resolvedDocument: await store.writeArtifact(
            "document/resolved.json",
            `${JSON.stringify(resolved, null, 2)}\n`,
          ),
          ...(transformRecords.length
            ? {
                aiTransforms: await store.writeArtifact(
                  "document/ai-transforms.json",
                  `${JSON.stringify(transformRecords, null, 2)}\n`,
                ),
              }
            : {}),
        };
      });

      await store.runStage("serialize", "MARKDOWN_PARSE_FAILED", async () => {
        const manifest = await store.readManifest();
        const document = parseJson<DocumentIr>(
          await readFile(store.resolveArtifact(manifest.artifacts.resolvedDocument!.relativePath)),
        );
        return {
          candidateMarkdown: await store.writeArtifact(
            "candidate/candidate.md",
            serializeHomebrewery(document),
          ),
        };
      });

      await store.runStage("render", "HOMEBREWERY_RENDER_FAILED", async () => {
        const delay =
          process.env.NODE_ENV === "test"
            ? Number(process.env.PIPELINE_TEST_RENDER_DELAY_MS ?? 0)
            : 0;
        if (delay > 0) await new Promise((resolve) => setTimeout(resolve, delay));
        const manifest = await store.readManifest();
        let markdown = await readFile(
          store.resolveArtifact(manifest.artifacts.candidateMarkdown!.relativePath),
          "utf8",
        );
        let html: string;
        const artifacts: Record<string, Awaited<ReturnType<JobStore["writeArtifact"]>>> = {};
        if (project?.render.autoPaginate) {
          const document = parseJson<DocumentIr>(
            await readFile(
              store.resolveArtifact(manifest.artifacts.resolvedDocument!.relativePath),
            ),
          );
          const pagination = await new PaginationService(
            this.renderer,
            this.layoutMeasurer,
          ).paginate(document, {
            title: path.basename(sourcePath),
            assetRoot: store.resolveArtifact("art/assets"),
            onPass: async (pass) => {
              const prefix = `render/pass-${String(pass.pass).padStart(2, "0")}`;
              artifacts[`paginationPass${pass.pass}Html`] = await store.writeArtifact(
                `${prefix}/document.html`,
                pass.html,
              );
              artifacts[`paginationPass${pass.pass}Measurement`] = await store.writeArtifact(
                `${prefix}/measurement.json`,
                `${JSON.stringify(pass.measurement, null, 2)}\n`,
              );
              for (const [index, preview] of pass.previews.entries()) {
                artifacts[`paginationPass${pass.pass}Page${index + 1}`] = await store.writeArtifact(
                  `${prefix}/page-${String(index + 1).padStart(2, "0")}.png`,
                  preview,
                );
              }
            },
          });
          markdown = pagination.markdown;
          html = pagination.html;
          artifacts.candidateMarkdown = await store.writeArtifact(
            "candidate/candidate.md",
            markdown,
          );
          artifacts.paginatedDocument = await store.writeArtifact(
            "document/paginated.json",
            `${JSON.stringify(pagination.document, null, 2)}\n`,
          );
        } else {
          html = await this.renderer.render(markdown, { title: path.basename(sourcePath) });
        }
        artifacts.candidateHtml = await store.writeArtifact("candidate/candidate.html", html);
        return artifacts;
      });

      await store.runStage("pdf", "PDF_EXPORT_FAILED", async () => {
        const manifest = await store.readManifest();
        const html = await readFile(
          store.resolveArtifact(manifest.artifacts.candidateHtml!.relativePath),
          "utf8",
        );
        const pdfPath = store.resolveArtifact("candidate/candidate.pdf");
        await mkdir(path.dirname(pdfPath), { recursive: true });
        await this.exporter.export({
          html,
          outputPath: pdfPath,
          assetRoot: store.resolveArtifact("art/assets"),
        });
        return { candidatePdf: await store.referenceArtifact("candidate/candidate.pdf") };
      });

      await store.runStage("verify", "PDF_VERIFY_FAILED", async () => {
        const verification = await this.verifier.verify({
          pdfPath: store.resolveArtifact("candidate/candidate.pdf"),
          expectedPaper: "letter",
        });
        if (!verification.valid) {
          throw new PipelineError(
            "PDF_VERIFY_FAILED",
            `PDF verification failed: ${verification.errors.join("; ")}`,
            { jobId, component: "pdf-verifier", stage: "verify", logPath: store.logPath },
          );
        }
        return {
          verification: await store.writeArtifact(
            "verification/result.json",
            `${JSON.stringify(verification, null, 2)}\n`,
          ),
        };
      });

      await store.runStage("install", "INTERNAL_ERROR", async () => {
        await atomicInstall(store.resolveArtifact("candidate/candidate.pdf"), outputPath);
        return { outputPdf: await store.referenceArtifact("candidate/candidate.pdf") };
      });
      await store.markComplete();

      const manifest = await store.readManifest();
      const verification = parseJson<VerificationResult>(
        await readFile(store.resolveArtifact(manifest.artifacts.verification!.relativePath)),
      );
      return { jobId, sourcePath, outputPath, verification, stateRoot };
    });
  }
}

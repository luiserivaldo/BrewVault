import path from "node:path";
import { z } from "zod";
import { PIPELINE_ERROR_CODES } from "./errors.js";

export const JOB_STAGES = [
  "snapshot",
  "parse",
  "assets",
  "serialize",
  "render",
  "pdf",
  "verify",
  "install",
] as const;

export type JobStage = (typeof JOB_STAGES)[number];

export const artifactRelativePathSchema = z
  .string()
  .min(1)
  .superRefine((value, context) => {
    const normalized = path.normalize(value);
    if (path.isAbsolute(value) || normalized === ".." || normalized.startsWith(`..${path.sep}`)) {
      context.addIssue({ code: "custom", message: "must stay inside the job directory" });
    }
  });

export const artifactReferenceSchema = z
  .object({
    relativePath: artifactRelativePathSchema,
    sha256: z.string().regex(/^[a-f0-9]{64}$/),
    size: z.number().int().nonnegative(),
  })
  .strict();

export type ArtifactReference = z.infer<typeof artifactReferenceSchema>;

const stageStateSchema = z
  .object({
    status: z.enum(["pending", "running", "completed", "failed"]),
    startedAt: z.string().datetime().optional(),
    completedAt: z.string().datetime().optional(),
  })
  .strict();

const pipelineErrorRecordSchema = z
  .object({
    code: z.enum(PIPELINE_ERROR_CODES),
    message: z.string(),
    component: z.string().optional(),
    stage: z.string().optional(),
  })
  .strict();

export const jobManifestSchema = z
  .object({
    schema: z.literal(1),
    id: z.string().regex(/^[a-f0-9]{24}$/),
    source: z.object({
      path: z.string().min(1),
      absolutePath: z.string().min(1),
      sha256: z.string().regex(/^[a-f0-9]{64}$/),
    }),
    outputPath: z.string().min(1),
    state: z.enum(["pending", "running", "failed", "complete"]),
    currentStage: z.enum(JOB_STAGES).optional(),
    createdAt: z.string().datetime(),
    updatedAt: z.string().datetime(),
    options: z
      .object({
        imageProvider: z.enum(["manual", "comfyui"]),
        rewriteProvider: z.enum(["none", "json-http"]),
      })
      .strict(),
    stages: z.object(
      Object.fromEntries(JOB_STAGES.map((stage) => [stage, stageStateSchema])) as Record<
        JobStage,
        typeof stageStateSchema
      >,
    ),
    artifacts: z.record(z.string(), artifactReferenceSchema),
    error: pipelineErrorRecordSchema.optional(),
  })
  .strict();

export type JobManifest = z.infer<typeof jobManifestSchema>;

export function createJobManifest(input: {
  id: string;
  sourcePath: string;
  sourceDisplayPath: string;
  sourceSha256: string;
  outputPath: string;
  imageProvider?: "manual" | "comfyui";
  rewriteProvider?: "none" | "json-http";
}): JobManifest {
  const timestamp = new Date().toISOString();
  const stages = Object.fromEntries(
    JOB_STAGES.map((stage) => [stage, { status: "pending" as const }]),
  ) as JobManifest["stages"];
  return jobManifestSchema.parse({
    schema: 1,
    id: input.id,
    source: {
      path: input.sourceDisplayPath,
      absolutePath: input.sourcePath,
      sha256: input.sourceSha256,
    },
    outputPath: input.outputPath,
    state: "pending",
    createdAt: timestamp,
    updatedAt: timestamp,
    options: {
      imageProvider: input.imageProvider ?? "manual",
      rewriteProvider: input.rewriteProvider ?? "none",
    },
    stages,
    artifacts: {},
  });
}

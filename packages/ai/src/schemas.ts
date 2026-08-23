import { z } from "zod";

export const MAX_TRANSFORM_INPUT_CHARACTERS = 8_000;
export const MAX_TRANSFORM_OUTPUT_TOKENS = 2_048;
export const MAX_TRANSFORM_OUTPUT_CHARACTERS = 12_000;

const outputTokensSchema = z
  .number()
  .int()
  .positive()
  .max(MAX_TRANSFORM_OUTPUT_TOKENS)
  .default(512);

const rewriteRequestSchema = z
  .object({
    task: z.literal("rewrite"),
    text: z.string().min(1).max(MAX_TRANSFORM_INPUT_CHARACTERS),
    instruction: z.string().min(1).max(1_000),
    maxOutputTokens: outputTokensSchema,
  })
  .strict()
  .superRefine((value, context) => {
    if (value.text.length + value.instruction.length > MAX_TRANSFORM_INPUT_CHARACTERS) {
      context.addIssue({
        code: "custom",
        message: `Combined rewrite input exceeds ${MAX_TRANSFORM_INPUT_CHARACTERS} characters`,
      });
    }
  });

const imagePromptRequestSchema = z
  .object({
    task: z.literal("image_prompt"),
    title: z.string().min(1).max(200),
    summary: z.string().min(1).max(6_000),
    requirements: z
      .object({
        orientation: z.enum(["portrait", "landscape", "square"]),
        noText: z.boolean(),
      })
      .strict(),
    maxOutputTokens: outputTokensSchema,
  })
  .strict()
  .superRefine((value, context) => {
    if (value.title.length + value.summary.length > MAX_TRANSFORM_INPUT_CHARACTERS) {
      context.addIssue({
        code: "custom",
        message: `Combined image-prompt input exceeds ${MAX_TRANSFORM_INPUT_CHARACTERS} characters`,
      });
    }
  });

export const textTransformRequestSchema = z.discriminatedUnion("task", [
  rewriteRequestSchema,
  imagePromptRequestSchema,
]);

const notesSchema = z.array(z.string().max(500)).max(10).default([]);

const rewriteResultSchema = z
  .object({
    task: z.literal("rewrite"),
    text: z.string().min(1).max(MAX_TRANSFORM_OUTPUT_CHARACTERS),
    notes: notesSchema,
  })
  .strict();

const imagePromptResultSchema = z
  .object({
    task: z.literal("image_prompt"),
    prompt: z.string().min(1).max(2_000),
    negativePrompt: z.string().max(1_000).default(""),
    notes: notesSchema,
  })
  .strict();

export const textTransformResultSchema = z.discriminatedUnion("task", [
  rewriteResultSchema,
  imagePromptResultSchema,
]);

export type TextTransformRequest = z.infer<typeof textTransformRequestSchema>;
export type TextTransformResult = z.infer<typeof textTransformResultSchema>;
export type RewriteRequest = z.infer<typeof rewriteRequestSchema>;
export type RewriteResult = z.infer<typeof rewriteResultSchema>;
export type ImagePromptRequest = z.infer<typeof imagePromptRequestSchema>;
export type ImagePromptResult = z.infer<typeof imagePromptResultSchema>;

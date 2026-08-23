import { z } from "zod";
import { TextTransformError, type TextTransformProvider } from "./provider.js";
import { textTransformRequestSchema, type TextTransformRequest } from "./schemas.js";

export const jsonHttpTransformConfigSchema = z
  .object({
    provider: z.literal("json-http"),
    url: z
      .url()
      .refine((value) => ["http:", "https:"].includes(new URL(value).protocol), {
        message: "AI transform URL must use http or https",
      })
      .refine((value) => !new URL(value).username && !new URL(value).password, {
        message: "AI transform URL must not contain credentials",
      }),
    credentialEnv: z
      .string()
      .regex(/^[A-Z][A-Z0-9_]*$/)
      .optional(),
    timeoutSeconds: z.number().int().positive().max(300).default(30),
    maxOutputTokens: z.number().int().positive().max(2_048).default(512),
  })
  .strict();

export type JsonHttpTransformConfig = z.infer<typeof jsonHttpTransformConfigSchema>;

export class JsonHttpTextTransformProvider implements TextTransformProvider {
  private readonly config: JsonHttpTransformConfig;

  constructor(
    config: JsonHttpTransformConfig,
    private readonly fetcher: typeof fetch = fetch,
  ) {
    this.config = jsonHttpTransformConfigSchema.parse(config);
  }

  async transform(request: TextTransformRequest): Promise<unknown> {
    const body = textTransformRequestSchema.parse({
      ...request,
      maxOutputTokens: Math.min(request.maxOutputTokens, this.config.maxOutputTokens),
    });
    const credential = this.config.credentialEnv
      ? process.env[this.config.credentialEnv]
      : undefined;
    if (this.config.credentialEnv && !credential) {
      throw new TextTransformError(
        "AI_UNAVAILABLE",
        `AI credential environment variable ${this.config.credentialEnv} is unset`,
      );
    }
    let response: Response;
    try {
      response = await this.fetcher(this.config.url, {
        method: "POST",
        headers: {
          "content-type": "application/json",
          ...(credential ? { authorization: `Bearer ${credential}` } : {}),
        },
        body: JSON.stringify(body),
        signal: AbortSignal.timeout(this.config.timeoutSeconds * 1_000),
      });
    } catch (error) {
      throw new TextTransformError(
        "AI_UNAVAILABLE",
        `AI transform endpoint is unavailable: ${error instanceof Error ? error.message : String(error)}`,
        { cause: error },
      );
    }
    if (!response.ok) {
      throw new TextTransformError(
        "AI_UNAVAILABLE",
        `AI transform endpoint returned HTTP ${response.status}`,
      );
    }
    try {
      return await response.json();
    } catch (error) {
      throw new TextTransformError("AI_INVALID_RESPONSE", "AI transform response is not JSON", {
        cause: error,
      });
    }
  }
}

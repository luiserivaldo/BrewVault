import { z } from "zod";
import {
  textTransformRequestSchema,
  textTransformResultSchema,
  type TextTransformRequest,
  type TextTransformResult,
} from "./schemas.js";

export interface TextTransformProvider {
  transform(request: TextTransformRequest): Promise<unknown>;
}

export type TextTransformErrorCode =
  "AI_UNAVAILABLE" | "AI_INPUT_TOO_LARGE" | "AI_INVALID_RESPONSE";

export class TextTransformError extends Error {
  constructor(
    readonly code: TextTransformErrorCode,
    message: string,
    options: ErrorOptions = {},
  ) {
    super(message, options);
    this.name = "TextTransformError";
  }
}

export class TextTransformService {
  constructor(private readonly provider: TextTransformProvider) {}

  async transform(request: TextTransformRequest): Promise<TextTransformResult> {
    const parsedRequest = textTransformRequestSchema.safeParse(request);
    if (!parsedRequest.success) {
      throw new TextTransformError(
        "AI_INPUT_TOO_LARGE",
        `AI transform request rejected before provider call: ${z.prettifyError(parsedRequest.error)}`,
        { cause: parsedRequest.error },
      );
    }
    let raw: unknown;
    try {
      raw = await this.provider.transform(structuredClone(parsedRequest.data));
    } catch (error) {
      if (error instanceof TextTransformError) throw error;
      throw new TextTransformError(
        "AI_UNAVAILABLE",
        `AI transform provider failed: ${error instanceof Error ? error.message : String(error)}`,
        { cause: error },
      );
    }
    const parsedResult = textTransformResultSchema.safeParse(raw);
    if (!parsedResult.success || parsedResult.data.task !== parsedRequest.data.task) {
      throw new TextTransformError(
        "AI_INVALID_RESPONSE",
        parsedResult.success
          ? `AI response task ${parsedResult.data.task} does not match ${parsedRequest.data.task}`
          : `AI response failed schema validation: ${z.prettifyError(parsedResult.error)}`,
        { cause: parsedResult.success ? undefined : parsedResult.error },
      );
    }
    return parsedResult.data;
  }
}

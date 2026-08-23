export const PIPELINE_ERROR_CODES = [
  "SOURCE_NOT_FOUND",
  "SOURCE_OUTSIDE_PROJECT",
  "ASSET_NOT_FOUND",
  "MARKDOWN_PARSE_FAILED",
  "HOMEBREWERY_RENDER_FAILED",
  "PAGINATION_FAILED",
  "PDF_EXPORT_FAILED",
  "PDF_VERIFY_FAILED",
  "COMFYUI_UNAVAILABLE",
  "COMFYUI_TIMEOUT",
  "COMFYUI_INVALID_WORKFLOW",
  "AI_UNAVAILABLE",
  "AI_INPUT_TOO_LARGE",
  "AI_INVALID_RESPONSE",
  "SOURCE_CHANGED",
  "JOB_LOCKED",
  "INTERNAL_ERROR",
] as const;

export type PipelineErrorCode = (typeof PIPELINE_ERROR_CODES)[number];

export interface PipelineErrorOptions extends ErrorOptions {
  jobId?: string;
  component?: string;
  stage?: string;
  logPath?: string;
}

export class PipelineError extends Error {
  readonly code: PipelineErrorCode;
  readonly jobId?: string;
  readonly component?: string;
  readonly stage?: string;
  readonly logPath?: string;

  constructor(code: PipelineErrorCode, message: string, options: PipelineErrorOptions = {}) {
    super(message, options);
    this.name = "PipelineError";
    this.code = code;
    if (options.jobId) this.jobId = options.jobId;
    if (options.component) this.component = options.component;
    if (options.stage) this.stage = options.stage;
    if (options.logPath) this.logPath = options.logPath;
  }

  static wrap(error: unknown, options: PipelineErrorOptions = {}) {
    if (error instanceof PipelineError) return error;
    return new PipelineError(
      "INTERNAL_ERROR",
      error instanceof Error ? error.message : String(error),
      { ...options, cause: error },
    );
  }

  toJSON() {
    return {
      name: this.name,
      code: this.code,
      message: this.message,
      ...(this.jobId ? { jobId: this.jobId } : {}),
      ...(this.component ? { component: this.component } : {}),
      ...(this.stage ? { stage: this.stage } : {}),
      ...(this.logPath ? { logPath: this.logPath } : {}),
    };
  }
}

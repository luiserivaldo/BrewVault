import { serializeHomebrewery, type DocumentIr } from "@homebrew-pipeline/markdown";
import {
  type DocumentRenderer,
  type LayoutMeasurement,
  type LayoutMeasurer,
} from "@homebrew-pipeline/renderer";
import { PipelineError } from "./errors.js";

export const MAX_PAGINATION_RETRIES = 10;

export interface PaginationPass {
  pass: number;
  markdown: string;
  html: string;
  measurement: LayoutMeasurement;
  previews: Buffer[];
}

export interface PaginateOptions {
  title?: string;
  assetRoot?: string;
  maxRetries?: number;
  onPass?: (pass: PaginationPass) => Promise<void>;
}

export interface PaginationResult {
  document: DocumentIr;
  markdown: string;
  html: string;
  passes: number;
  insertedBreaks: number;
}

export class PaginationService {
  constructor(
    private readonly renderer: DocumentRenderer,
    private readonly measurer: LayoutMeasurer,
  ) {}

  async paginate(document: DocumentIr, options: PaginateOptions = {}): Promise<PaginationResult> {
    const working = structuredClone(document);
    const maxRetries = options.maxRetries ?? MAX_PAGINATION_RETRIES;
    if (!Number.isInteger(maxRetries) || maxRetries < 0) {
      throw new PipelineError("PAGINATION_FAILED", "maxRetries must be a non-negative integer", {
        component: "pagination-service",
        stage: "render",
      });
    }
    let insertedBreaks = 0;
    const renderOptions = options.title ? { title: options.title } : {};

    for (let retry = 0; retry <= maxRetries; retry += 1) {
      const markdown = serializeHomebrewery(working, { blockMarkers: true });
      let html: string;
      let measured: Awaited<ReturnType<LayoutMeasurer["measure"]>>;
      try {
        html = await this.renderer.render(markdown, renderOptions);
        measured = await this.measurer.measure({
          html,
          ...(options.assetRoot ? { assetRoot: options.assetRoot } : {}),
        });
      } catch (error) {
        if (error instanceof PipelineError) throw error;
        throw new PipelineError(
          "PAGINATION_FAILED",
          `Layout measurement failed: ${error instanceof Error ? error.message : String(error)}`,
          { component: "pagination-service", stage: "render", cause: error },
        );
      }
      await options.onPass?.({
        pass: retry + 1,
        markdown,
        html,
        measurement: measured.measurement,
        previews: measured.previews,
      });

      const overflowIndex = measured.measurement.overflowBlockIndex;
      if (overflowIndex === undefined) {
        const finalMarkdown = serializeHomebrewery(working);
        const finalHtml = await this.renderer.render(finalMarkdown, renderOptions);
        return {
          document: working,
          markdown: finalMarkdown,
          html: finalHtml,
          passes: retry + 1,
          insertedBreaks,
        };
      }
      if (retry === maxRetries) {
        throw new PipelineError(
          "PAGINATION_FAILED",
          `Pagination still overflowed after ${maxRetries} retries (${retry + 1} measurement passes)`,
          { component: "pagination-service", stage: "render" },
        );
      }

      const node = working.children[overflowIndex];
      if (!node || node.type === "pageBreak") continue;
      if (overflowIndex === 0 || working.children[overflowIndex - 1]?.type === "pageBreak") {
        continue;
      }
      working.children.splice(overflowIndex, 0, { type: "pageBreak" });
      insertedBreaks += 1;
    }

    throw new PipelineError("PAGINATION_FAILED", "Pagination retry loop terminated unexpectedly", {
      component: "pagination-service",
      stage: "render",
    });
  }
}

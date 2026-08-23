import { PaginationService, PipelineError } from "@homebrew-pipeline/core";
import type { DocumentIr } from "@homebrew-pipeline/markdown";
import type { LayoutMeasurer } from "@homebrew-pipeline/renderer";
import { describe, expect, it, vi } from "vitest";

const document: DocumentIr = {
  version: 1,
  children: [
    { type: "heading", depth: 1, markdown: "# First" },
    { type: "paragraph", markdown: "First body" },
    {
      type: "pageBreak",
      position: {
        start: { line: 3, column: 1 },
        end: { line: 3, column: 6 },
      },
    },
    { type: "heading", depth: 1, markdown: "# Second" },
  ],
};

function measurement(overflowBlockIndex?: number) {
  return {
    measurement: {
      pages: [],
      ...(overflowBlockIndex === undefined ? {} : { overflowBlockIndex }),
    },
    previews: [],
  };
}

describe("deterministic pagination", () => {
  it("inserts a break at the measured block boundary and preserves explicit breaks", async () => {
    const render = vi.fn(async (markdown: string) => `<html>${markdown}</html>`);
    const measure = vi
      .fn<LayoutMeasurer["measure"]>()
      .mockResolvedValueOnce(measurement(1))
      .mockResolvedValueOnce(measurement());
    const passes: number[] = [];
    const result = await new PaginationService({ render }, { measure }).paginate(document, {
      onPass: async (pass) => void passes.push(pass.pass),
    });

    expect(result.insertedBreaks).toBe(1);
    expect(result.passes).toBe(2);
    expect(passes).toEqual([1, 2]);
    expect(result.document.children.filter((node) => node.type === "pageBreak")).toHaveLength(2);
    expect(
      result.document.children.find(
        (node) => node.type === "pageBreak" && node.position?.start.line === 3,
      ),
    ).toBeDefined();
    expect(result.markdown).toContain("# First\n\n\\page\n\nFirst body");
    expect(result.markdown).not.toContain("pipeline-block-marker");
  });

  it("reaches and reports the configured ceiling for a never-fits block", async () => {
    const render = vi.fn(async (markdown: string) => `<html>${markdown}</html>`);
    const measure = vi.fn<LayoutMeasurer["measure"]>().mockResolvedValue(measurement(0));
    const passes: number[] = [];

    await expect(
      new PaginationService({ render }, { measure }).paginate(
        { version: 1, children: [{ type: "paragraph", markdown: "Never fits" }] },
        { maxRetries: 3, onPass: async (pass) => void passes.push(pass.pass) },
      ),
    ).rejects.toMatchObject<Partial<PipelineError>>({
      code: "PAGINATION_FAILED",
      message: "Pagination still overflowed after 3 retries (4 measurement passes)",
    });
    expect(passes).toEqual([1, 2, 3, 4]);
    expect(measure).toHaveBeenCalledTimes(4);
  });
});

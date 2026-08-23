import { z } from "zod";
import { withRenderedPage } from "./render-browser.js";

const measuredBlockSchema = z.object({
  index: z.number().int().nonnegative(),
  top: z.number(),
  right: z.number(),
  bottom: z.number(),
  left: z.number(),
  overflowing: z.boolean(),
});

const measuredPageSchema = z.object({
  index: z.number().int().nonnegative(),
  top: z.number(),
  right: z.number(),
  bottom: z.number(),
  left: z.number(),
  blocks: z.array(measuredBlockSchema),
});

export const layoutMeasurementSchema = z.object({
  pages: z.array(measuredPageSchema),
  overflowBlockIndex: z.number().int().nonnegative().optional(),
});

export type LayoutMeasurement = z.infer<typeof layoutMeasurementSchema>;

export interface LayoutMeasurementResult {
  measurement: LayoutMeasurement;
  previews: Buffer[];
}

export interface MeasureLayoutInput {
  html: string;
  assetRoot?: string;
}

export interface LayoutMeasurer {
  measure(input: MeasureLayoutInput): Promise<LayoutMeasurementResult>;
}

export class PlaywrightLayoutMeasurer implements LayoutMeasurer {
  async measure(input: MeasureLayoutInput): Promise<LayoutMeasurementResult> {
    return withRenderedPage(input, async (page) => {
      const raw = await page.evaluate(() => {
        const sections = [...document.querySelectorAll<HTMLElement>(".page")];
        const pages = sections.map((section, index) => {
          const pageRect = section.getBoundingClientRect();
          const blocks = [...section.querySelectorAll<HTMLElement>("[data-pipeline-block]")].map(
            (marker) => {
              const blockIndex = Number(marker.dataset.pipelineBlock);
              const target = marker.nextElementSibling as HTMLElement | null;
              const rect = (target ?? marker).getBoundingClientRect();
              const tolerance = 0.5;
              return {
                index: blockIndex,
                top: rect.top,
                right: rect.right,
                bottom: rect.bottom,
                left: rect.left,
                overflowing:
                  rect.bottom > pageRect.bottom + tolerance ||
                  rect.right > pageRect.right + tolerance ||
                  rect.left < pageRect.left - tolerance,
              };
            },
          );
          return {
            index,
            top: pageRect.top,
            right: pageRect.right,
            bottom: pageRect.bottom,
            left: pageRect.left,
            blocks,
          };
        });
        const overflowBlockIndex = pages
          .flatMap((measuredPage) => measuredPage.blocks)
          .find((block) => block.overflowing)?.index;
        return { pages, ...(overflowBlockIndex === undefined ? {} : { overflowBlockIndex }) };
      });
      const measurement = layoutMeasurementSchema.parse(raw);
      const previews = await Promise.all(
        measurement.pages.map((_measuredPage, index) =>
          page.locator(".page").nth(index).screenshot({ type: "png" }),
        ),
      );
      return { measurement, previews };
    });
  }
}

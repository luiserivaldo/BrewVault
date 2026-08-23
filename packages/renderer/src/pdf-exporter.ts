import { withRenderedPage } from "./render-browser.js";

export interface ExportPdfInput {
  html: string;
  outputPath: string;
  assetRoot?: string;
}

export class PlaywrightPdfExporter {
  async export(input: ExportPdfInput): Promise<void> {
    await withRenderedPage(input, async (page) => {
      await page.pdf({
        path: input.outputPath,
        format: "Letter",
        printBackground: true,
        margin: { top: "0", right: "0", bottom: "0", left: "0" },
        preferCSSPageSize: false,
      });
    });
  }
}

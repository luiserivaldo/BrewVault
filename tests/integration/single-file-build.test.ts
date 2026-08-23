import { mkdir, readFile } from "node:fs/promises";
import path from "node:path";
import { describe, expect, it } from "vitest";
import {
  HomebreweryDocumentRenderer,
  PlaywrightPdfExporter,
  PopplerPdfVerifier,
} from "../../packages/renderer/src/index.js";

describe("single-file vertical slice", () => {
  it("creates repeatable verified Letter PDFs", async () => {
    const markdown = await readFile("tests/fixtures/basic/example.md", "utf8");
    const integrationDir = path.resolve("output/integration");
    await mkdir(integrationDir, { recursive: true });
    const renderer = new HomebreweryDocumentRenderer();
    const exporter = new PlaywrightPdfExporter();
    const verifier = new PopplerPdfVerifier();
    const html = await renderer.render(markdown, { title: "M1 integration fixture" });
    const texts: string[] = [];

    for (const name of ["example-first.pdf", "example-second.pdf"]) {
      const outputPath = path.join(integrationDir, name);
      await exporter.export({ html, outputPath });
      const result = await verifier.verify({ pdfPath: outputPath, expectedPaper: "letter" });
      expect(result.errors).toEqual([]);
      expect(result.pageCount).toBeGreaterThan(0);
      texts.push(result.text);
    }

    expect(texts[0]).toBe(texts[1]);
    expect(texts[0]).toContain("The Clockwork Orchard");
  }, 60_000);
});

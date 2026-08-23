import { describe, expect, it } from "vitest";
import { PopplerPdfVerifier, PortablePdfVerifier } from "../packages/renderer/src/index.js";

describe("PopplerPdfVerifier", () => {
  it("returns a structured failure for a missing PDF", async () => {
    const result = await new PopplerPdfVerifier().verify({
      pdfPath: "/tmp/homebrew-pipeline-definitely-missing.pdf",
      expectedPaper: "letter",
    });
    expect(result.valid).toBe(false);
    expect(result.errors).toContain("PDF does not exist");
  });
});

describe("PortablePdfVerifier", () => {
  it("returns the same structured failure without requiring Poppler", async () => {
    const result = await new PortablePdfVerifier().verify({
      pdfPath: "/tmp/homebrew-pipeline-definitely-missing.pdf",
      expectedPaper: "letter",
    });
    expect(result.valid).toBe(false);
    expect(result.errors).toContain("PDF does not exist");
  });
});

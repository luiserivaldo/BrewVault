import { describe, expect, it } from "vitest";
import { HomebreweryDocumentRenderer } from "../packages/renderer/src/index.js";

describe("HomebreweryDocumentRenderer", () => {
  it("renders through the pinned Homebrewery implementation", async () => {
    const html = await new HomebreweryDocumentRenderer().render(
      "# Renderer proof\n\nHomebrewery **works**.",
    );
    expect(html).toContain('<section class="page"');
    expect(html).toContain('<h1 id="renderer-proof">Renderer proof</h1>');
    expect(html).toContain("<strong>works</strong>");
  });
});

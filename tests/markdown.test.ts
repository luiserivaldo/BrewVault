import { readFile } from "node:fs/promises";
import { describe, expect, it } from "vitest";
import { parseObsidianMarkdown } from "../packages/markdown/src/index.js";

describe("Obsidian AST adapter", () => {
  it("normalizes wikilinks, image embeds, and explicit pages without touching code", async () => {
    const source = await readFile("tests/fixtures/obsidian-project/source.md", "utf8");
    const expected = JSON.parse(
      await readFile("tests/fixtures/obsidian-project/expected-ir.json", "utf8"),
    ) as { nodeTypes: string[]; image: { sourceText: string; displayOptions: string[] } };
    const document = parseObsidianMarkdown(source, "source.md");

    expect(document.children.map((node) => node.type)).toEqual(expected.nodeTypes);
    const firstParagraph = document.children[1];
    expect(firstParagraph?.type).toBe("paragraph");
    if (firstParagraph?.type === "paragraph") {
      expect(firstParagraph.markdown).toContain("[Brass Owl]");
      expect(firstParagraph.markdown).toContain("[orchard records]");
      expect(firstParagraph.markdown).not.toContain("[[Brass Owl]]");
    }
    const inlineCode = document.children[2];
    expect(inlineCode?.type).toBe("paragraph");
    if (inlineCode?.type === "paragraph") expect(inlineCode.markdown).toContain("`[[not a link]]`");
    const fencedCode = document.children[3];
    expect(fencedCode).toMatchObject({ type: "codeBlock", value: "[[not a link]]" });
    const image = document.children.find((node) => node.type === "image");
    expect(image).toMatchObject(expected.image);
    expect(document.children.some((node) => node.type === "pageBreak")).toBe(true);
  });
});

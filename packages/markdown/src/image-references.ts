import type { Image, Root, Text } from "mdast";
import remarkGfm from "remark-gfm";
import remarkParse from "remark-parse";
import { unified } from "unified";
import { visit } from "unist-util-visit";

const OBSIDIAN_TOKEN = /!\[\[([^\]\n]+)\]\]/g;

export interface MarkdownImageReference {
  syntax: "obsidian" | "markdown";
  target: string;
  alt?: string;
  displayOptions: string[];
  startOffset: number;
  endOffset: number;
}

export function extractMarkdownImageReferences(source: string): MarkdownImageReference[] {
  const tree = unified().use(remarkParse).use(remarkGfm).parse(source) as Root;
  const references: MarkdownImageReference[] = [];

  visit(tree, "image", (node: Image) => {
    const startOffset = node.position?.start.offset;
    const endOffset = node.position?.end.offset;
    if (startOffset === undefined || endOffset === undefined) return;
    references.push({
      syntax: "markdown",
      target: node.url,
      ...(node.alt ? { alt: node.alt } : {}),
      displayOptions: [],
      startOffset,
      endOffset,
    });
  });

  visit(tree, "text", (node: Text) => {
    const nodeOffset = node.position?.start.offset;
    if (nodeOffset === undefined || !node.value.includes("![[")) return;
    for (const match of node.value.matchAll(OBSIDIAN_TOKEN)) {
      const body = match[1] ?? "";
      const [target = "", ...displayOptions] = body.split("|").map((value) => value.trim());
      references.push({
        syntax: "obsidian",
        target,
        alt: target,
        displayOptions,
        startOffset: nodeOffset + match.index,
        endOffset: nodeOffset + match.index + match[0].length,
      });
    }
  });

  return references.sort((left, right) => left.startOffset - right.startOffset);
}

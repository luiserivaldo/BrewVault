import type { DocumentIr, ImageNode } from "./ir.js";

function serializeImage(node: ImageNode) {
  if (!node.resolvedPath) {
    throw new Error(`Image has not been resolved through an ImageProvider: ${node.sourceText}`);
  }
  const alt = (node.alt ?? node.sourceText).replaceAll("]", "\\]");
  const numericWidth = node.displayOptions?.find((option) => /^\d+$/.test(option));
  const style = numericWidth ? `{width:${numericWidth}px}` : "";
  return `![${alt}](${node.resolvedPath})${style}`;
}

export function serializeHomebrewery(document: DocumentIr): string {
  return document.children
    .map((node) => {
      switch (node.type) {
        case "heading":
        case "paragraph":
        case "list":
        case "table":
          return node.markdown;
        case "image":
          return serializeImage(node);
        case "codeBlock": {
          const language = node.language ?? "";
          const meta = node.meta ? ` ${node.meta}` : "";
          return `\`\`\`${language}${meta}\n${node.value}\n\`\`\``;
        }
        case "rawHtml":
        case "homebreweryBlock":
          return node.value;
        case "pageBreak":
          return "\\page";
      }
    })
    .join("\n\n");
}

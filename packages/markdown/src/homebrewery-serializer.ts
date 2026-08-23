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

export interface SerializeHomebreweryOptions {
  blockMarkers?: boolean;
}

export function serializeHomebrewery(
  document: DocumentIr,
  options: SerializeHomebreweryOptions = {},
): string {
  return document.children
    .map((node, index) => {
      let serialized: string;
      switch (node.type) {
        case "heading":
        case "paragraph":
        case "list":
        case "table":
          serialized = node.markdown;
          break;
        case "image":
          serialized = serializeImage(node);
          break;
        case "codeBlock": {
          const language = node.language ?? "";
          const meta = node.meta ? ` ${node.meta}` : "";
          serialized = `\`\`\`${language}${meta}\n${node.value}\n\`\`\``;
          break;
        }
        case "rawHtml":
        case "homebreweryBlock":
          serialized = node.value;
          break;
        case "pageBreak":
          return "\\page";
      }
      return options.blockMarkers
        ? `<div class="pipeline-block-marker" data-pipeline-block="${index}"></div>\n\n${serialized}`
        : serialized;
    })
    .join("\n\n");
}

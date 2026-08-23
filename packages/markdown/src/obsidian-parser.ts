import { gfmToMarkdown } from "mdast-util-gfm";
import { toMarkdown } from "mdast-util-to-markdown";
import type {
  Content,
  Image,
  Link,
  Paragraph,
  PhrasingContent,
  Root,
  RootContent,
  Text,
} from "mdast";
import remarkGfm from "remark-gfm";
import remarkParse from "remark-parse";
import { unified } from "unified";
import { visit } from "unist-util-visit";
import type { Node, Parent } from "unist";
import type { DocumentIr, DocumentNode, ImageNode, ParagraphNode, SourcePosition } from "./ir.js";

const OBSIDIAN_TOKEN = /(!)?\[\[([^\]\n]+)\]\]/g;
const OBSIDIAN_IMAGE_SCHEME = "obsidian-asset:";

function positionOf(node: Node): SourcePosition | undefined {
  if (!node.position) return undefined;
  return {
    start: {
      line: node.position.start.line,
      column: node.position.start.column,
      ...(node.position.start.offset === undefined ? {} : { offset: node.position.start.offset }),
    },
    end: {
      line: node.position.end.line,
      column: node.position.end.column,
      ...(node.position.end.offset === undefined ? {} : { offset: node.position.end.offset }),
    },
  };
}

function splitObsidianText(node: Text): PhrasingContent[] {
  const output: PhrasingContent[] = [];
  let cursor = 0;
  for (const match of node.value.matchAll(OBSIDIAN_TOKEN)) {
    const index = match.index;
    if (index > cursor) output.push({ type: "text", value: node.value.slice(cursor, index) });
    const embed = match[1] === "!";
    const body = match[2] ?? "";
    const [target = "", ...displayOptions] = body.split("|").map((part) => part.trim());
    if (embed) {
      const image: Image = {
        type: "image",
        url: `${OBSIDIAN_IMAGE_SCHEME}${encodeURIComponent(target)}`,
        alt: target,
        data: { displayOptions },
      };
      output.push(image);
    } else {
      const alias = displayOptions[0] || target.split("#").at(-1) || target;
      const link: Link = {
        type: "link",
        url: target,
        children: [{ type: "text", value: alias }],
      };
      output.push(link);
    }
    cursor = index + match[0].length;
  }
  if (cursor < node.value.length) output.push({ type: "text", value: node.value.slice(cursor) });
  return output.length ? output : [node];
}

function transformObsidianText(tree: Root) {
  visit(tree, "text", (node: Text, index, parent) => {
    if (index === undefined || !parent || !node.value.includes("[[")) return;
    const replacement = splitObsidianText(node);
    if (replacement.length === 1 && replacement[0] === node) return;
    (parent as Parent & { children: Content[] }).children.splice(index, 1, ...replacement);
    return index + replacement.length;
  });
}

function markdownFor(node: RootContent | Paragraph) {
  return toMarkdown(node, { extensions: [gfmToMarkdown()] }).trim();
}

function paragraphNodes(node: Paragraph): DocumentNode[] {
  if (
    node.children.length === 1 &&
    node.children[0]?.type === "text" &&
    node.children[0].value.trim() === "\\page"
  ) {
    return [{ type: "pageBreak", position: positionOf(node) }];
  }

  const fullMarkdown = markdownFor(node);
  if (fullMarkdown.startsWith("{{") && fullMarkdown.endsWith("}}")) {
    return [{ type: "homebreweryBlock", value: fullMarkdown, position: positionOf(node) }];
  }

  const output: DocumentNode[] = [];
  let phrasing: PhrasingContent[] = [];
  const flushParagraph = () => {
    if (!phrasing.length) return;
    const paragraph: Paragraph = { type: "paragraph", children: phrasing };
    const markdown = markdownFor(paragraph);
    if (markdown) {
      const normalized: ParagraphNode = {
        type: "paragraph",
        markdown,
        position: positionOf(node),
      };
      output.push(normalized);
    }
    phrasing = [];
  };

  for (const child of node.children) {
    if (child.type !== "image" || !child.url.startsWith(OBSIDIAN_IMAGE_SCHEME)) {
      phrasing.push(child);
      continue;
    }
    flushParagraph();
    const sourceText = decodeURIComponent(child.url.slice(OBSIDIAN_IMAGE_SCHEME.length));
    const imageData = child.data as { displayOptions?: unknown[] } | undefined;
    const displayOptions = Array.isArray(imageData?.displayOptions)
      ? imageData.displayOptions.filter((value): value is string => typeof value === "string")
      : [];
    const image: ImageNode = {
      type: "image",
      sourceText,
      alt: child.alt || sourceText,
      displayOptions,
      role: "inline",
      position: positionOf(child),
    };
    output.push(image);
  }
  flushParagraph();
  return output;
}

function normalizeNode(node: RootContent): DocumentNode[] {
  const position = positionOf(node);
  switch (node.type) {
    case "heading":
      return [
        {
          type: "heading",
          depth: node.depth,
          markdown: markdownFor(node),
          position,
        },
      ];
    case "paragraph":
      return paragraphNodes(node);
    case "list":
      return [
        { type: "list", ordered: Boolean(node.ordered), markdown: markdownFor(node), position },
      ];
    case "table":
      return [{ type: "table", markdown: markdownFor(node), position }];
    case "code":
      return [
        {
          type: "codeBlock",
          value: node.value,
          ...(node.lang ? { language: node.lang } : {}),
          ...(node.meta ? { meta: node.meta } : {}),
          position,
        },
      ];
    case "html":
      return [{ type: "rawHtml", value: node.value, position }];
    default:
      return [{ type: "paragraph", markdown: markdownFor(node), position }];
  }
}

export function parseObsidianMarkdown(source: string, sourcePath?: string): DocumentIr {
  const tree = unified().use(remarkParse).use(remarkGfm).parse(source) as Root;
  transformObsidianText(tree);
  return {
    version: 1,
    ...(sourcePath ? { sourcePath } : {}),
    children: tree.children.flatMap(normalizeNode),
  };
}

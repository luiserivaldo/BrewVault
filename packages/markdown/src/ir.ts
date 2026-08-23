export interface SourcePoint {
  line: number;
  column: number;
  offset?: number;
}

export interface SourcePosition {
  start: SourcePoint;
  end: SourcePoint;
}

interface PositionedNode {
  position?: SourcePosition | undefined;
}

export interface HeadingNode extends PositionedNode {
  type: "heading";
  depth: 1 | 2 | 3 | 4 | 5 | 6;
  markdown: string;
}

export interface ParagraphNode extends PositionedNode {
  type: "paragraph";
  markdown: string;
}

export interface ListNode extends PositionedNode {
  type: "list";
  ordered: boolean;
  markdown: string;
}

export interface TableNode extends PositionedNode {
  type: "table";
  markdown: string;
}

export interface ImageNode extends PositionedNode {
  type: "image";
  sourceText: string;
  resolvedPath?: string;
  alt?: string;
  displayOptions?: string[];
  role?: "cover" | "inline";
  checksum?: string;
}

export interface CodeBlockNode extends PositionedNode {
  type: "codeBlock";
  language?: string;
  meta?: string;
  value: string;
}

export interface RawHtmlNode extends PositionedNode {
  type: "rawHtml";
  value: string;
}

export interface PageBreakNode extends PositionedNode {
  type: "pageBreak";
}

export interface HomebreweryBlockNode extends PositionedNode {
  type: "homebreweryBlock";
  value: string;
}

export type DocumentNode =
  | HeadingNode
  | ParagraphNode
  | ListNode
  | TableNode
  | ImageNode
  | CodeBlockNode
  | RawHtmlNode
  | PageBreakNode
  | HomebreweryBlockNode;

export interface DocumentIr {
  version: 1;
  sourcePath?: string;
  children: DocumentNode[];
}

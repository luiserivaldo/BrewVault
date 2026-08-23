import { createHash } from "node:crypto";
import { copyFile, mkdir, open, readFile, readdir, rename, stat } from "node:fs/promises";
import path from "node:path";
import type { DocumentIr, ImageNode } from "@homebrew-pipeline/markdown";

const SUPPORTED_EXTENSIONS = new Set([".png", ".jpg", ".jpeg", ".gif", ".webp", ".svg"]);
const EXCLUDED_DIRECTORIES = new Set([".git", ".obsidian", ".trash", ".homebrew-pipeline"]);

export interface ImageRequest {
  requestedPath: string;
  sourceFile: string;
  projectRoot: string;
  assetRoots: string[];
  destinationRoot: string;
}

export interface ImageResult {
  sourcePath: string;
  installedPath: string;
  canonicalReference: string;
  checksum: string;
}

export interface ImageProvider {
  provide(request: ImageRequest): Promise<ImageResult>;
}

function isWithin(root: string, candidate: string) {
  const relative = path.relative(root, candidate);
  return relative === "" || (!relative.startsWith("..") && !path.isAbsolute(relative));
}

async function walkImages(root: string): Promise<string[]> {
  const files: string[] = [];
  let entries;
  try {
    entries = await readdir(root, { withFileTypes: true });
  } catch {
    return files;
  }
  for (const entry of entries) {
    if (entry.isSymbolicLink()) continue;
    const target = path.join(root, entry.name);
    if (entry.isDirectory()) {
      if (!EXCLUDED_DIRECTORIES.has(entry.name)) files.push(...(await walkImages(target)));
    } else if (entry.isFile() && SUPPORTED_EXTENSIONS.has(path.extname(entry.name).toLowerCase())) {
      files.push(target);
    }
  }
  return files;
}

async function validateImage(filePath: string) {
  const extension = path.extname(filePath).toLowerCase();
  if (!SUPPORTED_EXTENSIONS.has(extension))
    throw new Error(`Unsupported image format: ${extension}`);
  const handle = await open(filePath, "r");
  try {
    const buffer = Buffer.alloc(16);
    const { bytesRead } = await handle.read(buffer, 0, buffer.length, 0);
    const header = buffer.subarray(0, bytesRead);
    const valid =
      (extension === ".png" &&
        header.subarray(0, 8).equals(Buffer.from("89504e470d0a1a0a", "hex"))) ||
      ((extension === ".jpg" || extension === ".jpeg") &&
        header.subarray(0, 3).equals(Buffer.from("ffd8ff", "hex"))) ||
      (extension === ".gif" &&
        ["GIF87a", "GIF89a"].includes(header.subarray(0, 6).toString("ascii"))) ||
      (extension === ".webp" &&
        header.subarray(0, 4).toString("ascii") === "RIFF" &&
        header.subarray(8, 12).toString("ascii") === "WEBP") ||
      (extension === ".svg" &&
        /<svg[\s>]/i.test((await readFile(filePath, "utf8")).slice(0, 2048)));
    if (!valid) throw new Error(`Image contents do not match supported format: ${filePath}`);
  } finally {
    await handle.close();
  }
}

function normalizedLookup(value: string) {
  return value.replaceAll("\\", "/").replace(/^\.\//, "").toLocaleLowerCase("en-US");
}

async function resolveSource(request: ImageRequest) {
  const requested = request.requestedPath.replaceAll("\\", path.sep);
  const localCandidate = path.resolve(path.dirname(request.sourceFile), requested);
  if (isWithin(request.projectRoot, localCandidate)) {
    try {
      if ((await stat(localCandidate)).isFile()) return localCandidate;
    } catch {
      // Continue into the configured asset index.
    }
  }

  const images = (await Promise.all(request.assetRoots.map(walkImages))).flat();
  const requestedKey = normalizedLookup(requested);
  const requestedBase = path.basename(requestedKey, path.extname(requestedKey));
  const exact = images.filter((image) =>
    request.assetRoots.some(
      (root) => normalizedLookup(path.relative(root, image)) === requestedKey,
    ),
  );
  const basename = images.filter((image) => {
    const imageName = path.basename(image).toLocaleLowerCase("en-US");
    return (
      imageName === path.basename(requestedKey) ||
      path.basename(imageName, path.extname(imageName)) === requestedBase
    );
  });
  const matches = exact.length ? exact : [...new Set(basename)];
  if (matches.length === 0) throw new Error(`Local image not found: ${request.requestedPath}`);
  if (matches.length > 1) {
    throw new Error(
      `Local image reference is ambiguous: ${request.requestedPath} (${matches.join(", ")})`,
    );
  }
  return matches[0]!;
}

export class ManualImageProvider implements ImageProvider {
  async provide(request: ImageRequest): Promise<ImageResult> {
    const sourcePath = await resolveSource(request);
    await validateImage(sourcePath);
    const contents = await readFile(sourcePath);
    const checksum = createHash("sha256").update(contents).digest("hex");
    const safeName = path.basename(sourcePath).replace(/[^a-zA-Z0-9._-]+/g, "-");
    const installedName = `${checksum.slice(0, 12)}-${safeName}`;
    const installedPath = path.join(request.destinationRoot, installedName);
    await mkdir(request.destinationRoot, { recursive: true });
    try {
      await stat(installedPath);
    } catch {
      const temporary = `${installedPath}.${process.pid}.tmp`;
      await copyFile(sourcePath, temporary);
      await rename(temporary, installedPath);
    }
    return {
      sourcePath,
      installedPath,
      canonicalReference: `/pipeline-assets/${encodeURIComponent(installedName)}`,
      checksum,
    };
  }
}

export async function resolveDocumentImages(
  document: DocumentIr,
  provider: ImageProvider,
  context: Omit<ImageRequest, "requestedPath">,
) {
  const children = await Promise.all(
    document.children.map(async (node) => {
      if (node.type !== "image") return node;
      const result = await provider.provide({ ...context, requestedPath: node.sourceText });
      const resolved: ImageNode = {
        ...node,
        resolvedPath: result.canonicalReference,
        checksum: result.checksum,
      };
      return resolved;
    }),
  );
  return { ...document, children } satisfies DocumentIr;
}

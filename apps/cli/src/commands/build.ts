import { mkdir, readFile } from "node:fs/promises";
import path from "node:path";
import { assertSourceAllowed, findProjectConfig } from "@homebrew-pipeline/core";
import { ManualImageProvider, resolveDocumentImages } from "@homebrew-pipeline/images";
import { parseObsidianMarkdown, serializeHomebrewery } from "@homebrew-pipeline/markdown";
import {
  HomebreweryDocumentRenderer,
  PlaywrightPdfExporter,
  PopplerPdfVerifier,
} from "@homebrew-pipeline/renderer";

export async function buildDocument(sourceArgument: string, outputArgument?: string) {
  const sourcePath = path.resolve(sourceArgument);
  if (path.extname(sourcePath).toLowerCase() !== ".md") {
    throw new Error(`Source must be a Markdown file: ${sourcePath}`);
  }

  const markdown = await readFile(sourcePath, "utf8");
  const project = await findProjectConfig(sourcePath);
  const sourceRelative = project ? assertSourceAllowed(sourcePath, project) : undefined;
  const outputPath = outputArgument
    ? path.resolve(outputArgument)
    : project && sourceRelative
      ? path.join(project.resolvedOutputRoot, sourceRelative.replace(/\.md$/i, ".pdf"))
      : path.resolve("output", `${path.basename(sourcePath, path.extname(sourcePath))}.pdf`);
  await mkdir(path.dirname(outputPath), { recursive: true });

  let renderableMarkdown = markdown;
  let assetRoot: string | undefined;
  if (project?.markdown.obsidian) {
    const parsed = parseObsidianMarkdown(markdown, sourcePath);
    assetRoot = outputArgument
      ? path.join(path.dirname(outputPath), "assets")
      : path.join(project.resolvedOutputRoot, "assets");
    const withImages = await resolveDocumentImages(parsed, new ManualImageProvider(), {
      sourceFile: sourcePath,
      projectRoot: project.projectRoot,
      assetRoots: project.resolvedAssetRoots,
      destinationRoot: assetRoot,
    });
    renderableMarkdown = serializeHomebrewery(withImages);
  }

  const renderer = new HomebreweryDocumentRenderer();
  const exporter = new PlaywrightPdfExporter();
  const verifier = new PopplerPdfVerifier();
  const html = await renderer.render(renderableMarkdown, { title: path.basename(sourcePath) });
  await exporter.export({ html, outputPath, ...(assetRoot ? { assetRoot } : {}) });
  const verification = await verifier.verify({ pdfPath: outputPath, expectedPaper: "letter" });

  if (!verification.valid) {
    throw new Error(`PDF verification failed: ${verification.errors.join("; ")}`);
  }

  return { sourcePath, outputPath, verification };
}

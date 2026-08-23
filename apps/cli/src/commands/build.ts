import { mkdir, readFile } from "node:fs/promises";
import path from "node:path";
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
  const outputPath = outputArgument
    ? path.resolve(outputArgument)
    : path.resolve("output", `${path.basename(sourcePath, path.extname(sourcePath))}.pdf`);
  await mkdir(path.dirname(outputPath), { recursive: true });

  const renderer = new HomebreweryDocumentRenderer();
  const exporter = new PlaywrightPdfExporter();
  const verifier = new PopplerPdfVerifier();
  const html = await renderer.render(markdown, { title: path.basename(sourcePath) });
  await exporter.export({ html, outputPath });
  const verification = await verifier.verify({ pdfPath: outputPath, expectedPaper: "letter" });

  if (!verification.valid) {
    throw new Error(`PDF verification failed: ${verification.errors.join("; ")}`);
  }

  return { sourcePath, outputPath, verification };
}

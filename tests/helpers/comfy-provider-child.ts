import { writeFile } from "node:fs/promises";
import path from "node:path";
import {
  ComfyUiImageProvider,
  resolveDocumentImages,
  type ComfyUiConfig,
} from "../../packages/images/src/index.js";
import type { DocumentIr } from "../../packages/markdown/src/index.js";

const [url, workflowPath, destinationRoot, resumeStatePath, resultPath] = process.argv.slice(2);
if (!url || !workflowPath || !destinationRoot || !resumeStatePath || !resultPath) {
  throw new Error("Expected URL, workflow, destination, resume state, and result arguments");
}

const config: ComfyUiConfig = {
  provider: "comfyui",
  url,
  workflow: workflowPath,
  timeoutSeconds: 30,
  pollIntervalMs: 25,
  nodes: { prompt: "1", seed: "2", filenamePrefix: "3" },
};
const provider = new ComfyUiImageProvider({
  config,
  workflowPath,
  prompt: "a clockwork owl in an orchard",
  seed: 42,
  filenamePrefix: "resume-test",
  resumeStatePath,
});
const document: DocumentIr = {
  version: 1,
  sourcePath: path.join(path.dirname(workflowPath), "source.md"),
  children: [
    {
      type: "image",
      alt: "generated owl",
      sourceText: "generated.png",
      position: { line: 1, column: 1 },
    },
  ],
};
const resolved = await resolveDocumentImages(document, provider, {
  sourceFile: document.sourcePath,
  projectRoot: path.dirname(workflowPath),
  assetRoots: [],
  destinationRoot,
});
await writeFile(resultPath, `${JSON.stringify(resolved, null, 2)}\n`);

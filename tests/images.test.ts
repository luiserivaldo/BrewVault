import { mkdtemp, readFile } from "node:fs/promises";
import { createHash } from "node:crypto";
import os from "node:os";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { ManualImageProvider } from "../packages/images/src/index.js";

describe("ManualImageProvider", () => {
  it("resolves case-insensitively, validates, checksums, and installs predictably", async () => {
    const projectRoot = path.resolve("tests/fixtures/obsidian-project");
    const sourceFile = path.join(projectRoot, "source.md");
    const assetRoot = path.join(projectRoot, "Images");
    const destinationRoot = await mkdtemp(path.join(os.tmpdir(), "pipeline-assets-"));
    const result = await new ManualImageProvider().provide({
      requestedPath: "CLOCKWORK-OWL",
      sourceFile,
      projectRoot,
      assetRoots: [assetRoot],
      destinationRoot,
    });
    const expectedHash = createHash("sha256")
      .update(await readFile(path.join(assetRoot, "clockwork-owl.svg")))
      .digest("hex");
    expect(result.checksum).toBe(expectedHash);
    expect(result.installedPath).toContain(expectedHash.slice(0, 12));
    expect(result.canonicalReference).toMatch(/^\/pipeline-assets\//);
    expect(await readFile(result.installedPath, "utf8")).toContain("<svg");
  });
});

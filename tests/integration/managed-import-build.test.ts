import { createHash } from "node:crypto";
import { access, mkdir, mkdtemp, readFile, writeFile } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { BuildService, ManagedWorkspaceService } from "@homebrew-pipeline/core";
import { describe, expect, it } from "vitest";

const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="40" height="40"><rect width="40" height="40" fill="#335d46"/></svg>`;

describe("managed-file import and build", () => {
  it("builds both imported image syntaxes without copying sibling Markdown or changing originals", async () => {
    const root = await mkdtemp(path.join(os.tmpdir(), "brewvault-managed-build-"));
    const sourceRoot = path.join(root, "Source Folder");
    await mkdir(path.join(sourceRoot, "images"), { recursive: true });
    const sourcePath = path.join(sourceRoot, "One Document.md");
    const source = `# Managed Build

The selected document keeps both local images.

![[obsidian.svg|120]]

![Standard image](images/standard.svg)
`;
    await Promise.all([
      writeFile(sourcePath, source),
      writeFile(path.join(sourceRoot, "Sibling.md"), "# Do not import\n"),
      writeFile(path.join(sourceRoot, "obsidian.svg"), svg),
      writeFile(path.join(sourceRoot, "images/standard.svg"), svg),
    ]);
    const originalHash = createHash("sha256")
      .update(await readFile(sourcePath))
      .digest("hex");
    const appDataRoot = path.join(root, "App Data");
    const imported = await new ManagedWorkspaceService(appDataRoot).importFile({
      sourcePath,
      workspaceId: "managed-build",
    });

    expect(imported.manifest.assets).toHaveLength(2);
    expect(imported.manifest.warnings).toEqual([]);
    await expect(access(path.join(imported.workspaceRoot, "Source/Sibling.md"))).rejects.toThrow();
    const result = await new BuildService().build(imported.sourceFile, undefined, {
      stateRoot: path.join(appDataRoot, "projects/managed-build/state"),
    });

    expect(result.verification.valid).toBe(true);
    expect(result.verification.text).toContain("Managed Build");
    expect(result.outputPath).toBe(path.join(imported.workspaceRoot, "PDF/One-Document.pdf"));
    expect(
      createHash("sha256")
        .update(await readFile(sourcePath))
        .digest("hex"),
    ).toBe(originalHash);
  }, 15_000);
});

import { createHash } from "node:crypto";
import {
  access,
  mkdir,
  mkdtemp,
  readFile,
  readdir,
  stat,
  symlink,
  writeFile,
} from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { describe, expect, it } from "vitest";
import {
  ManagedWorkspaceService,
  ProjectRegistry,
  loadProjectConfig,
} from "../packages/core/src/index.js";

const png = Buffer.from("89504e470d0a1a0a", "hex");

function sha256(contents: Buffer | string) {
  return createHash("sha256").update(contents).digest("hex");
}

async function fixture() {
  const root = await mkdtemp(path.join(os.tmpdir(), "brewvault-managed-"));
  const sourceRoot = path.join(root, "Selected Folder");
  await Promise.all(
    ["images", "duplicates/a", "duplicates/b"].map((directory) =>
      mkdir(path.join(sourceRoot, directory), { recursive: true }),
    ),
  );
  const markdown = `# Imported

![[obsidian.png|300]]

![Standard](images/standard.png)

![[duplicate.png]]

![[missing.png]]

![Remote](https://example.com/remote.png)

![Unsupported](bad.tiff)

![Bad contents](broken.png)
`;
  const sourcePath = path.join(sourceRoot, "Selected File.md");
  await Promise.all([
    writeFile(sourcePath, markdown),
    writeFile(path.join(sourceRoot, "Sibling.md"), "# Must not be imported\n"),
    writeFile(path.join(sourceRoot, "obsidian.png"), png),
    writeFile(path.join(sourceRoot, "images/standard.png"), png),
    writeFile(path.join(sourceRoot, "duplicates/a/duplicate.png"), png),
    writeFile(path.join(sourceRoot, "duplicates/b/duplicate.png"), png),
    writeFile(path.join(sourceRoot, "bad.tiff"), "unsupported"),
    writeFile(path.join(sourceRoot, "broken.png"), "not a png"),
  ]);
  return { root, sourceRoot, sourcePath, markdown };
}

describe("ManagedWorkspaceService", () => {
  it("imports one Markdown file, resolves both image syntaxes, and preserves warnings", async () => {
    const { root, sourceRoot, sourcePath, markdown } = await fixture();
    const sourceHash = sha256(await readFile(sourcePath));
    const assetHashes = new Map(
      await Promise.all(
        [
          "obsidian.png",
          "images/standard.png",
          "duplicates/a/duplicate.png",
          "duplicates/b/duplicate.png",
          "bad.tiff",
          "broken.png",
        ].map(async (relative) => {
          const filePath = path.join(sourceRoot, relative);
          return [filePath, sha256(await readFile(filePath))] as const;
        }),
      ),
    );
    const service = new ManagedWorkspaceService(
      path.join(root, "app data"),
      () => new Date("2026-08-24T01:02:03.000Z"),
    );
    const imported = await service.importFile({ sourcePath, workspaceId: "selected-file" });

    expect((await loadProjectConfig(imported.configPath)).resolvedSourceRoot).toBe(
      path.join(imported.workspaceRoot, "Source"),
    );
    expect(imported.manifest.documents).toHaveLength(1);
    expect(imported.manifest.source.sha256).toBe(sourceHash);
    expect(imported.manifest.assets).toHaveLength(2);
    expect(new Set(imported.manifest.warnings.map((warning) => warning.code))).toEqual(
      new Set(["ambiguous-image", "unresolved-image", "remote-image", "unsupported-image"]),
    );
    await expect(access(path.join(imported.workspaceRoot, "Source/Sibling.md"))).rejects.toThrow();
    expect(await readFile(sourcePath, "utf8")).toBe(markdown);
    expect(sha256(await readFile(sourcePath))).toBe(sourceHash);
    for (const [assetPath, before] of assetHashes) {
      expect(sha256(await readFile(assetPath))).toBe(before);
    }

    const managed = await readFile(imported.sourceFile, "utf8");
    for (const asset of imported.manifest.assets) {
      const installedName = path.basename(asset.managedPath);
      expect(managed).toContain(`![[${installedName}`);
      expect(await readFile(path.join(imported.workspaceRoot, asset.managedPath))).toEqual(png);
    }
    expect(managed).toContain("![[duplicate.png]]");
    expect(managed).toContain("https://example.com/remote.png");
    expect(imported.manifest.createdAt).toBe("2026-08-24T01:02:03.000Z");
    if (process.platform !== "win32") {
      expect((await stat(imported.workspaceRoot)).mode & 0o777).toBe(0o700);
      expect((await stat(path.join(imported.workspaceRoot, "Source"))).mode & 0o777).toBe(0o700);
      expect((await stat(imported.sourceFile)).mode & 0o777).toBe(0o600);
      expect((await stat(path.join(imported.workspaceRoot, "workspace.json"))).mode & 0o777).toBe(
        0o600,
      );
    }
  });

  it("keeps or explicitly deletes only a validated managed workspace", async () => {
    const { root, sourcePath } = await fixture();
    const appDataRoot = path.join(root, "app-data");
    const service = new ManagedWorkspaceService(appDataRoot);
    const imported = await service.importFile({ sourcePath, workspaceId: "removal-test" });
    const registry = new ProjectRegistry(path.join(root, "sources.json"), appDataRoot);
    await registry.add({
      id: "managed",
      root: imported.workspaceRoot,
      readOnly: false,
      kind: "managed",
      workspaceId: imported.workspaceId,
    });

    await registry.remove("managed");
    expect((await stat(imported.workspaceRoot)).isDirectory()).toBe(true);
    await expect(service.deleteWorkspace(imported.workspaceRoot, false)).rejects.toThrow(
      "explicit confirmation",
    );
    await service.deleteWorkspace(imported.workspaceRoot, true);
    await expect(access(imported.workspaceRoot)).rejects.toThrow();
    await expect(service.deleteWorkspace(root, true)).rejects.toThrow();
  });

  it("rejects an app-data workspaces symlink that redirects imports elsewhere", async () => {
    const { root, sourcePath } = await fixture();
    const appDataRoot = path.join(root, "app-data-link");
    const outside = path.join(root, "outside");
    await Promise.all([mkdir(appDataRoot), mkdir(outside)]);
    await symlink(outside, path.join(appDataRoot, "workspaces"));

    await expect(
      new ManagedWorkspaceService(appDataRoot).importFile({ sourcePath, workspaceId: "escape" }),
    ).rejects.toThrow("workspaces directory escapes app data");
    expect(await readdir(outside)).toEqual([]);
  });
});

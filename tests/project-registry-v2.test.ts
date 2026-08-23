import { mkdir, mkdtemp, readFile, writeFile } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { DEFAULT_PROJECT_CONFIG, ProjectRegistry } from "../packages/core/src/index.js";

async function configuredProject(parent: string, name: string) {
  const root = path.join(parent, name);
  await mkdir(path.join(root, ".homebrew-pipeline"), { recursive: true });
  await writeFile(
    path.join(root, ".homebrew-pipeline/config.json"),
    `${JSON.stringify(DEFAULT_PROJECT_CONFIG)}\n`,
  );
  return root;
}

describe("ProjectRegistry v2", () => {
  it("loads a v1 registry and writes the migrated v2 state on update", async () => {
    const parent = await mkdtemp(path.join(os.tmpdir(), "brewvault-registry-v1-"));
    const root = await configuredProject(parent, "Legacy Project");
    const registryPath = path.join(parent, "sources.json");
    await writeFile(
      registryPath,
      `${JSON.stringify({
        version: 1,
        sources: [{ id: "legacy", root, readOnly: true }],
      })}\n`,
    );
    const registry = new ProjectRegistry(registryPath, path.join(parent, "app-data"));

    expect(await registry.entries()).toEqual([
      expect.objectContaining({ id: "legacy", kind: "linked", displayName: "legacy" }),
    ]);
    await registry.updateState({ activeProjectId: "legacy", recentDocument: "Guide.md" });

    const stored = JSON.parse(await readFile(registryPath, "utf8"));
    expect(stored).toMatchObject({
      version: 2,
      activeProjectId: "legacy",
      recentDocuments: [{ projectId: "legacy", file: "Guide.md" }],
    });
  });

  it("resolves a stable per-project app-data state root when configured", async () => {
    const parent = await mkdtemp(path.join(os.tmpdir(), "brewvault-registry-state-"));
    const root = await configuredProject(parent, "Project");
    const appDataRoot = path.join(parent, "app data");
    const registry = new ProjectRegistry(path.join(parent, "sources.json"), appDataRoot);
    await registry.add({ id: "project", root, readOnly: false, kind: "linked" });

    const resolved = await registry.resolve("project");
    expect(resolved.stateRoot).toBe(path.join(appDataRoot, "projects", "project", "state"));
    expect(resolved.config.projectRoot).toBe(root);
  });

  it("allows the active project to be explicitly cleared", async () => {
    const parent = await mkdtemp(path.join(os.tmpdir(), "brewvault-registry-state-clear-"));
    const root = await configuredProject(parent, "Project");
    const registry = new ProjectRegistry(path.join(parent, "sources.json"));
    await registry.add({ id: "project", root, readOnly: true, kind: "linked" });

    expect((await registry.state()).activeProjectId).toBe("project");
    expect((await registry.updateState({ activeProjectId: null })).activeProjectId).toBeNull();
  });

  it("keeps per-project state roots isolated by rejecting duplicate workspace IDs", async () => {
    const parent = await mkdtemp(path.join(os.tmpdir(), "brewvault-registry-workspace-id-"));
    const first = await configuredProject(parent, "First");
    const second = await configuredProject(parent, "Second");
    const registry = new ProjectRegistry(path.join(parent, "sources.json"));
    await registry.add({
      id: "first",
      root: first,
      readOnly: true,
      kind: "linked",
      workspaceId: "shared",
    });

    await expect(
      registry.add({
        id: "second",
        root: second,
        readOnly: true,
        kind: "linked",
        workspaceId: "shared",
      }),
    ).rejects.toThrow("Project workspace ID already exists: shared");
  });

  it("unregisters a linked project without touching its files", async () => {
    const parent = await mkdtemp(path.join(os.tmpdir(), "brewvault-registry-remove-"));
    const root = await configuredProject(parent, "Project");
    const configPath = path.join(root, ".homebrew-pipeline/config.json");
    const registry = new ProjectRegistry(path.join(parent, "sources.json"));
    await registry.add({ id: "project", root, readOnly: false, kind: "linked" });

    expect((await registry.remove("project")).id).toBe("project");
    expect(await registry.entries()).toEqual([]);
    expect(await readFile(configPath, "utf8")).toContain('"version":1');
  });
});

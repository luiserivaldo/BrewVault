import { mkdir, mkdtemp, writeFile } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { describe, expect, it } from "vitest";
import {
  assertSourceAllowed,
  findProjectConfig,
  loadProjectConfig,
} from "../packages/core/src/index.js";

describe("project configuration", () => {
  it("loads, resolves, and applies include/exclude rules", async () => {
    const root = await mkdtemp(path.join(os.tmpdir(), "pipeline-config-"));
    await mkdir(path.join(root, ".homebrew-pipeline"));
    await mkdir(path.join(root, "notes"));
    const source = path.join(root, "notes/entry.md");
    await writeFile(source, "# Entry\n");
    await writeFile(
      path.join(root, ".homebrew-pipeline/config.json"),
      JSON.stringify({
        version: 1,
        sourceRoot: ".",
        outputRoot: "./PDF",
        assetRoots: ["./Images"],
        include: ["**/*.md"],
        exclude: ["private/**"],
        markdown: { obsidian: true },
        render: { paper: "letter", autoPaginate: false },
        images: { provider: "manual" },
      }),
    );
    const config = await findProjectConfig(source);
    expect(config?.projectRoot).toBe(root);
    expect(config && assertSourceAllowed(source, config)).toBe("notes/entry.md");
    expect(
      () => config && assertSourceAllowed(path.join(root, "private/secret.md"), config),
    ).toThrow("excluded");
  });

  it("rejects malformed or secret-bearing configuration", async () => {
    const root = await mkdtemp(path.join(os.tmpdir(), "pipeline-config-invalid-"));
    await mkdir(path.join(root, ".homebrew-pipeline"));
    const configPath = path.join(root, ".homebrew-pipeline/config.json");
    await writeFile(configPath, JSON.stringify({ version: 1, apiKey: "must-not-be-here" }));
    await expect(loadProjectConfig(configPath)).rejects.toThrow();
  });
});

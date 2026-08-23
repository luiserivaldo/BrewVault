import { mkdir, mkdtemp, writeFile } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { describe, expect, it, vi } from "vitest";
import { BatchBuildService, BuildService } from "../packages/core/src/index.js";

describe("batch build cache", () => {
  it("scans once, skips unchanged renders, and rebuilds only changed inputs", async () => {
    const root = await mkdtemp(path.join(os.tmpdir(), "pipeline-batch-"));
    await mkdir(path.join(root, ".homebrew-pipeline"));
    await mkdir(path.join(root, "Images"));
    await writeFile(
      path.join(root, ".homebrew-pipeline/config.json"),
      JSON.stringify({
        version: 1,
        sourceRoot: ".",
        outputRoot: "./PDF",
        assetRoots: ["./Images"],
        include: ["**/*.md"],
        exclude: [".homebrew-pipeline/**", "PDF/**"],
        markdown: { obsidian: true },
        render: { paper: "letter", autoPaginate: false },
        images: { provider: "manual" },
      }),
    );
    await writeFile(
      path.join(root, "Images/token.svg"),
      '<svg xmlns="http://www.w3.org/2000/svg" width="10" height="10"><circle cx="5" cy="5" r="4"/></svg>',
    );
    for (let index = 0; index < 11; index += 1) {
      const image = index === 0 ? "\n![[token.svg]]" : "";
      await writeFile(path.join(root, `document-${index}.md`), `# Document ${index}${image}\n`);
    }

    const render = vi.fn(async (markdown: string) => `<html><body>${markdown}</body></html>`);
    const builder = new BuildService({
      renderer: { render },
      exporter: {
        export: async ({ outputPath }) => writeFile(outputPath, "%PDF-1.4 fake\n"),
      },
      verifier: {
        verify: async () => ({
          valid: true,
          pageCount: 1,
          widthPoints: 612,
          heightPoints: 792,
          text: "verified",
          errors: [],
        }),
      },
    });
    const onScan = vi.fn();
    const batch = new BatchBuildService(builder, { onScan });

    const first = await batch.buildDirectory(root);
    expect(first.counts).toEqual({ unchanged: 0, rebuilt: 11, failed: 0 });
    expect(render).toHaveBeenCalledTimes(11);
    expect(onScan).toHaveBeenCalledTimes(1);

    const second = await batch.buildDirectory(root);
    expect(second.counts).toEqual({ unchanged: 11, rebuilt: 0, failed: 0 });
    expect(render).toHaveBeenCalledTimes(11);
    expect(onScan).toHaveBeenCalledTimes(2);

    await writeFile(path.join(root, "document-7.md"), "# Document 7 changed\n");
    const third = await batch.buildDirectory(root);
    expect(third.counts).toEqual({ unchanged: 10, rebuilt: 1, failed: 0 });
    expect(
      third.files.find((file) => file.status === "rebuilt")?.sourcePath.endsWith("document-7.md"),
    ).toBe(true);
    expect(render).toHaveBeenCalledTimes(12);
    expect(onScan).toHaveBeenCalledTimes(3);

    await writeFile(
      path.join(root, "Images/token.svg"),
      '<svg xmlns="http://www.w3.org/2000/svg" width="10" height="10"><rect width="10" height="10"/></svg>',
    );
    const fourth = await batch.buildDirectory(root);
    expect(fourth.counts).toEqual({ unchanged: 10, rebuilt: 1, failed: 0 });
    expect(
      fourth.files.find((file) => file.status === "rebuilt")?.sourcePath.endsWith("document-0.md"),
    ).toBe(true);
    expect(render).toHaveBeenCalledTimes(13);
    expect(onScan).toHaveBeenCalledTimes(4);
  });
});

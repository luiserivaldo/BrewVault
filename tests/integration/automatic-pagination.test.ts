import { mkdtemp, mkdir, readFile, writeFile } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { BuildService, JobStore, listJobManifests } from "@homebrew-pipeline/core";
import { describe, expect, it } from "vitest";

describe("M5 automatic pagination", () => {
  it("measures overflow, inserts deterministic breaks, preserves explicit breaks, and writes previews", async () => {
    const root = await mkdtemp(path.join(os.tmpdir(), "pipeline-pagination-"));
    await mkdir(path.join(root, ".homebrew-pipeline"));
    await writeFile(
      path.join(root, ".homebrew-pipeline/config.json"),
      `${JSON.stringify({
        version: 1,
        sourceRoot: ".",
        outputRoot: "./PDF",
        assetRoots: [],
        include: ["**/*.md"],
        exclude: [".homebrew-pipeline/**", "PDF/**"],
        markdown: { obsidian: true },
        render: { paper: "letter", autoPaginate: true },
        images: { provider: "manual" },
      })}\n`,
    );

    const repeated = Array.from(
      { length: 34 },
      (_, index) =>
        `## Measured section ${index + 1}\n\nThis paragraph has enough deterministic text to occupy several lines in the Homebrewery columns. It repeats a stable sentence so geometry does not depend on remote assets, network access, or generated prose. Section number ${index + 1} closes here.`,
    ).join("\n\n");
    const automaticPath = path.join(root, "Automatic.md");
    await writeFile(automaticPath, `# Automatic pagination\n\n${repeated}\n`);
    const explicitPath = path.join(root, "Explicit.md");
    const explicitSource =
      "# First page\n\nShort first page.\n\n\\page\n\n# Second page\n\nShort second page.\n";
    await writeFile(explicitPath, explicitSource);

    const automatic = await new BuildService().build(automaticPath);
    expect(automatic.verification.pageCount).toBeGreaterThan(1);
    expect(await readFile(automaticPath, "utf8")).not.toContain("\\page");
    const automaticStore = new JobStore(automatic.stateRoot, automatic.jobId);
    const automaticManifest = await automaticStore.readManifest();
    const candidate = await readFile(
      automaticStore.resolveArtifact(automaticManifest.artifacts.candidateMarkdown!.relativePath),
      "utf8",
    );
    expect(candidate).toContain("\\page");
    const paginated = JSON.parse(
      await readFile(
        automaticStore.resolveArtifact(automaticManifest.artifacts.paginatedDocument!.relativePath),
        "utf8",
      ),
    ) as { children: Array<{ type: string; position?: unknown }> };
    expect(paginated.children.filter((node) => node.type === "pageBreak").length).toBeGreaterThan(
      0,
    );
    const previewReference = Object.entries(automaticManifest.artifacts).find(([name]) =>
      /^paginationPass\d+Page\d+$/.test(name),
    )?.[1];
    expect(previewReference).toBeDefined();
    expect(
      (await readFile(automaticStore.resolveArtifact(previewReference!.relativePath)))
        .subarray(0, 4)
        .toString("hex"),
    ).toBe("89504e47");

    const explicit = await new BuildService().build(explicitPath);
    expect(explicit.verification.pageCount).toBe(2);
    expect(await readFile(explicitPath, "utf8")).toBe(explicitSource);
    const explicitManifest = (await listJobManifests(explicit.stateRoot)).find(
      (manifest) => manifest.id === explicit.jobId,
    )!;
    const explicitPaginated = JSON.parse(
      await readFile(
        new JobStore(explicit.stateRoot, explicit.jobId).resolveArtifact(
          explicitManifest.artifacts.paginatedDocument!.relativePath,
        ),
        "utf8",
      ),
    ) as { children: Array<{ type: string; position?: { start?: { line?: number } } }> };
    expect(explicitPaginated.children.filter((node) => node.type === "pageBreak")).toHaveLength(1);
    expect(
      explicitPaginated.children.find((node) => node.type === "pageBreak")?.position?.start?.line,
    ).toBe(5);
  }, 120_000);
});

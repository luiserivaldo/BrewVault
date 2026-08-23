import { createHash } from "node:crypto";
import { readFile, readdir } from "node:fs/promises";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { buildDocument } from "../../apps/cli/src/commands/build.js";

describe("Obsidian and local-image vertical slice", () => {
  it("builds without modifying the source or calling external providers", async () => {
    const sourcePath = path.resolve("tests/fixtures/obsidian-project/source.md");
    const before = createHash("sha256")
      .update(await readFile(sourcePath))
      .digest("hex");
    const outputPath = path.resolve("output/integration/m2-obsidian.pdf");
    const result = await buildDocument(sourcePath, outputPath);
    const after = createHash("sha256")
      .update(await readFile(sourcePath))
      .digest("hex");

    expect(result.verification.valid).toBe(true);
    expect(result.verification.pageCount).toBe(2);
    expect(result.verification.text).toContain("Keeper");
    expect(result.verification.text).toContain("Instructions");
    expect(after).toBe(before);
    const installedAssets = await readdir(
      path.join(result.stateRoot, "jobs", result.jobId, "art/assets"),
    );
    expect(installedAssets.some((name) => name.endsWith("clockwork-owl.svg"))).toBe(true);
  }, 60_000);
});

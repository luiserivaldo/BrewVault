import { readdir, readFile } from "node:fs/promises";
import path from "node:path";
import { describe, expect, it } from "vitest";

async function sourceFiles(directory: string): Promise<string[]> {
  const entries = await readdir(directory, { withFileTypes: true });
  const generated = new Set(["binaries", "dist", "node_modules", "resources", "target"]);
  const nested = await Promise.all(
    entries.map(async (entry) => {
      const target = path.join(directory, entry.name);
      if (entry.isDirectory() && generated.has(entry.name)) return [];
      if (entry.isDirectory()) return sourceFiles(target);
      return /\.[cm]?[jt]sx?$/.test(entry.name) ? [target] : [];
    }),
  );
  return nested.flat();
}

describe("Homebrewery dependency boundary", () => {
  it("allows only packages/renderer to reference vendor/homebrewery", async () => {
    const files = [...(await sourceFiles("apps")), ...(await sourceFiles("packages"))];
    const violations: string[] = [];
    for (const file of files) {
      if (file.startsWith(`packages${path.sep}renderer${path.sep}`)) continue;
      if ((await readFile(file, "utf8")).includes("vendor/homebrewery")) violations.push(file);
    }
    expect(violations).toEqual([]);
  });

  it("keeps the Markdown parser independent from the renderer", async () => {
    const files = await sourceFiles("packages/markdown");
    for (const file of files) {
      expect(await readFile(file, "utf8")).not.toContain("@homebrew-pipeline/renderer");
    }
  });

  it("keeps the Tauri shell free of document-processing dependencies", async () => {
    const desktopPackage = JSON.parse(await readFile("apps/desktop/package.json", "utf8")) as {
      dependencies?: Record<string, string>;
      devDependencies?: Record<string, string>;
    };
    const dependencies = {
      ...desktopPackage.dependencies,
      ...desktopPackage.devDependencies,
    };
    expect(Object.keys(dependencies)).not.toContain("@homebrew-pipeline/markdown");
    expect(Object.keys(dependencies)).not.toContain("@homebrew-pipeline/renderer");
    expect(Object.keys(dependencies)).not.toContain("@homebrew-pipeline/images");

    const rust = await readFile("apps/desktop/src-tauri/src/lib.rs", "utf8");
    expect(rust).not.toMatch(/DocumentIr|HomebreweryDocumentRenderer|ImageProvider|BuildService/);
  });
});

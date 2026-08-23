import { execFile } from "node:child_process";
import { cp, mkdir, mkdtemp, readFile, writeFile } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { promisify } from "node:util";
import { describe, expect, it } from "vitest";
import {
  chromiumCheck,
  commandVersion,
  comfyUiCheck,
  evaluateNodeVersion,
  homebreweryCheck,
  sourcesCheck,
} from "../apps/cli/src/commands/doctor.js";

const execFileAsync = promisify(execFile);

describe("doctor diagnostics", () => {
  it("rejects Node below the declared floor with remediation", () => {
    expect(evaluateNodeVersion("v22.22.2", ">=26.4.0")).toMatchObject({
      status: "error",
      required: true,
    });
    expect(evaluateNodeVersion("v22.22.2", ">=26.4.0").detail).toContain(
      "install a supported Node release",
    );
    expect(evaluateNodeVersion("v26.4.0", ">=26.4.0").status).toBe("ok");
  });

  it("makes missing dependency checks actionable", async () => {
    const command = await commandVersion(
      "definitely-not-a-pipeline-command",
      ["--version"],
      "install the test dependency",
    );
    expect(command).toMatchObject({ status: "missing", required: true });
    expect(command.detail).toContain("install the test dependency");

    const missingRoot = path.join(os.tmpdir(), "missing-homebrewery-for-doctor");
    const homebrewery = await homebreweryCheck({
      root: missingRoot,
      markdownModule: path.join(missingRoot, "shared/markdown.js"),
      packageJson: path.join(missingRoot, "package.json"),
    });
    expect(homebrewery.status).toBe("missing");
    expect(homebrewery.detail).toContain("git submodule update --init --recursive");

    const chromium = await chromiumCheck(path.join(missingRoot, "chromium"));
    expect(chromium.status).toBe("missing");
    expect(chromium.detail).toContain("npx playwright install --with-deps chromium");
  });

  it("provides remediation for external services and generic source labels", async () => {
    const comfy = await comfyUiCheck("http://127.0.0.1:1", async () => {
      throw new Error("offline");
    });
    expect(comfy.status).toBe("unreachable");
    expect(comfy.detail).toContain("verify COMFYUI_URL");

    const root = await mkdtemp(path.join(os.tmpdir(), "pipeline-doctor-source-"));
    const source = await sourcesCheck(path.join(root, "missing-registry.json"), root);
    expect(source.status).toBe("ok");
    expect(source.detail).toContain("vault=present");
    expect(source.detail).not.toContain("the-big-vault-of-dnd");

    const missing = await sourcesCheck(
      path.join(root, "missing-registry.json"),
      path.join(root, "missing-vault"),
    );
    expect(missing.status).toBe("missing");
    expect(missing.detail).toContain("fix PIPELINE_SOURCE_ROOT");
  });
});

describe("committed CLI launcher", () => {
  it("exists before build, explains missing output, and imports it once present", async () => {
    const packageJson = JSON.parse(await readFile("apps/cli/package.json", "utf8")) as {
      bin: { "homebrew-pipeline": string };
    };
    expect(packageJson.bin["homebrew-pipeline"]).toBe("bin/homebrew-pipeline.js");
    expect(await readFile("apps/cli/bin/homebrew-pipeline.js", "utf8")).toContain(
      "run: npm run build",
    );

    const root = await mkdtemp(path.join(os.tmpdir(), "pipeline-launcher-"));
    await mkdir(path.join(root, "bin"));
    await cp("apps/cli/bin/homebrew-pipeline.js", path.join(root, "bin/homebrew-pipeline.js"));
    await writeFile(path.join(root, "package.json"), '{"type":"module"}\n');
    await mkdir(path.join(root, "dist"));
    const marker = path.join(root, "launcher-ok");
    await writeFile(
      path.join(root, "dist/index.js"),
      `import { writeFileSync } from "node:fs"; writeFileSync(${JSON.stringify(marker)}, "ok");\n`,
    );
    await execFileAsync(process.execPath, [path.join(root, "bin/homebrew-pipeline.js")]);
    expect(await readFile(marker, "utf8")).toBe("ok");
  });
});

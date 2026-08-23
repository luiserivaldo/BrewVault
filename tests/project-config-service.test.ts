import { mkdir, mkdtemp, readFile, realpath, stat, symlink, writeFile } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { describe, expect, it } from "vitest";
import {
  DEFAULT_PROJECT_CONFIG,
  ProjectConfigService,
  loadProjectConfig,
} from "../packages/core/src/index.js";

async function temporaryProject(prefix: string) {
  return realpath(await mkdtemp(path.join(os.tmpdir(), prefix)));
}

describe("ProjectConfigService", () => {
  it("inspects and atomically creates a missing config from reviewed defaults", async () => {
    const root = await temporaryProject("brewvault-config-create-");
    const service = new ProjectConfigService();
    const inspection = await service.inspect(root);

    expect(inspection).toMatchObject({ status: "missing", projectRoot: root });
    expect(inspection.suggestedConfig).toEqual(DEFAULT_PROJECT_CONFIG);

    const result = await service.configure({
      projectRoot: root,
      expectedDigest: inspection.digest,
      action: "create",
      config: inspection.suggestedConfig,
      confirmed: true,
    });

    expect(result.backupPath).toBeUndefined();
    expect((await loadProjectConfig(result.configPath)).render.autoPaginate).toBe(true);
    expect(JSON.parse(await readFile(result.configPath, "utf8"))).toEqual(DEFAULT_PROJECT_CONFIG);
  });

  it("does not clobber a config created after inspection", async () => {
    const root = await temporaryProject("brewvault-config-race-");
    const service = new ProjectConfigService();
    const inspection = await service.inspect(root);
    const configPath = path.join(root, ".homebrew-pipeline/config.json");
    await mkdir(path.dirname(configPath));
    await writeFile(
      configPath,
      `${JSON.stringify({ ...DEFAULT_PROJECT_CONFIG, outputRoot: "./Other" })}\n`,
    );

    await expect(
      service.configure({
        projectRoot: root,
        expectedDigest: inspection.digest,
        action: "create",
        config: DEFAULT_PROJECT_CONFIG,
        confirmed: true,
      }),
    ).rejects.toThrow("changed since it was inspected");
    expect(JSON.parse(await readFile(configPath, "utf8")).outputRoot).toBe("./Other");
  });

  it("backs up an invalid config before an explicitly confirmed reset", async () => {
    const root = await temporaryProject("brewvault-config-reset-");
    const configDirectory = path.join(root, ".homebrew-pipeline");
    const configPath = path.join(configDirectory, "config.json");
    await mkdir(configDirectory);
    const invalid = '{"version":1,"sourceRoot":"../escape"}\n';
    await writeFile(configPath, invalid);
    const service = new ProjectConfigService(() => new Date("2026-08-23T12:34:56.000Z"));
    const inspection = await service.inspect(root);
    expect(inspection.status).toBe("invalid");

    await expect(
      service.configure({
        projectRoot: root,
        expectedDigest: inspection.digest,
        action: "reset",
        config: DEFAULT_PROJECT_CONFIG,
        confirmed: false,
      }),
    ).rejects.toThrow("explicit confirmation");

    const result = await service.configure({
      projectRoot: root,
      expectedDigest: inspection.digest,
      action: "reset",
      config: DEFAULT_PROJECT_CONFIG,
      confirmed: true,
    });
    expect(result.backupPath).toContain("config.invalid-2026-08-23T12-34-56-000Z.json.bak");
    expect(await readFile(result.backupPath!, "utf8")).toBe(invalid);
    expect((await loadProjectConfig(configPath)).outputRoot).toBe("./PDF");
  });

  it("rejects configured paths and config-directory symlinks that escape the project", async () => {
    const root = await temporaryProject("brewvault-config-symlink-");
    const outside = await temporaryProject("brewvault-config-outside-");
    await mkdir(path.join(root, ".homebrew-pipeline"));
    await mkdir(path.join(root, "linked"));
    await writeFile(path.join(outside, "sentinel"), "outside");
    await symlink(outside, path.join(root, "linked/outside"));
    const service = new ProjectConfigService();
    const inspection = await service.inspect(root);

    await expect(
      service.configure({
        projectRoot: root,
        expectedDigest: inspection.digest,
        action: "create",
        config: { ...DEFAULT_PROJECT_CONFIG, outputRoot: "./linked/outside/PDF" },
        confirmed: true,
      }),
    ).rejects.toThrow("escapes the project root through a symlink");
    await expect(stat(path.join(root, ".homebrew-pipeline/config.json"))).rejects.toThrow();

    const configLinkRoot = await temporaryProject("brewvault-config-dir-symlink-");
    const linkedConfigDirectory = await temporaryProject("brewvault-config-dir-outside-");
    await symlink(linkedConfigDirectory, path.join(configLinkRoot, ".homebrew-pipeline"));
    const linkedInspection = await service.inspect(configLinkRoot);
    await expect(
      service.configure({
        projectRoot: configLinkRoot,
        expectedDigest: linkedInspection.digest,
        action: "create",
        config: DEFAULT_PROJECT_CONFIG,
        confirmed: true,
      }),
    ).rejects.toThrow("config directory escapes the project root through a symlink");
  });
});

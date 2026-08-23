import { access, readFile, realpath } from "node:fs/promises";
import { constants } from "node:fs";
import { execFile } from "node:child_process";
import path from "node:path";
import { promisify } from "node:util";
import { chromium } from "playwright";
import { z } from "zod";
import { homebreweryPaths } from "@homebrew-pipeline/renderer";

const execFileAsync = promisify(execFile);

export type DoctorStatus = "ok" | "missing" | "unreachable" | "not-configured" | "error";
export interface DoctorCheck {
  name: string;
  status: DoctorStatus;
  detail: string;
  required: boolean;
}

const sourceRegistrySchema = z.object({
  version: z.literal(1),
  sources: z.array(
    z.object({
      id: z.string().min(1),
      root: z.string().min(1),
      readOnly: z.boolean().default(true),
    }),
  ),
});

async function commandVersion(name: string, args = ["--version"]): Promise<DoctorCheck> {
  try {
    const { stdout, stderr } = await execFileAsync(name, args);
    return {
      name,
      status: "ok",
      detail: [stdout, stderr].join(" ").trim().split("\n")[0] || "available",
      required: true,
    };
  } catch {
    return { name, status: "missing", detail: "not found", required: true };
  }
}

async function npmVersion(): Promise<DoctorCheck> {
  try {
    const npmFromEnvironment = /(?:^|\s)npm\/([^\s]+)/.exec(
      process.env.npm_config_user_agent ?? "",
    )?.[1];
    if (npmFromEnvironment) {
      return { name: "npm", status: "ok", detail: npmFromEnvironment, required: true };
    }
    const { stdout: located } = await execFileAsync("sh", ["-c", "command -v npm"]);
    const npmCli = await realpath(located.trim());
    const { stdout } = await execFileAsync(process.execPath, [npmCli, "--version"]);
    return { name: "npm", status: "ok", detail: stdout.trim(), required: true };
  } catch {
    return { name: "npm", status: "missing", detail: "not found", required: true };
  }
}

async function chromiumCheck(): Promise<DoctorCheck> {
  const executable = chromium.executablePath();
  try {
    await access(executable, constants.X_OK);
    return { name: "Chromium", status: "ok", detail: executable, required: false };
  } catch {
    return {
      name: "Chromium",
      status: "missing",
      detail: "Playwright Chromium is not installed",
      required: false,
    };
  }
}

async function homebreweryCheck(): Promise<DoctorCheck> {
  try {
    await access(homebreweryPaths.markdownModule, constants.R_OK);
    const packageJson = JSON.parse(await readFile(homebreweryPaths.packageJson, "utf8")) as {
      version?: string;
      engines?: { node?: string; npm?: string };
    };
    let revision = "recorded in DEPENDENCIES.md";
    try {
      const { stdout } = await execFileAsync("git", [
        "-C",
        homebreweryPaths.root,
        "rev-parse",
        "HEAD",
      ]);
      revision = stdout.trim();
    } catch {
      // Docker images intentionally exclude Git metadata; the checkout is still pinned by the parent gitlink.
    }
    return {
      name: "Homebrewery",
      status: "ok",
      required: true,
      detail: `v${packageJson.version ?? "unknown"} @ ${revision}; Node ${packageJson.engines?.node ?? "unknown"}`,
    };
  } catch {
    return {
      name: "Homebrewery",
      status: "missing",
      detail: homebreweryPaths.root,
      required: true,
    };
  }
}

async function comfyUiCheck(): Promise<DoctorCheck> {
  const endpoint = process.env.COMFYUI_URL;
  if (!endpoint) {
    return {
      name: "ComfyUI",
      status: "not-configured",
      detail: "COMFYUI_URL is unset (optional)",
      required: false,
    };
  }
  try {
    const response = await fetch(endpoint, { signal: AbortSignal.timeout(1500) });
    return {
      name: "ComfyUI",
      status: response.ok ? "ok" : "unreachable",
      detail: `${endpoint} returned HTTP ${response.status}`,
      required: false,
    };
  } catch {
    return { name: "ComfyUI", status: "unreachable", detail: endpoint, required: false };
  }
}

async function sourcesCheck(): Promise<DoctorCheck> {
  const registryPath = path.resolve("config/sources.local.json");
  try {
    const registry = sourceRegistrySchema.parse(JSON.parse(await readFile(registryPath, "utf8")));
    const availability = await Promise.all(
      registry.sources.map(async (source) => {
        try {
          await access(source.root, constants.R_OK);
          return `${source.id}=present${source.readOnly ? " (read-only)" : ""}`;
        } catch {
          return `${source.id}=missing`;
        }
      }),
    );
    return { name: "Sources", status: "ok", detail: availability.join(", "), required: false };
  } catch (error) {
    const mountedSource = process.env.PIPELINE_SOURCE_ROOT;
    if (mountedSource) {
      try {
        await access(mountedSource, constants.R_OK);
        return {
          name: "Sources",
          status: "ok",
          detail: `the-big-vault-of-dnd=present (read-only mount at ${mountedSource})`,
          required: false,
        };
      } catch {
        return {
          name: "Sources",
          status: "missing",
          detail: `configured mount is unavailable: ${mountedSource}`,
          required: false,
        };
      }
    }
    const detail = error instanceof Error ? error.message : String(error);
    return { name: "Sources", status: "not-configured", detail, required: false };
  }
}

export async function runDoctor() {
  const checks = await Promise.all([
    commandVersion("node"),
    npmVersion(),
    homebreweryCheck(),
    commandVersion("pdfinfo", ["-v"]),
    comfyUiCheck(),
    chromiumCheck(),
    sourcesCheck(),
  ]);
  const healthy = checks.every((check) => !check.required || check.status === "ok");
  return { healthy, checks };
}

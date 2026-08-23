import { execFile } from "node:child_process";
import { constants } from "node:fs";
import { access, readFile, realpath } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { promisify } from "node:util";
import { homebreweryPaths } from "@homebrew-pipeline/renderer";
import { chromium } from "playwright";
import { z } from "zod";

const execFileAsync = promisify(execFile);
const repositoryRoot = fileURLToPath(new URL("../../../../", import.meta.url));

export type DoctorStatus = "ok" | "missing" | "unreachable" | "not-configured" | "error";
export interface DoctorCheck {
  name: string;
  status: DoctorStatus;
  detail: string;
  required: boolean;
}

const sourceRegistrySchema = z
  .object({
    version: z.union([z.literal(1), z.literal(2)]),
    sources: z.array(
      z
        .object({
          id: z.string().min(1),
          root: z.string().min(1),
          readOnly: z.boolean().default(true),
        })
        .passthrough(),
    ),
  })
  .passthrough();

function parseVersion(version: string) {
  const match = /^v?(\d+)\.(\d+)\.(\d+)/.exec(version.trim());
  if (!match) throw new Error(`Unable to parse version: ${version}`);
  return match.slice(1).map(Number) as [number, number, number];
}

function compareVersions(left: [number, number, number], right: [number, number, number]) {
  for (let index = 0; index < 3; index += 1) {
    if (left[index] !== right[index]) return left[index]! - right[index]!;
  }
  return 0;
}

export function nodeVersionSatisfies(version: string, declaredRange: string) {
  const minimum = /^>=(\d+\.\d+\.\d+)$/.exec(declaredRange.trim())?.[1];
  if (!minimum) throw new Error(`Unsupported Node engine range: ${declaredRange}`);
  return compareVersions(parseVersion(version), parseVersion(minimum)) >= 0;
}

export function evaluateNodeVersion(version: string, requirement: string): DoctorCheck {
  if (!nodeVersionSatisfies(version, requirement)) {
    return {
      name: "node",
      status: "error",
      detail: `${version} does not satisfy ${requirement}; install a supported Node release`,
      required: true,
    };
  }
  return {
    name: "node",
    status: "ok",
    detail: `${version} satisfies ${requirement}`,
    required: true,
  };
}

async function rootEngines() {
  const parsed = JSON.parse(await readFile(path.join(repositoryRoot, "package.json"), "utf8")) as {
    engines?: { node?: string; npm?: string };
  };
  return {
    node: parsed.engines?.node ?? ">=0.0.0",
    npm: parsed.engines?.npm ?? "unspecified",
  };
}

export async function commandVersion(
  name: string,
  args: string[],
  remediation: string,
): Promise<DoctorCheck> {
  try {
    const { stdout, stderr } = await execFileAsync(name, args);
    return {
      name,
      status: "ok",
      detail: [stdout, stderr].join(" ").trim().split("\n")[0] || "available",
      required: true,
    };
  } catch {
    return { name, status: "missing", detail: `not found; ${remediation}`, required: true };
  }
}

async function nodeVersion(): Promise<DoctorCheck> {
  const requirement = (await rootEngines()).node;
  try {
    const { stdout } = await execFileAsync(process.execPath, ["--version"]);
    const detected = stdout.trim();
    return evaluateNodeVersion(detected, requirement);
  } catch (error) {
    return {
      name: "node",
      status: "missing",
      detail: `not found or unreadable (${error instanceof Error ? error.message : String(error)}); install Node ${(await rootEngines()).node}`,
      required: true,
    };
  }
}

async function npmVersion(): Promise<DoctorCheck> {
  const requirement = (await rootEngines()).npm;
  try {
    const npmFromEnvironment = /(?:^|\s)npm\/([^\s]+)/.exec(
      process.env.npm_config_user_agent ?? "",
    )?.[1];
    if (npmFromEnvironment) {
      return {
        name: "npm",
        status: "ok",
        detail: `${npmFromEnvironment} (required ${requirement})`,
        required: true,
      };
    }
    const { stdout: located } = await execFileAsync("sh", ["-c", "command -v npm"]);
    const npmCli = await realpath(located.trim());
    const { stdout } = await execFileAsync(process.execPath, [npmCli, "--version"]);
    return {
      name: "npm",
      status: "ok",
      detail: `${stdout.trim()} (required ${requirement})`,
      required: true,
    };
  } catch {
    return {
      name: "npm",
      status: "missing",
      detail: `not found; install npm ${requirement} with the supported Node release`,
      required: true,
    };
  }
}

export async function chromiumCheck(executable = chromium.executablePath()): Promise<DoctorCheck> {
  try {
    await access(executable, constants.X_OK);
    return { name: "Chromium", status: "ok", detail: executable, required: false };
  } catch {
    return {
      name: "Chromium",
      status: "missing",
      detail:
        "Playwright Chromium is not installed; run: npx playwright install --with-deps chromium",
      required: false,
    };
  }
}

export async function homebreweryCheck(
  paths: { root: string; markdownModule: string; packageJson: string } = homebreweryPaths,
): Promise<DoctorCheck> {
  try {
    await access(paths.markdownModule, constants.R_OK);
    const packageJson = JSON.parse(await readFile(paths.packageJson, "utf8")) as {
      version?: string;
      engines?: { node?: string };
    };
    let revision = "recorded in DEPENDENCIES.md";
    try {
      const { stdout } = await execFileAsync("git", ["-C", paths.root, "rev-parse", "HEAD"]);
      revision = stdout.trim();
    } catch {
      // Docker excludes Git metadata; the parent gitlink still pins this checkout.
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
      detail: `${paths.root} is unavailable; run: git submodule update --init --recursive`,
      required: true,
    };
  }
}

export async function comfyUiCheck(
  endpoint = process.env.COMFYUI_URL,
  fetcher: typeof fetch = fetch,
): Promise<DoctorCheck> {
  if (!endpoint) {
    return {
      name: "ComfyUI",
      status: "not-configured",
      detail: "COMFYUI_URL is unset (optional); set it when enabling the M6 provider",
      required: false,
    };
  }
  try {
    const response = await fetcher(endpoint, { signal: AbortSignal.timeout(1500) });
    return {
      name: "ComfyUI",
      status: response.ok ? "ok" : "unreachable",
      detail: response.ok
        ? `${endpoint} returned HTTP ${response.status}`
        : `${endpoint} returned HTTP ${response.status}; verify COMFYUI_URL and start ComfyUI, or unset it`,
      required: false,
    };
  } catch {
    return {
      name: "ComfyUI",
      status: "unreachable",
      detail: `${endpoint} could not be reached; verify COMFYUI_URL and start ComfyUI, or unset it`,
      required: false,
    };
  }
}

export async function sourcesCheck(
  registryPath = path.resolve("config/sources.local.json"),
  mountedSource = process.env.PIPELINE_SOURCE_ROOT,
): Promise<DoctorCheck> {
  try {
    const registry = sourceRegistrySchema.parse(JSON.parse(await readFile(registryPath, "utf8")));
    const availability = await Promise.all(
      registry.sources.map(async (source) => {
        try {
          await access(source.root, constants.R_OK);
          return `${source.id}=present${source.readOnly ? " (read-only)" : ""}`;
        } catch {
          return `${source.id}=missing; make ${source.root} readable or update ${registryPath}`;
        }
      }),
    );
    const missing = availability.some((entry) => entry.includes("=missing"));
    return {
      name: "Sources",
      status: missing ? "missing" : "ok",
      detail: availability.join(", "),
      required: false,
    };
  } catch (error) {
    if (mountedSource) {
      try {
        await access(mountedSource, constants.R_OK);
        return {
          name: "Sources",
          status: "ok",
          detail: `vault=present (read-only mount at ${mountedSource})`,
          required: false,
        };
      } catch {
        return {
          name: "Sources",
          status: "missing",
          detail: `configured mount is unavailable: ${mountedSource}; fix PIPELINE_SOURCE_ROOT or its mount`,
          required: false,
        };
      }
    }
    const reason = error instanceof Error ? error.message : String(error);
    return {
      name: "Sources",
      status: "not-configured",
      detail: `${reason}; create config/sources.local.json or set PIPELINE_SOURCE_ROOT`,
      required: false,
    };
  }
}

export async function runDoctor() {
  const checks = await Promise.all([
    nodeVersion(),
    npmVersion(),
    homebreweryCheck(),
    commandVersion(
      "pdfinfo",
      ["-v"],
      "install Poppler (Debian/Ubuntu: sudo apt-get install poppler-utils)",
    ),
    comfyUiCheck(),
    chromiumCheck(),
    sourcesCheck(),
  ]);
  const healthy = checks.every((check) => !check.required || check.status === "ok");
  return { healthy, checks };
}

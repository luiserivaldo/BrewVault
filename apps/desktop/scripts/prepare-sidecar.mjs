import { spawn } from "node:child_process";
import { createHash } from "node:crypto";
import { chmod, copyFile, cp, mkdir, readFile, rm, writeFile } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";

const desktopRoot = fileURLToPath(new URL("../", import.meta.url));
const repositoryRoot = path.resolve(desktopRoot, "../..");
const tauriRoot = path.join(desktopRoot, "src-tauri");
const resourcesRoot = path.join(tauriRoot, "resources");
const stagedAppRoot = path.join(resourcesRoot, "app");
const binariesRoot = path.join(tauriRoot, "binaries");
const markerPath = path.join(resourcesRoot, ".prepared-lock-hash");

function run(command, args, options = {}) {
  return new Promise((resolve, reject) => {
    const child = spawn(command, args, { stdio: "inherit", ...options });
    child.once("error", reject);
    child.once("exit", (code, signal) => {
      if (code === 0) return resolve();
      reject(new Error(`${command} failed (${signal ?? `exit ${code}`})`));
    });
  });
}

async function output(command, args) {
  return new Promise((resolve, reject) => {
    const child = spawn(command, args, { stdio: ["ignore", "pipe", "inherit"] });
    let value = "";
    child.stdout.setEncoding("utf8");
    child.stdout.on("data", (chunk) => (value += chunk));
    child.once("error", reject);
    child.once("exit", (code) =>
      code === 0 ? resolve(value.trim()) : reject(new Error(`${command} exited ${code}`)),
    );
  });
}

async function copyWorkspace(relativePath) {
  const source = path.join(repositoryRoot, relativePath);
  const destination = path.join(stagedAppRoot, relativePath);
  await mkdir(destination, { recursive: true });
  await copyFile(path.join(source, "package.json"), path.join(destination, "package.json"));
  await rm(path.join(destination, "dist"), { recursive: true, force: true });
  await cp(path.join(source, "dist"), path.join(destination, "dist"), { recursive: true });
}

await mkdir(resourcesRoot, { recursive: true });
await mkdir(binariesRoot, { recursive: true });

const lock = await readFile(path.join(repositoryRoot, "package-lock.json"));
const marker = `${createHash("sha256").update(lock).digest("hex")}\n`;
let currentMarker = "";
try {
  currentMarker = await readFile(markerPath, "utf8");
} catch {
  // A missing marker means the production staging area must be rebuilt.
}

if (currentMarker !== marker) {
  const safePrefix = `${resourcesRoot}${path.sep}`;
  if (!stagedAppRoot.startsWith(safePrefix))
    throw new Error("Refusing to clear unsafe staging path");
  await rm(stagedAppRoot, { recursive: true, force: true });
  await mkdir(stagedAppRoot, { recursive: true });
  await copyFile(
    path.join(repositoryRoot, "package.json"),
    path.join(stagedAppRoot, "package.json"),
  );
  await copyFile(
    path.join(repositoryRoot, "package-lock.json"),
    path.join(stagedAppRoot, "package-lock.json"),
  );

  await cp(
    path.join(repositoryRoot, "vendor", "homebrewery"),
    path.join(stagedAppRoot, "vendor", "homebrewery"),
    {
      recursive: true,
    },
  );
  const npmCommand = process.platform === "win32" ? "npm.cmd" : "npm";
  await run(npmCommand, ["ci", "--omit=dev", "--ignore-scripts"], { cwd: stagedAppRoot });
  const browserRoot = path.join(stagedAppRoot, "ms-playwright");
  await run(
    process.execPath,
    [path.join(stagedAppRoot, "node_modules/playwright/cli.js"), "install", "chromium"],
    {
      cwd: stagedAppRoot,
      env: { ...process.env, PLAYWRIGHT_BROWSERS_PATH: browserRoot },
    },
  );
  await writeFile(markerPath, marker, "utf8");
}

for (const workspace of [
  "apps/web",
  "packages/ai",
  "packages/core",
  "packages/images",
  "packages/markdown",
  "packages/renderer",
]) {
  await copyWorkspace(workspace);
}
await copyFile(
  path.join(desktopRoot, "scripts/desktop-sidecar.mjs"),
  path.join(stagedAppRoot, "desktop-sidecar.mjs"),
);

const rustc = path.join(
  os.homedir(),
  ".cargo",
  "bin",
  process.platform === "win32" ? "rustc.exe" : "rustc",
);
const targetTriple = await output(rustc, ["--print", "host-tuple"]);
const executableSuffix = process.platform === "win32" ? ".exe" : "";
const sidecarPath = path.join(binariesRoot, `brewvault-node-${targetTriple}${executableSuffix}`);
await copyFile(process.execPath, sidecarPath);
if (process.platform !== "win32") await chmod(sidecarPath, 0o755);

process.stdout.write(`Prepared BrewVault desktop sidecar for ${targetTriple}\n`);

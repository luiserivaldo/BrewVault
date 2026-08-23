#!/usr/bin/env node
import { access } from "node:fs/promises";
import { fileURLToPath } from "node:url";

const entrypoint = new URL("../dist/index.js", import.meta.url);

try {
  await access(fileURLToPath(entrypoint));
} catch {
  console.error("homebrew-pipeline has not been built; run: npm run build");
  process.exitCode = 1;
}

if (!process.exitCode) await import(entrypoint.href);

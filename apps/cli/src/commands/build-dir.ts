import { BatchBuildService } from "@homebrew-pipeline/core";

export async function buildDirectory(directory: string) {
  const result = await new BatchBuildService().buildDirectory(directory);
  for (const file of result.files) {
    const detail = file.error ? ` — ${file.error}` : "";
    console.log(`${file.status.padEnd(9)} ${file.sourcePath}${detail}`);
  }
  console.log(
    `Summary: ${result.counts.unchanged} unchanged, ${result.counts.rebuilt} rebuilt, ${result.counts.failed} failed`,
  );
  return result;
}

import path from "node:path";
import { JobStore, listJobManifests } from "@homebrew-pipeline/core";

export async function printJobs(stateRootArgument?: string) {
  const stateRoot = path.resolve(stateRootArgument ?? ".homebrew-pipeline");
  const manifests = await listJobManifests(stateRoot);
  if (manifests.length === 0) {
    console.log(`No jobs in ${stateRoot}`);
    return;
  }
  for (const manifest of manifests) {
    console.log(
      `${manifest.id}  ${manifest.state.padEnd(8)}  ${manifest.currentStage ?? "-"}  ${manifest.source.path}`,
    );
  }
}

export async function printJob(jobId: string, stateRootArgument?: string) {
  const stateRoot = path.resolve(stateRootArgument ?? ".homebrew-pipeline");
  const manifest = await new JobStore(stateRoot, jobId).readManifest();
  console.log(JSON.stringify(manifest, null, 2));
}

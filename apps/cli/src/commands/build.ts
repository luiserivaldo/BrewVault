import { BuildService } from "@homebrew-pipeline/core";

export async function buildDocument(sourceArgument: string, outputArgument?: string) {
  return new BuildService().build(sourceArgument, outputArgument);
}

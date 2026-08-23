import { BuildService } from "@homebrew-pipeline/core";

export async function buildDocument(
  sourceArgument: string,
  outputArgument?: string,
  options: {
    imagePrompt?: string;
    imageSeed?: number;
    rewriteInstruction?: string;
    aiImagePrompt?: boolean;
  } = {},
) {
  return new BuildService().build(sourceArgument, outputArgument, options);
}

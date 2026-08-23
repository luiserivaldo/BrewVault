#!/usr/bin/env node
import { Command } from "commander";
import { PipelineError } from "@homebrew-pipeline/core";
import { buildDocument } from "./commands/build.js";
import { buildDirectory } from "./commands/build-dir.js";
import { runDoctor } from "./commands/doctor.js";
import { printJob, printJobs } from "./commands/jobs.js";

const program = new Command()
  .name("homebrew-pipeline")
  .description("Render local Markdown through a pinned Homebrewery checkout")
  .version("0.1.0");

program
  .command("doctor")
  .description("Report local pipeline dependencies without changing the system")
  .action(async () => {
    const report = await runDoctor();
    for (const check of report.checks) {
      console.log(`${check.status.toUpperCase().padEnd(13)} ${check.name}: ${check.detail}`);
    }
    if (!report.healthy) process.exitCode = 1;
  });

program
  .command("jobs")
  .description("List durable pipeline jobs")
  .option("--state-root <directory>", "Pipeline state directory")
  .action(async (options: { stateRoot?: string }) => {
    await printJobs(options.stateRoot);
  });

program
  .command("job")
  .description("Show one job manifest")
  .argument("<id>", "Job identifier")
  .option("--state-root <directory>", "Pipeline state directory")
  .action(async (id: string, options: { stateRoot?: string }) => {
    await printJob(id, options.stateRoot);
  });

program
  .command("build")
  .description("Render one Markdown file to a verified Letter PDF")
  .argument("<file>", "Markdown source file")
  .option("-o, --output <file>", "PDF output path")
  .option("--image-prompt <text>", "Manual prompt for a configured ComfyUI provider")
  .option("--image-seed <number>", "Deterministic ComfyUI seed", (value) => Number(value))
  .option("--ai-rewrite <instruction>", "Explicitly enable bounded prose rewriting")
  .option("--ai-image-prompt", "Explicitly generate the ComfyUI prompt from bounded context")
  .action(
    async (
      file: string,
      options: {
        output?: string;
        imagePrompt?: string;
        imageSeed?: number;
        aiRewrite?: string;
        aiImagePrompt?: boolean;
      },
    ) => {
      const result = await buildDocument(file, options.output, {
        ...(options.imagePrompt ? { imagePrompt: options.imagePrompt } : {}),
        ...(options.imageSeed === undefined ? {} : { imageSeed: options.imageSeed }),
        ...(options.aiRewrite ? { rewriteInstruction: options.aiRewrite } : {}),
        ...(options.aiImagePrompt ? { aiImagePrompt: true } : {}),
      });
      console.log(`Built ${result.outputPath}`);
      console.log(
        `Verified ${result.verification.pageCount} Letter page(s), ${result.verification.text.length} extracted characters`,
      );
    },
  );

program
  .command("build-dir")
  .description("Build every included Markdown file under a directory")
  .argument("<directory>", "Project source directory")
  .option("--image-prompt <text>", "Manual prompt for a configured ComfyUI provider")
  .option("--image-seed <number>", "Deterministic ComfyUI seed", (value) => Number(value))
  .option("--ai-rewrite <instruction>", "Explicitly enable bounded prose rewriting")
  .option("--ai-image-prompt", "Explicitly generate the ComfyUI prompt from bounded context")
  .action(
    async (
      directory: string,
      options: {
        imagePrompt?: string;
        imageSeed?: number;
        aiRewrite?: string;
        aiImagePrompt?: boolean;
      },
    ) => {
      const result = await buildDirectory(directory, {
        ...(options.imagePrompt ? { imagePrompt: options.imagePrompt } : {}),
        ...(options.imageSeed === undefined ? {} : { imageSeed: options.imageSeed }),
        ...(options.aiRewrite ? { rewriteInstruction: options.aiRewrite } : {}),
        ...(options.aiImagePrompt ? { aiImagePrompt: true } : {}),
      });
      if (result.counts.failed > 0) process.exitCode = 1;
    },
  );

program.parseAsync().catch((error: unknown) => {
  if (error instanceof PipelineError) {
    console.error(`ERROR [${error.code}]: ${error.message}`);
    if (error.jobId) console.error(`Job: ${error.jobId}`);
    if (error.stage) console.error(`Stage: ${error.stage}`);
    if (error.logPath) console.error(`Log: ${error.logPath}`);
    process.exitCode = 1;
    return;
  }
  const message = error instanceof Error ? error.message : String(error);
  console.error(`ERROR: ${message}`);
  process.exitCode = 1;
});

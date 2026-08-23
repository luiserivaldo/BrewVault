#!/usr/bin/env node
import { Command } from "commander";
import { buildDocument } from "./commands/build.js";
import { runDoctor } from "./commands/doctor.js";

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
  .command("build")
  .description("Render one Markdown file to a verified Letter PDF")
  .argument("<file>", "Markdown source file")
  .option("-o, --output <file>", "PDF output path")
  .action(async (file: string, options: { output?: string }) => {
    const result = await buildDocument(file, options.output);
    console.log(`Built ${result.outputPath}`);
    console.log(
      `Verified ${result.verification.pageCount} Letter page(s), ${result.verification.text.length} extracted characters`,
    );
  });

program.parseAsync().catch((error: unknown) => {
  const message = error instanceof Error ? error.message : String(error);
  console.error(`ERROR: ${message}`);
  process.exitCode = 1;
});

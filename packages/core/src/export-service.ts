import { createHash } from "node:crypto";
import { constants } from "node:fs";
import {
  copyFile,
  link,
  lstat,
  mkdir,
  readFile,
  realpath,
  rename,
  stat,
  unlink,
} from "node:fs/promises";
import path from "node:path";
import type { JobManifest } from "./job-manifest.js";

export type ExportResult =
  | { status: "confirmation-required"; destinationPath: string }
  | { status: "exported"; destinationPath: string; sha256: string; size: number };

function errorCode(error: unknown) {
  return error instanceof Error && "code" in error ? error.code : undefined;
}

export class ExportService {
  async exportPdf(input: {
    job: JobManifest;
    destinationPath: string;
    overwriteConfirmed: boolean;
  }): Promise<ExportResult> {
    if (
      input.job.state !== "complete" ||
      input.job.stages.verify.status !== "completed" ||
      input.job.stages.install.status !== "completed" ||
      !input.job.artifacts.verification ||
      !input.job.artifacts.outputPdf
    ) {
      throw new Error(
        `Job ${input.job.id} does not have completed verification and install evidence`,
      );
    }
    const sourcePath = await realpath(path.resolve(input.job.outputPath));
    if (!(await stat(sourcePath)).isFile() || path.extname(sourcePath).toLowerCase() !== ".pdf") {
      throw new Error(`Verified export source is not a PDF file: ${sourcePath}`);
    }
    const expectedSha256 = input.job.artifacts.outputPdf.sha256;
    const sourceSha256 = createHash("sha256")
      .update(await readFile(sourcePath))
      .digest("hex");
    if (sourceSha256 !== expectedSha256) {
      throw new Error(`Verified PDF changed after job ${input.job.id} completed`);
    }
    const destinationPath = path.resolve(input.destinationPath);
    if (path.extname(destinationPath).toLowerCase() !== ".pdf") {
      throw new Error(`PDF export destination must end in .pdf: ${destinationPath}`);
    }
    if (sourcePath === destinationPath) {
      throw new Error("PDF export destination must differ from the managed output");
    }
    let destinationExists = false;
    try {
      const destination = await lstat(destinationPath);
      if (destination.isSymbolicLink() || !destination.isFile()) {
        throw new Error(`Refusing to overwrite a non-file or symbolic link: ${destinationPath}`);
      }
      destinationExists = true;
    } catch (error) {
      if (errorCode(error) !== "ENOENT") throw error;
    }
    if (destinationExists && !input.overwriteConfirmed) {
      return { status: "confirmation-required", destinationPath };
    }

    const parent = path.dirname(destinationPath);
    await mkdir(parent, { recursive: true });
    const temporary = path.join(
      parent,
      `.${path.basename(destinationPath)}.${process.pid}.${Date.now()}.tmp`,
    );
    try {
      await copyFile(sourcePath, temporary, constants.COPYFILE_EXCL);
      const temporarySha256 = createHash("sha256")
        .update(await readFile(temporary))
        .digest("hex");
      if (temporarySha256 !== expectedSha256) {
        throw new Error(`Verified PDF changed while job ${input.job.id} was being exported`);
      }
      if (destinationExists) {
        await rename(temporary, destinationPath);
      } else {
        try {
          await link(temporary, destinationPath);
        } catch (error) {
          if (errorCode(error) === "EEXIST") {
            return { status: "confirmation-required", destinationPath };
          }
          throw error;
        }
      }
    } finally {
      await unlink(temporary).catch(() => undefined);
    }
    const contents = await readFile(destinationPath);
    const destinationSha256 = createHash("sha256").update(contents).digest("hex");
    if (destinationSha256 !== expectedSha256) {
      throw new Error(`Exported PDF digest does not match verified job ${input.job.id}`);
    }
    return {
      status: "exported",
      destinationPath,
      sha256: destinationSha256,
      size: contents.length,
    };
  }
}

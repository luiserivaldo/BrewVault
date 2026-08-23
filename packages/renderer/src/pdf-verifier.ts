import { execFile } from "node:child_process";
import { stat } from "node:fs/promises";
import { promisify } from "node:util";

const execFileAsync = promisify(execFile);

export interface VerifyPdfInput {
  pdfPath: string;
  expectedPaper: "letter";
}

export interface VerificationResult {
  valid: boolean;
  pageCount: number;
  widthPoints: number | undefined;
  heightPoints: number | undefined;
  text: string;
  errors: string[];
}

export interface PdfVerifier {
  verify(input: VerifyPdfInput): Promise<VerificationResult>;
}

export class PopplerPdfVerifier implements PdfVerifier {
  async verify(input: VerifyPdfInput): Promise<VerificationResult> {
    const errors: string[] = [];
    try {
      const size = (await stat(input.pdfPath)).size;
      if (size === 0) errors.push("PDF is empty");
    } catch {
      errors.push("PDF does not exist");
    }
    if (errors.length)
      return {
        valid: false,
        pageCount: 0,
        widthPoints: undefined,
        heightPoints: undefined,
        text: "",
        errors,
      };

    let info = "";
    let text = "";
    try {
      info = (await execFileAsync("pdfinfo", [input.pdfPath])).stdout;
      text = (await execFileAsync("pdftotext", [input.pdfPath, "-"])).stdout.trim();
    } catch (error) {
      errors.push(`Poppler failed: ${error instanceof Error ? error.message : String(error)}`);
    }

    const pageCount = Number(/^Pages:\s+(\d+)/m.exec(info)?.[1] ?? 0);
    const sizeMatch = /^Page size:\s+([\d.]+) x ([\d.]+) pts/m.exec(info);
    const widthPoints = sizeMatch ? Number(sizeMatch[1]) : undefined;
    const heightPoints = sizeMatch ? Number(sizeMatch[2]) : undefined;
    if (pageCount < 1) errors.push("PDF has no pages");
    if (!text) errors.push("PDF has no extractable text");
    if (
      input.expectedPaper === "letter" &&
      (widthPoints === undefined ||
        heightPoints === undefined ||
        Math.abs(widthPoints - 612) > 1 ||
        Math.abs(heightPoints - 792) > 1)
    ) {
      errors.push(
        `Expected Letter page size, got ${widthPoints ?? "?"} x ${heightPoints ?? "?"} pts`,
      );
    }
    return { valid: errors.length === 0, pageCount, widthPoints, heightPoints, text, errors };
  }
}

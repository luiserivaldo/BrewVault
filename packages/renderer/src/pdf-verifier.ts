import { execFile } from "node:child_process";
import { readFile, stat } from "node:fs/promises";
import { promisify } from "node:util";
import { getDocument } from "pdfjs-dist/legacy/build/pdf.mjs";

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

export class PortablePdfVerifier implements PdfVerifier {
  async verify(input: VerifyPdfInput): Promise<VerificationResult> {
    const errors: string[] = [];
    let data: Uint8Array;
    try {
      data = new Uint8Array(await readFile(input.pdfPath));
      if (data.byteLength === 0) errors.push("PDF is empty");
    } catch {
      errors.push("PDF does not exist");
      data = new Uint8Array();
    }
    if (errors.length) {
      return {
        valid: false,
        pageCount: 0,
        widthPoints: undefined,
        heightPoints: undefined,
        text: "",
        errors,
      };
    }

    let pageCount = 0;
    let widthPoints: number | undefined;
    let heightPoints: number | undefined;
    let text = "";
    const loading = getDocument({ data });
    try {
      const document = await loading.promise;
      pageCount = document.numPages;
      const pageText: string[] = [];
      for (let index = 1; index <= document.numPages; index += 1) {
        const page = await document.getPage(index);
        if (index === 1) {
          const viewport = page.getViewport({ scale: 1 });
          widthPoints = viewport.width;
          heightPoints = viewport.height;
        }
        const content = await page.getTextContent();
        pageText.push(
          content.items.flatMap((item) => ("str" in item && item.str ? [item.str] : [])).join(" "),
        );
        page.cleanup();
      }
      text = pageText.join("\n").trim();
      await document.cleanup();
    } catch (error) {
      errors.push(`PDF.js failed: ${error instanceof Error ? error.message : String(error)}`);
    } finally {
      await loading.destroy();
    }

    validatePdf(input, { pageCount, widthPoints, heightPoints, text }, errors);
    return { valid: errors.length === 0, pageCount, widthPoints, heightPoints, text, errors };
  }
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
    validatePdf(input, { pageCount, widthPoints, heightPoints, text }, errors);
    return { valid: errors.length === 0, pageCount, widthPoints, heightPoints, text, errors };
  }
}

function validatePdf(
  input: VerifyPdfInput,
  result: Pick<VerificationResult, "pageCount" | "widthPoints" | "heightPoints" | "text">,
  errors: string[],
) {
  if (result.pageCount < 1) errors.push("PDF has no pages");
  if (!result.text) errors.push("PDF has no extractable text");
  if (
    input.expectedPaper === "letter" &&
    (result.widthPoints === undefined ||
      result.heightPoints === undefined ||
      Math.abs(result.widthPoints - 612) > 1 ||
      Math.abs(result.heightPoints - 792) > 1)
  ) {
    errors.push(
      `Expected Letter page size, got ${result.widthPoints ?? "?"} x ${result.heightPoints ?? "?"} pts`,
    );
  }
}

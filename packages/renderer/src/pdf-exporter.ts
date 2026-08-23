import { createReadStream } from "node:fs";
import { access } from "node:fs/promises";
import { createServer } from "node:http";
import path from "node:path";
import { chromium } from "playwright";
import { homebreweryPaths } from "./homebrewery-renderer.js";

export interface ExportPdfInput {
  html: string;
  outputPath: string;
  assetRoot?: string;
}

const contentTypes: Record<string, string> = {
  ".css": "text/css; charset=utf-8",
  ".jpg": "image/jpeg",
  ".jpeg": "image/jpeg",
  ".png": "image/png",
  ".svg": "image/svg+xml",
  ".woff": "font/woff",
  ".woff2": "font/woff2",
};

function resolveAsset(urlPath: string, assetRoot?: string) {
  const decoded = decodeURIComponent(urlPath);
  if (decoded.startsWith("/pipeline-assets/") && assetRoot) {
    const candidate = path.resolve(assetRoot, decoded.slice("/pipeline-assets/".length));
    const resolvedRoot = path.resolve(assetRoot);
    if (candidate.startsWith(`${resolvedRoot}${path.sep}`)) return candidate;
    return undefined;
  }
  const relative = decoded.startsWith("/themes/")
    ? decoded.slice(1)
    : decoded.startsWith("/assets/")
      ? `themes${decoded}`
      : undefined;
  if (!relative) return undefined;
  const candidate = path.resolve(homebreweryPaths.root, relative);
  const themesRoot = path.resolve(homebreweryPaths.root, "themes");
  if (!candidate.startsWith(`${themesRoot}${path.sep}`)) return undefined;
  return candidate;
}

export class PlaywrightPdfExporter {
  async export(input: ExportPdfInput): Promise<void> {
    const server = createServer(async (request, response) => {
      if (request.url === "/document") {
        response.writeHead(200, { "content-type": "text/html; charset=utf-8" });
        response.end(input.html);
        return;
      }
      const asset = request.url
        ? resolveAsset(new URL(request.url, "http://localhost").pathname, input.assetRoot)
        : undefined;
      if (!asset) {
        response.writeHead(404).end();
        return;
      }
      try {
        await access(asset);
        response.writeHead(200, {
          "content-type": contentTypes[path.extname(asset)] ?? "application/octet-stream",
        });
        createReadStream(asset).pipe(response);
      } catch {
        response.writeHead(404).end();
      }
    });

    await new Promise<void>((resolve, reject) => {
      server.once("error", reject);
      server.listen(0, "127.0.0.1", resolve);
    });
    const address = server.address();
    if (!address || typeof address === "string")
      throw new Error("Unable to create local render server");
    const origin = `http://127.0.0.1:${address.port}`;

    let browser;
    try {
      browser = await chromium.launch({ headless: true });
      const context = await browser.newContext({ locale: "en-US", timezoneId: "UTC" });
      const page = await context.newPage();
      await page.route("**/*", async (route) => {
        const requested = new URL(route.request().url());
        if (requested.origin === origin) await route.continue();
        else await route.abort("blockedbyclient");
      });
      await page.goto(`${origin}/document`, { waitUntil: "networkidle" });
      await page.evaluate(async () => {
        await document.fonts.ready;
        await Promise.all(
          [...document.images].map((image) =>
            image.complete ? Promise.resolve() : image.decode(),
          ),
        );
      });
      await page.pdf({
        path: input.outputPath,
        format: "Letter",
        printBackground: true,
        margin: { top: "0", right: "0", bottom: "0", left: "0" },
        preferCSSPageSize: false,
      });
      await context.close();
    } finally {
      await browser?.close();
      await new Promise<void>((resolve, reject) =>
        server.close((error) => (error ? reject(error) : resolve())),
      );
    }
  }
}

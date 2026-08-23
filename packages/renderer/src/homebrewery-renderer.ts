import { readFile } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import less from "less";

export interface RenderOptions {
  title?: string;
  theme?: "5ePHB";
}

export interface DocumentRenderer {
  render(markdown: string, options?: RenderOptions): Promise<string>;
}

const repositoryRoot =
  process.env.BREWVAULT_RESOURCE_ROOT ?? fileURLToPath(new URL("../../../", import.meta.url));
const homebreweryRoot = path.join(repositoryRoot, "vendor/homebrewery");

export const homebreweryPaths = {
  root: homebreweryRoot,
  packageJson: path.join(homebreweryRoot, "package.json"),
  markdownModule: path.join(homebreweryRoot, "shared/markdown.js"),
  blankTheme: path.join(homebreweryRoot, "themes/V3/Blank/style.less"),
  phbTheme: path.join(homebreweryRoot, "themes/V3/5ePHB/style.less"),
} as const;

export const HOMEBREWERY_REVISION = "f88d6fd844863add0d0dde01bea2c6fb069c4bdd";
export const RENDERER_VERSION = "0.1.0";

interface HomebreweryMarkdown {
  render(markdown: string, pageNumber?: number): string;
}

let compiledCss: Promise<string> | undefined;

function escapeHtml(value: string) {
  return value
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;");
}

async function loadThemeCss() {
  compiledCss ??= (async () => {
    const entries = [homebreweryPaths.blankTheme, homebreweryPaths.phbTheme];
    const outputs = await Promise.all(
      entries.map(async (filename) => {
        const source = await readFile(filename, "utf8");
        const result = await less.render(source, {
          filename,
          paths: [homebreweryRoot],
          rewriteUrls: "all",
          math: "always",
        });
        return result.css;
      }),
    );

    return outputs
      .join("\n")
      .replaceAll("url('/assets/", "url('/themes/assets/")
      .replaceAll('url("/assets/', 'url("/themes/assets/')
      .replaceAll("url(/assets/", "url(/themes/assets/");
  })();
  return compiledCss;
}

export class HomebreweryDocumentRenderer implements DocumentRenderer {
  async render(markdown: string, options: RenderOptions = {}): Promise<string> {
    const imported = (await import(pathToFileURL(homebreweryPaths.markdownModule).href)) as {
      default: HomebreweryMarkdown;
    };
    const HomebreweryMarkdown = imported.default;
    if (typeof HomebreweryMarkdown?.render !== "function") {
      throw new Error(
        `Pinned Homebrewery no longer exports default.render from ${homebreweryPaths.markdownModule}`,
      );
    }

    const pages = markdown.split(/^(?=\\page(?:break)?(?: *\{[^\n{}]*\})?$)/m);
    const renderedPages = pages.map((rawPage, index) => {
      const withoutPageMarker = rawPage.startsWith("\\page")
        ? rawPage.slice(rawPage.indexOf("\n") + 1)
        : rawPage;
      const balancedColumns = `${withoutPageMarker}\n\n&nbsp;\n\\column\n&nbsp;`;
      const contents = HomebreweryMarkdown.render(balancedColumns, index);
      return `<section class="page" id="p${index + 1}" data-index="${index}"><div class="columnWrapper">${contents}</div></section>`;
    });
    const css = await loadThemeCss();
    const title = escapeHtml(options.title ?? "Homebrewery document");

    return `<!doctype html>
<html lang="en">
<head>
  <meta charset="utf-8">
  <title>${title}</title>
  <style>${css}</style>
  <style>
    html, body { margin: 0; padding: 0; background: white; }
    .page { break-after: page; page-break-after: always; }
    .page:last-child { break-after: auto; page-break-after: auto; }
    .pipeline-block-marker { height: 0 !important; margin: 0 !important; padding: 0 !important; }
  </style>
</head>
<body>${renderedPages.join("\n")}</body>
</html>`;
  }
}

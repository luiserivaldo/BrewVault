import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

const appRoot = process.env.BREWVAULT_RESOURCE_ROOT;
if (!appRoot) throw new Error("BREWVAULT_RESOURCE_ROOT is required");

const webModule = path.join(appRoot, "apps/web/dist/server/server/app.js");
const { createWebApp } = await import(pathToFileURL(webModule).href);
const app = await createWebApp({ logger: false });
await app.listen({ host: "127.0.0.1", port: 0 });

const address = app.server.address();
if (!address || typeof address === "string") throw new Error("Desktop server has no TCP address");
process.stdout.write(`BREWVAULT_READY=http://127.0.0.1:${address.port}\n`);

async function stop() {
  await app.close();
  process.exit(0);
}

process.once("SIGINT", () => void stop());
process.once("SIGTERM", () => void stop());

// Keep this module visibly executable as a standalone resource.
void fileURLToPath(import.meta.url);

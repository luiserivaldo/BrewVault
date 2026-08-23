#!/usr/bin/env node
import path from "node:path";
import { fileURLToPath } from "node:url";
import { z } from "zod";
import { createWebApp } from "./app.js";

export const WEB_HOST = "127.0.0.1" as const;

export async function startWebServer(
  port = z.coerce
    .number()
    .int()
    .min(1)
    .max(65535)
    .parse(process.env.PORT ?? 4173),
) {
  const app = await createWebApp({ logger: true });
  await app.listen({ host: WEB_HOST, port });
  return app;
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  startWebServer().catch((error: unknown) => {
    console.error(error instanceof Error ? error.message : String(error));
    process.exitCode = 1;
  });
}

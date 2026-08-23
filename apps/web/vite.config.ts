import { fileURLToPath, URL } from "node:url";
import { defineConfig } from "vite";

export default defineConfig({
  root: fileURLToPath(new URL("./", import.meta.url)),
  build: {
    outDir: "dist/client",
    emptyOutDir: true,
  },
});

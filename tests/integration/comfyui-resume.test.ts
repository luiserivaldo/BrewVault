import { spawn } from "node:child_process";
import { createServer } from "node:http";
import { mkdtemp, readFile, stat, writeFile } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { describe, expect, it } from "vitest";

async function waitForState(statePath: string) {
  const deadline = Date.now() + 10_000;
  while (Date.now() < deadline) {
    try {
      const state = JSON.parse(await readFile(statePath, "utf8")) as { status: string };
      if (state.status === "polling") return;
    } catch {
      // The child writes the state immediately after submission.
    }
    await new Promise((resolve) => setTimeout(resolve, 25));
  }
  throw new Error("Timed out waiting for ComfyUI resume state");
}

function runChild(arguments_: string[]) {
  const child = spawn(
    process.execPath,
    ["--import", "tsx", "tests/helpers/comfy-provider-child.ts", ...arguments_],
    { cwd: path.resolve("."), stdio: ["ignore", "pipe", "pipe"] },
  );
  let output = "";
  child.stdout.on("data", (chunk: Buffer) => (output += chunk.toString()));
  child.stderr.on("data", (chunk: Buffer) => (output += chunk.toString()));
  return { child, output: () => output };
}

describe("ComfyUI process recovery", () => {
  it("resumes polling after SIGKILL without a duplicate submission", async () => {
    const root = await mkdtemp(path.join(os.tmpdir(), "pipeline-comfy-resume-"));
    const workflowPath = path.join(root, "workflow.json");
    const destinationRoot = path.join(root, "assets");
    const statePath = path.join(root, "state/resume.json");
    const resultPath = path.join(root, "resolved.json");
    await writeFile(
      workflowPath,
      JSON.stringify({
        "1": { class_type: "CLIPTextEncode", inputs: { text: "" } },
        "2": { class_type: "KSampler", inputs: { seed: 0 } },
        "3": { class_type: "SaveImage", inputs: { filename_prefix: "" } },
      }),
    );
    let submissions = 0;
    let complete = false;
    let submittedPrompt: unknown;
    const server = createServer(async (request, response) => {
      const url = new URL(request.url ?? "/", "http://127.0.0.1");
      if (url.pathname === "/system_stats") {
        response.writeHead(200, { "content-type": "application/json" }).end("{}");
        return;
      }
      if (url.pathname === "/prompt" && request.method === "POST") {
        submissions += 1;
        const chunks: Buffer[] = [];
        for await (const chunk of request) chunks.push(Buffer.from(chunk));
        submittedPrompt = JSON.parse(Buffer.concat(chunks).toString("utf8"));
        response
          .writeHead(200, { "content-type": "application/json" })
          .end(JSON.stringify({ prompt_id: "durable-prompt" }));
        return;
      }
      if (url.pathname === "/history/durable-prompt") {
        const body = complete
          ? {
              "durable-prompt": {
                outputs: {
                  "3": {
                    images: [{ filename: "owl.png", subfolder: "", type: "output" }],
                  },
                },
              },
            }
          : { "durable-prompt": { outputs: {} } };
        response.writeHead(200, { "content-type": "application/json" }).end(JSON.stringify(body));
        return;
      }
      if (url.pathname === "/view") {
        response.writeHead(200, { "content-type": "image/png" });
        response.end(Buffer.from("89504e470d0a1a0a", "hex"));
        return;
      }
      response.writeHead(404).end();
    });
    await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
    const address = server.address();
    if (!address || typeof address === "string") throw new Error("Mock server did not bind");
    const arguments_ = [
      `http://127.0.0.1:${address.port}`,
      workflowPath,
      destinationRoot,
      statePath,
      resultPath,
    ];
    try {
      const first = runChild(arguments_);
      await waitForState(statePath);
      expect(submissions).toBe(1);
      first.child.kill("SIGKILL");
      await new Promise<void>((resolve) => first.child.once("exit", () => resolve()));

      complete = true;
      const resumed = runChild(arguments_);
      const exitCode = await new Promise<number | null>((resolve) =>
        resumed.child.once("exit", resolve),
      );
      expect(exitCode, resumed.output()).toBe(0);
      expect(submissions).toBe(1);
      expect(await stat(resultPath)).toBeDefined();
      const resolved = JSON.parse(await readFile(resultPath, "utf8")) as {
        children: Array<{ resolvedPath?: string; checksum?: string }>;
      };
      expect(resolved.children[0]?.resolvedPath).toMatch(/^\/pipeline-assets\//);
      expect(resolved.children[0]?.checksum).toMatch(/^[a-f0-9]{64}$/);
      expect(JSON.parse(await readFile(statePath, "utf8"))).toMatchObject({
        promptId: "durable-prompt",
        status: "complete",
      });
      expect(submittedPrompt).toMatchObject({
        prompt: {
          "1": { inputs: { text: "a clockwork owl in an orchard" } },
          "2": { inputs: { seed: 42 } },
          "3": { inputs: { filename_prefix: "resume-test" } },
        },
      });
    } finally {
      await new Promise<void>((resolve, reject) =>
        server.close((error) => (error ? reject(error) : resolve())),
      );
    }
  }, 30_000);
});

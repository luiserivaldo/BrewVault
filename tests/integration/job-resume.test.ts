import { spawn } from "node:child_process";
import { cp, mkdtemp, readFile, readdir } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { describe, expect, it } from "vitest";

async function waitForRender(stateRoot: string) {
  const deadline = Date.now() + 10_000;
  while (Date.now() < deadline) {
    try {
      const [jobId] = await readdir(path.join(stateRoot, "jobs"));
      if (jobId) {
        const manifest = JSON.parse(
          await readFile(path.join(stateRoot, "jobs", jobId, "manifest.json"), "utf8"),
        ) as { currentStage?: string; stages: { render: { status: string } } };
        if (manifest.currentStage === "render" && manifest.stages.render.status === "running") {
          return jobId;
        }
      }
    } catch {
      // The job directory is created asynchronously by the child process.
    }
    await new Promise((resolve) => setTimeout(resolve, 50));
  }
  throw new Error("Timed out waiting for the child build to enter render");
}

function runCli(arguments_: string[], environment: NodeJS.ProcessEnv) {
  const child = spawn(
    process.execPath,
    ["--import", "tsx", "apps/cli/src/index.ts", ...arguments_],
    {
      cwd: path.resolve("."),
      env: environment,
      stdio: ["ignore", "pipe", "pipe"],
    },
  );
  let output = "";
  child.stdout.on("data", (chunk: Buffer) => (output += chunk.toString()));
  child.stderr.on("data", (chunk: Buffer) => (output += chunk.toString()));
  return { child, output: () => output };
}

describe("job recovery", () => {
  it("resumes solely from disk after SIGKILL during render", async () => {
    const root = await mkdtemp(path.join(os.tmpdir(), "pipeline-resume-"));
    await cp("tests/fixtures/obsidian-project", root, {
      recursive: true,
      filter: (source) => !source.includes(`${path.sep}.homebrew-pipeline${path.sep}jobs`),
    });
    const source = path.join(root, "source.md");
    const output = path.join(root, "PDF/resumed.pdf");
    const stateRoot = path.join(root, ".homebrew-pipeline");
    const first = runCli(["build", source, "--output", output], {
      ...process.env,
      NODE_ENV: "test",
      PIPELINE_TEST_RENDER_DELAY_MS: "30000",
    });
    const jobId = await waitForRender(stateRoot);
    first.child.kill("SIGKILL");
    await new Promise<void>((resolve) => first.child.once("exit", () => resolve()));

    const interrupted = JSON.parse(
      await readFile(path.join(stateRoot, "jobs", jobId, "manifest.json"), "utf8"),
    ) as { currentStage?: string; stages: { render: { status: string } } };
    expect(interrupted.currentStage).toBe("render");
    expect(interrupted.stages.render.status).toBe("running");

    const resumed = runCli(["build", source, "--output", output], {
      ...process.env,
      NODE_ENV: "test",
      PIPELINE_TEST_RENDER_DELAY_MS: "0",
    });
    const exitCode = await new Promise<number | null>((resolve) =>
      resumed.child.once("exit", resolve),
    );
    expect(exitCode, resumed.output()).toBe(0);

    const finalManifest = JSON.parse(
      await readFile(path.join(stateRoot, "jobs", jobId, "manifest.json"), "utf8"),
    ) as { state: string };
    expect(finalManifest.state).toBe("complete");
    const log = await readFile(path.join(stateRoot, "jobs", jobId, "logs/job.log"), "utf8");
    expect(log.match(/"event":"stage.started"[^\n]+"stage":"snapshot"/g)).toHaveLength(1);
    expect(log.match(/"event":"stage.started"[^\n]+"stage":"render"/g)).toHaveLength(2);
  }, 60_000);
});

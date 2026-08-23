import { describe, expect, it, vi } from "vitest";
import { FolderWatchService } from "../apps/web/src/server/watch-service.js";

describe("M9 folder watch service", () => {
  it("debounces Markdown changes into the existing batch builder and stops cleanly", async () => {
    vi.useFakeTimers();
    let listener: ((event: string, filename: string | Buffer | null) => void) | undefined;
    const close = vi.fn();
    const buildDirectory = vi.fn(async () => ({
      files: [],
      counts: { unchanged: 1, rebuilt: 2, failed: 0 },
    }));
    const service = new FolderWatchService(
      { buildDirectory },
      {
        debounceMs: 25,
        watchFactory: (_directory, nextListener) => {
          listener = nextListener;
          return { close };
        },
      },
    );

    await service.start("vault", "/vault/Notes");
    listener?.("change", "first.md");
    listener?.("change", "second.md");
    listener?.("change", "ignored.png");
    await vi.advanceTimersByTimeAsync(25);

    expect(buildDirectory).toHaveBeenCalledTimes(1);
    expect(buildDirectory).toHaveBeenCalledWith("/vault/Notes");
    expect(service.status("vault")).toMatchObject({
      active: true,
      building: false,
      counts: { unchanged: 1, rebuilt: 2, failed: 0 },
    });

    await service.stop("vault");
    expect(close).toHaveBeenCalledOnce();
    expect(service.status("vault").active).toBe(false);
    vi.useRealTimers();
  });
});

import {
  JsonHttpTextTransformProvider,
  MAX_TRANSFORM_INPUT_CHARACTERS,
  TextTransformError,
  TextTransformService,
  jsonHttpTransformConfigSchema,
  type TextTransformProvider,
} from "@homebrew-pipeline/ai";
import { describe, expect, it, vi } from "vitest";

describe("bounded text-transform provider contract", () => {
  it("sends one strict request object with no history, tools, or operational context", async () => {
    const transform = vi.fn<TextTransformProvider["transform"]>(async () => ({
      task: "image_prompt",
      prompt: "A brass owl against a quiet moon",
      negativePrompt: "letters, watermark",
      notes: [],
    }));
    const service = new TextTransformService({ transform });
    await expect(
      service.transform({
        task: "image_prompt",
        title: "Clockwork Owl",
        summary: "A guardian construct.",
        requirements: { orientation: "portrait", noText: true },
        maxOutputTokens: 256,
      }),
    ).resolves.toMatchObject({ task: "image_prompt", prompt: expect.any(String) });
    expect(transform).toHaveBeenCalledTimes(1);
    expect(transform.mock.calls[0]?.[0]).toEqual({
      task: "image_prompt",
      title: "Clockwork Owl",
      summary: "A guardian construct.",
      requirements: { orientation: "portrait", noText: true },
      maxOutputTokens: 256,
    });
    expect(JSON.stringify(transform.mock.calls[0]?.[0])).not.toMatch(/history|messages|tools|job/i);
  });

  it("rejects oversized input before calling the provider", async () => {
    const transform = vi.fn<TextTransformProvider["transform"]>();
    const service = new TextTransformService({ transform });
    await expect(
      service.transform({
        task: "rewrite",
        text: "x".repeat(MAX_TRANSFORM_INPUT_CHARACTERS),
        instruction: "shorten",
        maxOutputTokens: 256,
      }),
    ).rejects.toMatchObject<Partial<TextTransformError>>({ code: "AI_INPUT_TOO_LARGE" });
    expect(transform).not.toHaveBeenCalled();
  });

  it("rejects malformed provider output before returning it to the caller", async () => {
    const service = new TextTransformService({
      transform: async () => ({ text: "missing task and wrong shape" }),
    });
    await expect(
      service.transform({
        task: "rewrite",
        text: "Original prose.",
        instruction: "Clarify",
        maxOutputTokens: 128,
      }),
    ).rejects.toMatchObject<Partial<TextTransformError>>({ code: "AI_INVALID_RESPONSE" });
  });

  it("keeps credentials out of config/body and enforces the HTTP response contract", async () => {
    expect(() =>
      jsonHttpTransformConfigSchema.parse({
        provider: "json-http",
        url: "https://secret@example.test/transform",
        timeoutSeconds: 30,
        maxOutputTokens: 256,
      }),
    ).toThrow();
    const fetcher = vi.fn<typeof fetch>(async (_url, init) => {
      expect(JSON.parse(String(init?.body))).toEqual({
        task: "rewrite",
        text: "Long rules prose.",
        instruction: "Make concise",
        maxOutputTokens: 64,
      });
      expect(init?.headers).toEqual({ "content-type": "application/json" });
      return new Response(
        JSON.stringify({ task: "rewrite", text: "Concise rules prose.", notes: [] }),
        { status: 200, headers: { "content-type": "application/json" } },
      );
    });
    const provider = new JsonHttpTextTransformProvider(
      {
        provider: "json-http",
        url: "http://127.0.0.1:9999/transform",
        timeoutSeconds: 30,
        maxOutputTokens: 64,
      },
      fetcher,
    );
    const result = await new TextTransformService(provider).transform({
      task: "rewrite",
      text: "Long rules prose.",
      instruction: "Make concise",
      maxOutputTokens: 512,
    });
    expect(result).toMatchObject({ task: "rewrite", text: "Concise rules prose." });
    expect(fetcher).toHaveBeenCalledTimes(1);
  });
});

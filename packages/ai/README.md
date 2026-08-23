# Optional text transforms

`@homebrew-pipeline/ai` is a narrow, provider-neutral boundary for two tasks:
`rewrite` and `image_prompt`. It is never enabled by project configuration
alone; each build must also opt in with `--ai-rewrite <instruction>` and/or
`--ai-image-prompt` (or the equivalent web controls).

## Project configuration

```json
{
  "ai": {
    "provider": "json-http",
    "url": "http://127.0.0.1:11435/transform",
    "credentialEnv": "BREWVAULT_AI_TOKEN",
    "timeoutSeconds": 30,
    "maxOutputTokens": 512
  }
}
```

The optional credential is read from the named environment variable and sent
as a Bearer header. Credentials and embedded-credential URLs are rejected from
project JSON.

## HTTP contract

The adapter makes one `POST` per bounded transform. The JSON body is exactly
one strict request object—never messages/history, tools, job state, filesystem
paths, or orchestration instructions.

Rewrite request/result:

```json
{
  "task": "rewrite",
  "text": "Original prose.",
  "instruction": "Make concise without changing mechanics.",
  "maxOutputTokens": 512
}
```

```json
{
  "task": "rewrite",
  "text": "Concise prose.",
  "notes": []
}
```

Image-prompt request/result:

```json
{
  "task": "image_prompt",
  "title": "Weapon Master",
  "summary": "Bounded document summary.",
  "requirements": { "orientation": "portrait", "noText": true },
  "maxOutputTokens": 512
}
```

```json
{
  "task": "image_prompt",
  "prompt": "A veteran weapon master in a candlelit hall",
  "negativePrompt": "letters, watermark",
  "notes": []
}
```

Requests are capped at 8,000 combined input characters and 2,048 requested
output tokens. Results have task-specific character and list limits. Invalid
input is rejected before the provider call; invalid output is rejected before
it can enter the resolved document IR or a transform artifact.

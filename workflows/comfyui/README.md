# ComfyUI API workflows

Export workflows from ComfyUI in **API format**, then place the JSON inside
the project (or another path below the project root). BrewVault validates the
API graph and mutates three configured node IDs before submission:

- prompt node: `inputs.text`
- sampler node: `inputs.seed`
- save-image node: `inputs.filename_prefix`

Project configuration example:

```json
{
  "images": {
    "provider": "comfyui",
    "url": "http://127.0.0.1:8188",
    "workflow": "./workflows/comfyui/my-workflow.json",
    "timeoutSeconds": 300,
    "pollIntervalMs": 1000,
    "nodes": {
      "prompt": "6",
      "seed": "3",
      "filenamePrefix": "9"
    }
  }
}
```

The node IDs must match keys in the exported graph. ComfyUI remains an
external, explicitly configured service; BrewVault does not start it or
bundle its models. Polling state is persisted inside the durable job so a
restarted build resumes the existing ComfyUI prompt ID rather than submitting
a duplicate.

M6 accepts one generated Obsidian image embed per build because its CLI
contract supplies one manual prompt. Multi-image prompt entry belongs in the
M7 control-panel workflow rather than being guessed from filenames.

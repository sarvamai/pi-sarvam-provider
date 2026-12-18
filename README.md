# Sarvam AI provider for Pi

[Sarvam AI](https://www.sarvam.ai) serves Sarvam 105B and open-weight models from India through an
OpenAI-compatible Chat Completions API. This package adds Sarvam to the [Pi](https://pi.dev) coding agent as the
`sarvam` provider: log in with your API key, then pick a model like `sarvam/glm5.3`.

Maintained by Sarvam AI.

| Property      | Value                                         |
| ------------- | --------------------------------------------- |
| Provider id   | `sarvam`                                      |
| Package       | `@sarvamai/pi-provider`                       |
| Auth          | `/login` (API key) or `SARVAM_API_KEY`        |
| API           | OpenAI Chat Completions (`openai-completions`) |
| Base URL      | `https://api.sarvam.ai/v2`                    |
| Requires      | Pi 1.10.0 or later                            |

## Install

```bash
pi install npm:@sarvamai/pi-provider
```

To try it for one session without adding it to your settings:

```bash
pi -e npm:@sarvamai/pi-provider
```

## Log in

Create an API key in the [Sarvam dashboard](https://dashboard.sarvam.ai), then either:

- run `/login` in Pi, choose **Sarvam AI** and paste the key (Pi stores it in `~/.pi/agent/auth.json`), or
- set `SARVAM_API_KEY` before starting Pi.

A key saved with `/login` takes precedence over the environment variable.

## Models

```bash
pi --model sarvam/glm5.3 "Summarise this repository"
```

| Model                                        | Input       | Context   | `/thinking` levels       |
| -------------------------------------------- | ----------- | --------- | ------------------------ |
| `sarvam/sarvam-105b`                         | text        | 128,000   | off, low, medium, high   |
| `sarvam/glm5.3`                              | text        | 1,048,576 | low, high, max           |
| `sarvam/glm5.3-flash`                        | text, image | 1,048,576 | low, high, max           |
| `sarvam/deepseekv4.1-flash-1214`             | text, image | 1,048,576 | off, low, high, max      |
| `sarvam/deepseekv4.1-flash-1017`             | text, image | 1,048,576 | off, low, high, max      |
| `sarvam/deepseekv4.1-flash-1017-interactive` | text, image | 1,048,576 | off, low, high, max      |
| `sarvam/qwen38-27b`                          | text, image | 262,144   | off, high                |
| `sarvam/gemma4`                              | text, image | 262,144   | off, low, high, max      |

Pi sends the level as `reasoning_effort`, and `off` sends `none`. A level a model does not accept is not offered;
Pi moves to the nearest one it does (Pi's default, `medium`, becomes `high` on the models without it).

- GLM 5.3 and GLM 5.3 Flash always reason, so they have no `off`. On long tasks, GLM 5.3 at `max` can reason for tens
  of thousands of tokens more than at Pi's default (`medium`, sent as `high`), and reasoning is billed as output.
- Qwen 3.8 27B reasons unless thinking is off; it has no effort levels, so its one "on" level is `high`.
- Gemma 4 reasons only when a level is set; choose `off` for direct answers.
- The output cap is 131,072 tokens on GLM 5.3, GLM 5.3 Flash and DeepSeek V4.1 Flash, so long reasoning tasks reach
  the answer, and 32,768 on Sarvam 105B, Qwen 3.8 27B and Gemma 4, so a long prompt still fits their smaller windows. A model
  the catalog does not describe gets a quarter of its window, at most 32,768. Reasoning counts
  toward the cap. A very long reasoning task on Qwen 3.8 27B can use it up before the answer.

Pi refreshes the list from the public `https://api.sarvam.ai/v2/models` listing, so a new serverless model appears
without a package upgrade (it shows no price until a release adds one). The listing is fetched without your API key.
Provisioned Throughput models, which need a dedicated deployment, are never listed, and neither are decision or
embedding models. `sarvam-105b-conversations`, the voice-agent variant with a 32K window and no reasoning, is left out
because a coding session's system prompt and tools do not fit in it.

Costs shown in Pi are Sarvam's rupee list prices per million tokens converted to US dollars at ₹94 per USD, the
rate of Sarvam's USD price view. Some models are on introductory pricing until the end of 2026; see
[Sarvam pricing](https://docs.sarvam.ai/api/getting-started/pricing) for current rates.

## Custom endpoint

To send requests through your own OpenAI-compatible gateway in front of Sarvam, override the base URL in
`~/.pi/agent/models.json`:

```json
{
  "providers": {
    "sarvam": { "baseUrl": "https://llm-gateway.example.com/v2" }
  }
}
```

Your Sarvam key is sent to that gateway, and the model list is read from its `/models`.

## What is sent where

Chat requests (your prompts, files the agent reads, tool definitions and results) and your API key go to
`https://api.sarvam.ai/v2/chat/completions`, or to your custom endpoint. The model listing request carries no key.
The package itself logs nothing.

## Known limitations

- **One Sarvam provider at a time.** The community package `pi-sarvam` also registers the `sarvam` provider id.
  Install only one of them.
- `pi auth check` does not see providers added by extensions
  ([earendil-works/pi#9448](https://github.com/earendil-works/pi/issues/9448)). Use `/login` or `pi --list-models sarvam`.

## Development

```bash
npm install
npm run typecheck
npm test                                  # offline unit tests
SARVAM_API_KEY=... npm run test:live      # live checks against api.sarvam.ai
pi -e ./src/index.ts --list-models sarvam # load the extension from source
```

## Links

- [Sarvam API docs](https://docs.sarvam.ai)
- [Open-weight models and reasoning](https://docs.sarvam.ai/api/token-factory/models)
- [Pi custom providers](https://github.com/earendil-works/pi/blob/main/packages/coding-agent/docs/custom-provider.md)
- [Issues](https://github.com/sarvamai/pi-sarvam-provider/issues)

## License

MIT

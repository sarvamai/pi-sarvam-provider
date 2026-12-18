# Changelog

## [0.1.0]

- Sarvam AI provider for Pi: `/login` with an API key or `SARVAM_API_KEY`, requests on Pi's built-in
  `openai-completions` API at `https://api.sarvam.ai/v2`.
- Models: Sarvam 105B, GLM 5.3, GLM 5.3 Flash, DeepSeek V4.1 Flash 1214, 1017 and 1017 Interactive, Qwen 3.8 27B and
  Gemma 4 31B, with prices, context windows, image input and per-model thinking levels. New serverless chat models
  are picked up from the public `/v2/models` listing; Provisioned Throughput, decision and embedding models are left out.
- Output caps stay well below each window: 131,072 on GLM 5.3, GLM 5.3 Flash and DeepSeek V4.1 Flash, 32,768 on
  Sarvam 105B, Qwen 3.8 27B and Gemma 4, so long reasoning reaches the answer and long code prompts still fit.

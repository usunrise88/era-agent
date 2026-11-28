# @cherrystudio/ai-sdk-provider

Relay helpers for the [Vercel AI SDK](https://ai-sdk.dev/) used across Cherry Studio's
provider integrations: an OpenAI-compatible reranking model and the reasoning
max-tokens transform.

## Installation

```bash
npm install @cherrystudio/ai-sdk-provider
```

## Exports

- `OpenAICompatibleRerankingModel` — reranking over an OpenAI-compatible `/rerank` endpoint.
- `applyReasoningModelMaxTokensConversion` — rewrites max-token fields for reasoning models
  on OpenAI-compatible relays.

See [AI SDK docs](https://ai-sdk.dev/providers/community-providers/custom-providers) for
configuring custom providers.

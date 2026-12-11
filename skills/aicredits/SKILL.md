---
name: aicredits
description: Use AICredits (api.aicredits.in), an OpenAI- and Anthropic-compatible LLM gateway with a prepaid INR wallet. Use when the user wants to pick or compare models by context, modality or price, estimate spend in rupees, point Claude Code, Codex CLI, OpenCode, Cursor or an SDK at AICredits, or fix a 401, 402 or 429 error from it.
---

# AICredits

One API key for Claude, GPT, Gemini, DeepSeek and 400+ other models, paid from a prepaid rupee wallet. Dashboard: https://aicredits.in/dashboard

Never send a real chat request just to test something. Requests cost money. The free checks are `GET /v1/models` and `npx aicredits doctor`.

## 1. Pick a model

`GET https://api.aicredits.in/v1/models` is public and needs no key. Each entry has:

- `id` (use this as the model name, e.g. `anthropic/claude-sonnet-5.5`), `name`, `context_length`, `is_active`
- `mode` (`chat`, `embedding`, `image`, `audio`, `tts`, `rerank`), `input_modalities`, `output_modalities` (can be null on non-chat models)
- `supported_apis`, `endpoints`
- Prices per token: `input_cost_per_token`, `output_cost_per_token`, `cached_input_cost_per_token` in USD, and the same three with an `_inr` suffix in rupees.

Look up one model, in rupees per 1M tokens:

```bash
curl -s https://api.aicredits.in/v1/models | jq -r --arg id "anthropic/claude-sonnet-5.5" '.data[] | select(.id==$id) | {id, context_length, input_inr_per_1m: (.input_cost_per_token_inr*1e6), output_inr_per_1m: (.output_cost_per_token_inr*1e6), cached_inr_per_1m: ((.cached_input_cost_per_token_inr // 0)*1e6)}'
```

Search by name:

```bash
curl -s https://api.aicredits.in/v1/models | jq -r '.data[] | select(.is_active and (.id|test("claude";"i"))) | .id'
```

Cheapest chat models with at least 200k context (id, context, input and output ₹ per 1M):

```bash
curl -s https://api.aicredits.in/v1/models | jq -r '.data | map(select(.is_active and .mode=="chat" and .context_length>=200000)) | sort_by(.input_cost_per_token_inr) | .[:10][] | [.id, .context_length, (.input_cost_per_token_inr*1e6|round), (.output_cost_per_token_inr*1e6|round)] | @tsv'
```

Chat models that accept image input (always use `// []` for modalities, some entries are null):

```bash
curl -s https://api.aicredits.in/v1/models | jq -r '.data[] | select(.is_active and .mode=="chat" and ((.input_modalities // [])|index("image"))) | .id'
```

Models that generate images: swap the filter for `((.output_modalities // [])|index("image"))`. Embeddings: `.mode=="embedding"`.

The same with Python, no jq needed:

```bash
curl -s https://api.aicredits.in/v1/models | python3 -I -c "
import json, sys
m = [x for x in json.load(sys.stdin)['data'] if x['is_active'] and x['mode']=='chat' and 'image' in (x.get('input_modalities') or [])]
m.sort(key=lambda x: x['input_cost_per_token_inr'])
for x in m[:10]: print(x['id'], round(x['input_cost_per_token_inr']*1e6, 2))
"
```

Rules of thumb: coding agents want a long `context_length` and a low cached-input price, since they resend the session each step. Check that `endpoints` includes the path your tool uses (`/v1/chat/completions`, `/v1/messages` or `/v1/responses`).

## 2. Estimate spend in INR

Cost = input tokens × `input_cost_per_token_inr` + output tokens × `output_cost_per_token_inr`. Cached input tokens use `cached_input_cost_per_token_inr`. These are list rates.

```bash
curl -s https://api.aicredits.in/v1/models | jq -r --arg id "anthropic/claude-sonnet-5.5" --argjson i 40000 --argjson o 2000 '.data[] | select(.id==$id) | "₹\((($i*.input_cost_per_token_inr)+($o*.output_cost_per_token_inr)) | .*100 | round/100) for \($i) input + \($o) output tokens"'
```

The amount actually deducted is shown per request on the usage page of the dashboard (https://aicredits.in/dashboard) and may differ slightly from the estimate. Treat the estimate as a planning number and check the usage page after real work.

Control spend: create one key per tool or project in https://aicredits.in/dashboard/keys and set a rupee budget on each. A key that reaches its budget stops, and other keys keep working.

## 3. Set up tools

Keys look like `sk-live-...`, are shown once at creation, and are sent as `Authorization: Bearer <key>`. Keep the key in `AICREDITS_API_KEY` and never write it into a repository.

Fastest path for Claude Code, Codex CLI and OpenCode:

```bash
npx aicredits init      # asks for the key, checks it, configures the tools it finds
npx aicredits doctor    # read-only check of the setup, conflicts and wallet balance
npx aicredits remove    # undo what init changed
```

Open a new terminal afterwards, because environment variables are read at startup. Non-interactive: `npx aicredits init --key "$AICREDITS_API_KEY" --yes`.

Manual settings:

| Client | Base URL | Key |
|---|---|---|
| OpenAI SDK, LangChain, curl, Cursor, Cline, Continue | `https://api.aicredits.in/v1` | `AICREDITS_API_KEY` |
| Claude Code, Anthropic SDK | `https://api.aicredits.in` (no `/v1`, the SDK adds it) | `ANTHROPIC_AUTH_TOKEN` |
| Codex CLI | `https://api.aicredits.in/v1` with `wire_api = "responses"` | `AICREDITS_API_KEY` |
| Gemini-native SDKs (`/v1beta/models/`) | `https://api.aicredits.in` (the SDK adds `/v1beta/models/...`) | `AICREDITS_API_KEY` |

Claude Code, `~/.claude/settings.json`. Do not also set `ANTHROPIC_API_KEY`, or requests may be sent twice:

```json
{
  "env": {
    "ANTHROPIC_BASE_URL": "https://api.aicredits.in",
    "ANTHROPIC_AUTH_TOKEN": "sk-live-...",
    "ANTHROPIC_MODEL": "anthropic/claude-sonnet-5.5"
  }
}
```

Codex CLI, `~/.codex/config.toml` (`wire_api = "chat"` is rejected by current Codex versions):

```toml
model_provider = "aicredits"
model = "openai/gpt-6-luna"

[model_providers.aicredits]
name = "AICredits"
base_url = "https://api.aicredits.in/v1"
env_key = "AICREDITS_API_KEY"
wire_api = "responses"
```

Codex may log `failed to refresh available models`. That is harmless.

OpenAI-compatible SDK in Python:

```python
import os
from openai import OpenAI
client = OpenAI(base_url="https://api.aicredits.in/v1", api_key=os.environ["AICREDITS_API_KEY"])
```

Guides: https://aicredits.in/docs/guides/claude-code, https://aicredits.in/docs/guides/codex-cli, https://aicredits.in/docs/quickstart, https://aicredits.in/docs/authentication

## 4. Diagnose errors

Errors use the OpenAI format `{"error": {"message", "type", "code"}}`. `/v1/messages` uses the Anthropic error format with the same status codes.

- **401 `authentication_error`**: the key is missing, wrong, expired or the account is disabled. Check `Authorization: Bearer sk-...` (no stray space or newline), that it is an `sk-` key and not an `akm-` management key, the base URL (with `/v1` for OpenAI clients, without for Claude Code), and that the key is active in the dashboard. For Claude Code set `ANTHROPIC_AUTH_TOKEN` and unset `ANTHROPIC_API_KEY`. Not charged. https://aicredits.in/docs/troubleshooting/401-invalid-api-key
- **402 `insufficient_quota`**: either the wallet is empty or this key hit its own budget. Run `npx aicredits doctor` to see the balance. Top up at https://aicredits.in/dashboard (Billing, from ₹50, UPI, cards or net banking) or raise the key's budget. Do not retry until fixed. https://aicredits.in/docs/troubleshooting/402-insufficient-balance
- **429 `rate_limit_error`**: requests-per-minute or concurrency limit. Retry with exponential backoff and jitter, lower concurrency, raise the key's rate limit, or use separate keys per service. https://aicredits.in/docs/troubleshooting/429-rate-limit
- **400**: fix the request body. **502, 504**: retry after a short delay. **503**: no provider for that model, pick another model id from `/v1/models`.

Full reference: https://aicredits.in/docs/errors

## 5. Optional: MCP server

A read-only MCP server gives the assistant live model prices, a cost estimator, wallet balance and usage. It needs a management key (`akm-...`) from the Management API page in the dashboard, not an `sk-` key. Setup: https://aicredits.in/docs/mcp

```bash
claude mcp add --transport http aicredits https://api.aicredits.in/mcp --header "Authorization: Bearer akm-YOUR-MANAGEMENT-KEY"
```

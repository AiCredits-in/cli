# aicredits

Use **Claude Code**, **Codex CLI** and **OpenCode** with [AICredits](https://aicredits.in): one API key for Claude, GPT, Gemini, DeepSeek, GLM and 400+ more models, paid in rupees with UPI, cards or net banking, with a GST invoice on every top-up.

```bash
npx aicredits init
```

The command asks for your API key, checks it, shows your wallet balance, and configures every supported tool it finds on your machine. Then open a new terminal and run `claude`, `codex` or `opencode` as usual. Every request bills to your AICredits wallet in rupees.

Get a key at [aicredits.in/dashboard/keys](https://aicredits.in/dashboard/keys?utm_source=github). Top-ups start at ₹50.

## What it changes

| Tool | File | What is written |
|---|---|---|
| Claude Code | `~/.claude/settings.json` | `ANTHROPIC_BASE_URL`, `ANTHROPIC_AUTH_TOKEN` and the Opus, Sonnet and Haiku model ids. Removes a conflicting `ANTHROPIC_API_KEY`. |
| Codex CLI | `~/.codex/config.toml` | An `aicredits` model provider (Responses API), set as the default unless you say no. |
| Codex CLI | `~/.zshrc`, `~/.bashrc` or fish config | `AICREDITS_API_KEY`, which Codex reads the key from. Asked first. |
| OpenCode | `~/.config/opencode/opencode.json` | An `aicredits` provider with popular models, set as the default unless you say no. |

Every file is backed up next to itself (`*.aicredits-backup-*`) before it changes. Other settings in these files are kept.

## Commands

```bash
npx aicredits init      # set up your tools
npx aicredits doctor    # check what is set up, spot conflicts, show balance
npx aicredits remove    # undo what init changed
```

Options for `init`:

| Option | Meaning |
|---|---|
| `--key sk-...` | Use this key instead of asking (or set `AICREDITS_API_KEY`) |
| `--tools claude,codex,opencode` | Configure only these tools |
| `-y`, `--yes` | Accept every default without asking |
| `--no-default` | Add AICredits without making it the default in Codex and OpenCode |
| `--no-shell` | Do not add `AICREDITS_API_KEY` to your shell profile |

## Editor tools

Cursor, Cline, Continue, Zed and Aider keep keys in their own settings screens, so set them up there. Each has a two-minute guide in the [AICredits docs](https://aicredits.in/docs/community).

## Agent skill

Teach your coding agent how to pick a model, estimate rupee costs, set up AICredits and fix 401, 402 and 429 errors:

```bash
npx skills add AiCredits-in/cli
```

## Budgets

Coding agents send many requests per task. Create a separate key for each tool in the dashboard and give it a rupee budget. When the budget is used up that key stops, and your other keys keep working.

## Privacy

The CLI talks only to `api.aicredits.in`, to check your key and read the model list. It sends no telemetry. Your key is written only to the files listed above.

## License

MIT

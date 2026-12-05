import { createRequire } from 'node:module';

export const VERSION = createRequire(import.meta.url)('../package.json').version;
export const DEFAULT_BASE_URL = 'https://api.aicredits.in';
export const ENV_VAR = 'AICREDITS_API_KEY';
export const KEYS_URL = 'https://aicredits.in/dashboard/keys?utm_source=cli';
export const BILLING_URL = 'https://aicredits.in/dashboard/billing?utm_source=cli';
export const DOCS_URL = 'https://aicredits.in/docs';

export const CLAUDE_MODELS = {
  opus: 'anthropic/claude-opus-5.5',
  sonnet: 'anthropic/claude-sonnet-5.5',
  haiku: 'anthropic/claude-haiku-5.5',
};

export const CODEX_DEFAULT_MODEL = 'openai/gpt-5.3-codex';

export const OPENCODE_MODELS = [
  'anthropic/claude-sonnet-5.5',
  'anthropic/claude-opus-5.5',
  'anthropic/claude-haiku-5.5',
  'openai/gpt-5.3-codex',
  'openai/gpt-6-luna',
  'deepseek/deepseek-v4.1-flash',
  'z-ai/glm-5.2',
  'google/gemini-3.8-flash',
];
export const OPENCODE_DEFAULT_MODEL = 'anthropic/claude-sonnet-5.5';

export const BLOCK_START = '# >>> aicredits >>>';
export const BLOCK_END = '# <<< aicredits <<<';

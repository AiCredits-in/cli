import path from 'node:path';
import fs from 'node:fs';
import { backup, readJson, writeJson } from '../files.js';
import { OPENCODE_DEFAULT_MODEL, OPENCODE_MODELS } from '../constants.js';

const CANDIDATES = ['opencode.json', 'opencode.jsonc', 'config.json'];

function configDir(home) {
  const xdg = process.env.XDG_CONFIG_HOME;
  return path.join(xdg && xdg.startsWith('/') ? xdg : path.join(home, '.config'), 'opencode');
}

export const opencode = {
  id: 'opencode',
  name: 'OpenCode',
  docs: 'https://aicredits.in/docs/community/opencode',

  file(home) {
    const dir = configDir(home);
    const found = CANDIDATES.map((f) => path.join(dir, f)).find((f) => fs.existsSync(f));
    return found ?? path.join(dir, 'opencode.json');
  },

  detect({ home, onPath }) {
    return onPath('opencode') || fs.existsSync(configDir(home));
  },

  configure({ home, baseUrl, key, models, makeDefault = true }) {
    const file = this.file(home);
    if (file.endsWith('.jsonc')) {
      throw new Error(
        `${file} uses JSON with comments, which this tool will not rewrite. Add the provider by hand: ${this.docs}`,
      );
    }
    const config = readJson(file);
    const ids = OPENCODE_MODELS.filter((id) => !models || models.has(id));
    const provider = {
      npm: '@ai-sdk/openai-compatible',
      name: 'AICredits',
      options: { baseURL: `${baseUrl}/v1`, apiKey: key },
      models: Object.fromEntries(ids.map((id) => [id, {}])),
    };
    const next = {
      ...(Object.keys(config).length === 0 ? { $schema: 'https://opencode.ai/config.json' } : {}),
      ...config,
      provider: { ...(config.provider ?? {}), aicredits: provider },
    };
    const def = ids.includes(OPENCODE_DEFAULT_MODEL) ? OPENCODE_DEFAULT_MODEL : ids[0];
    if (makeDefault && def) next.model = `aicredits/${def}`;
    const saved = backup(file);
    writeJson(file, next, { mode: 0o600 });
    return { file, backup: saved, notes: [] };
  },

  status({ home }) {
    const file = this.file(home);
    if (file.endsWith('.jsonc')) return { configured: false };
    const config = readJson(file);
    if (!config.provider?.aicredits) return { configured: false };
    return { configured: true, model: config.model, isDefault: String(config.model ?? '').startsWith('aicredits/') };
  },

  storedKey({ home }) {
    const file = this.file(home);
    if (file.endsWith('.jsonc')) return null;
    return readJson(file).provider?.aicredits?.options?.apiKey || null;
  },

  remove({ home }) {
    const file = this.file(home);
    if (file.endsWith('.jsonc')) return null;
    const config = readJson(file);
    if (!config.provider?.aicredits) return null;
    const { aicredits: _, ...others } = config.provider;
    const next = { ...config, provider: others };
    if (Object.keys(others).length === 0) delete next.provider;
    if (String(next.model ?? '').startsWith('aicredits/')) delete next.model;
    const saved = backup(file);
    writeJson(file, next, { mode: 0o600 });
    return { file, backup: saved };
  },
};

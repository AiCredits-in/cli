import path from 'node:path';
import fs from 'node:fs';
import { backup, readJson, writeJson } from '../files.js';
import { CLAUDE_MODELS } from '../constants.js';

function isOurs(url, baseUrl) {
  if (!url) return false;
  if (url === baseUrl) return true;
  try {
    return /(^|\.)aicredits\.in$/.test(new URL(url).hostname);
  } catch {
    return false;
  }
}

const OWNED = [
  'ANTHROPIC_BASE_URL',
  'ANTHROPIC_AUTH_TOKEN',
  'ANTHROPIC_MODEL',
  'ANTHROPIC_DEFAULT_OPUS_MODEL',
  'ANTHROPIC_DEFAULT_SONNET_MODEL',
  'ANTHROPIC_DEFAULT_HAIKU_MODEL',
];

export const claude = {
  id: 'claude',
  name: 'Claude Code',
  docs: 'https://aicredits.in/docs/guides/claude-code',

  file(home) {
    return path.join(home, '.claude', 'settings.json');
  },

  detect({ home, onPath }) {
    return onPath('claude') || fs.existsSync(path.join(home, '.claude'));
  },

  configure({ home, baseUrl, key, models }) {
    const file = this.file(home);
    const settings = readJson(file);
    const env = { ...(settings.env ?? {}) };
    const notes = [];
    if (env.ANTHROPIC_API_KEY) {
      delete env.ANTHROPIC_API_KEY;
      notes.push('Removed ANTHROPIC_API_KEY from settings.json (it makes Claude Code send each request twice).');
    }
    const pick = (id) => (models && !models.has(id) ? null : id);
    Object.assign(env, {
      ANTHROPIC_BASE_URL: baseUrl,
      ANTHROPIC_AUTH_TOKEN: key,
    });
    const sonnet = pick(CLAUDE_MODELS.sonnet);
    if (sonnet) env.ANTHROPIC_MODEL = sonnet;
    for (const [tier, id] of Object.entries(CLAUDE_MODELS)) {
      if (pick(id)) env[`ANTHROPIC_DEFAULT_${tier.toUpperCase()}_MODEL`] = id;
    }
    const saved = backup(file);
    writeJson(file, { ...settings, env }, { mode: 0o600 });
    return { file, backup: saved, notes };
  },

  status({ home, baseUrl }) {
    const env = readJson(this.file(home)).env ?? {};
    if (!isOurs(env.ANTHROPIC_BASE_URL, baseUrl)) return { configured: false };
    return { configured: true, model: env.ANTHROPIC_MODEL, conflict: Boolean(env.ANTHROPIC_API_KEY) };
  },

  storedKey({ home }) {
    const env = readJson(this.file(home)).env ?? {};
    return isOurs(env.ANTHROPIC_BASE_URL, '') && env.ANTHROPIC_AUTH_TOKEN ? env.ANTHROPIC_AUTH_TOKEN : null;
  },

  remove({ home, baseUrl }) {
    const file = this.file(home);
    const settings = readJson(file);
    if (!isOurs(settings.env?.ANTHROPIC_BASE_URL, baseUrl)) return null;
    const env = { ...settings.env };
    for (const k of OWNED) delete env[k];
    const next = { ...settings, env };
    if (Object.keys(env).length === 0) delete next.env;
    const saved = backup(file);
    writeJson(file, next, { mode: 0o600 });
    return { file, backup: saved };
  },
};

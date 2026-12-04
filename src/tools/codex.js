import path from 'node:path';
import fs from 'node:fs';
import { backup, readText, replaceBlock, writeText } from '../files.js';
import { BLOCK_END, BLOCK_START, CODEX_DEFAULT_MODEL, ENV_VAR } from '../constants.js';

const TAG = '# set by aicredits';
const PREV = '# aicredits previous:';
const TABLE = '[model_providers.aicredits]';

function splitTopLevel(text) {
  const lines = text.split('\n');
  const first = lines.findIndex((l) => /^\s*\[/.test(l));
  const cut = first === -1 ? lines.length : first;
  return { top: lines.slice(0, cut), rest: lines.slice(cut) };
}

function stripUnmarkedTable(lines) {
  const out = [];
  let skipping = false;
  for (const line of lines) {
    if (/^\s*\[/.test(line)) skipping = line.trim() === TABLE;
    if (!skipping) out.push(line);
  }
  return out;
}

function tomlString(s) {
  return JSON.stringify(s);
}

export const codex = {
  id: 'codex',
  name: 'Codex CLI',
  docs: 'https://aicredits.in/docs/guides/codex-cli',
  needsEnvVar: true,

  file(home) {
    return path.join(home, '.codex', 'config.toml');
  },

  detect({ home, onPath }) {
    return onPath('codex') || fs.existsSync(path.join(home, '.codex'));
  },

  configure({ home, baseUrl, models, makeDefault = true }) {
    const file = this.file(home);
    const original = readText(file) ?? '';
    let text = replaceBlock(original, BLOCK_START, BLOCK_END, null);
    let { top, rest } = splitTopLevel(text);
    rest = stripUnmarkedTable(rest);

    const model = models && !models.has(CODEX_DEFAULT_MODEL) ? null : CODEX_DEFAULT_MODEL;
    if (makeDefault) {
      const prev = [];
      top = top.filter((l) => {
        if (l.startsWith(PREV)) {
          prev.push(l);
          return false;
        }
        const m = l.match(/^\s*(model_provider|model)\s*=/);
        if (!m) return true;
        if (!l.includes(TAG)) prev.push(`${PREV} ${l.trim()}`);
        return false;
      });
      const head = [...prev, `model_provider = "aicredits" ${TAG}`];
      if (model) head.push(`model = ${tomlString(model)} ${TAG}`);
      top = [...head, ...top];
    }

    text = [...top, ...rest].join('\n');
    const body = [
      TABLE,
      'name = "AICredits"',
      `base_url = ${tomlString(`${baseUrl}/v1`)}`,
      `env_key = "${ENV_VAR}"`,
      'wire_api = "responses"',
    ].join('\n');
    text = replaceBlock(text, BLOCK_START, BLOCK_END, body);

    const saved = backup(file);
    writeText(file, text);
    return { file, backup: saved, notes: [] };
  },

  status({ home }) {
    const text = readText(this.file(home)) ?? '';
    if (!text.includes(TABLE)) return { configured: false };
    const { top } = splitTopLevel(text);
    const isDefault = top.some((l) => /^\s*model_provider\s*=\s*"aicredits"/.test(l));
    const model = top.map((l) => l.match(/^\s*model\s*=\s*"([^"]+)"/)).find(Boolean)?.[1];
    return { configured: true, isDefault, model };
  },

  remove({ home }) {
    const file = this.file(home);
    const original = readText(file);
    if (!original || !original.includes(TABLE)) return null;
    let text = replaceBlock(original, BLOCK_START, BLOCK_END, null);
    let { top, rest } = splitTopLevel(text);
    rest = stripUnmarkedTable(rest);
    const restored = [];
    top = top.filter((l) => {
      if (l.startsWith(PREV)) {
        restored.push(l.slice(PREV.length).trim());
        return false;
      }
      return !l.includes(TAG);
    });
    text = [...restored, ...top, ...rest].join('\n');
    const saved = backup(file);
    writeText(file, text);
    return { file, backup: saved };
  },
};

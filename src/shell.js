import path from 'node:path';
import fs from 'node:fs';
import { backup, readText, replaceBlock, writeText } from './files.js';
import { BLOCK_END, BLOCK_START, ENV_VAR } from './constants.js';

export function shellProfile(home, shell = process.env.SHELL ?? '') {
  if (process.platform === 'win32') return null;
  const name = path.basename(shell);
  if (name === 'fish') return { file: path.join(home, '.config', 'fish', 'config.fish'), fish: true };
  if (name === 'zsh') return { file: path.join(home, '.zshrc'), fish: false };
  if (name === 'bash') {
    const bashrc = path.join(home, '.bashrc');
    if (process.platform === 'darwin' && !fs.existsSync(bashrc)) {
      return { file: path.join(home, '.bash_profile'), fish: false };
    }
    return { file: bashrc, fish: false };
  }
  return { file: path.join(home, '.profile'), fish: false };
}

function quote(value) {
  return `'${value.replace(/'/g, `'\\''`)}'`;
}

export function writeEnvVar(profile, key) {
  const line = profile.fish ? `set -gx ${ENV_VAR} ${quote(key)}` : `export ${ENV_VAR}=${quote(key)}`;
  const text = replaceBlock(readText(profile.file), BLOCK_START, BLOCK_END, line);
  const saved = backup(profile.file);
  writeText(profile.file, text);
  return { file: profile.file, backup: saved };
}

export function removeEnvVar(profile) {
  const original = readText(profile.file);
  if (!original || !original.includes(BLOCK_START)) return null;
  const saved = backup(profile.file);
  writeText(profile.file, replaceBlock(original, BLOCK_START, BLOCK_END, null));
  return { file: profile.file, backup: saved };
}

export function findAnthropicKeyConflicts(home) {
  const files = ['.zshrc', '.bashrc', '.bash_profile', '.profile', '.zprofile'].map((f) => path.join(home, f));
  const hits = [];
  for (const file of files) {
    const text = readText(file);
    if (!text) continue;
    text.split('\n').forEach((line, i) => {
      if (/^\s*(export\s+)?ANTHROPIC_API_KEY\s*=/.test(line)) hits.push(`${file}:${i + 1}`);
    });
  }
  return hits;
}

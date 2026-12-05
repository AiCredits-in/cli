import fs from 'node:fs';
import path from 'node:path';

export function readText(file) {
  try {
    return fs.readFileSync(file, 'utf8');
  } catch (err) {
    if (err.code === 'ENOENT') return null;
    throw err;
  }
}

export function readJson(file) {
  const text = readText(file);
  if (text === null || text.trim() === '') return {};
  try {
    return JSON.parse(text);
  } catch {
    throw new Error(`${file} is not valid JSON, so it was left untouched. Fix or move it, then run again.`);
  }
}

export function backup(file) {
  if (!fs.existsSync(file)) return null;
  const stamp = new Date().toISOString().replace(/[:.]/g, '-');
  const dest = `${file}.aicredits-backup-${stamp}`;
  fs.copyFileSync(file, dest);
  fs.chmodSync(dest, 0o600);
  return dest;
}

export function writeText(file, text, { mode } = {}) {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  const tmp = `${file}.aicredits-tmp`;
  fs.writeFileSync(tmp, text, mode ? { mode } : undefined);
  fs.renameSync(tmp, file);
  if (mode) fs.chmodSync(file, mode);
}

export function writeJson(file, data, opts) {
  writeText(file, `${JSON.stringify(data, null, 2)}\n`, opts);
}

export function replaceBlock(text, start, end, body) {
  const source = text ?? '';
  const block = body === null ? '' : `${start}\n${body}\n${end}\n`;
  const i = source.indexOf(start);
  const j = source.indexOf(end);
  if (i !== -1 && j > i) {
    let after = source.slice(j + end.length);
    if (after.startsWith('\n')) after = after.slice(1);
    let before = source.slice(0, i);
    if (body === null && after === '' && before.endsWith('\n\n')) before = before.slice(0, -1);
    return before + block + after;
  }
  if (body === null) return source;
  const sep = source === '' || source.endsWith('\n\n') ? '' : source.endsWith('\n') ? '\n' : '\n\n';
  return source + sep + block;
}

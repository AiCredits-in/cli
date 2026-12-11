import { test, beforeEach, afterEach } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import http from 'node:http';
import { main, parseArgs } from '../src/cli.js';
import { checkKey } from '../src/api.js';
import { claude } from '../src/tools/claude.js';
import { codex } from '../src/tools/codex.js';
import { opencode } from '../src/tools/opencode.js';
import { shellProfile, writeEnvVar, removeEnvVar } from '../src/shell.js';
import { backup } from '../src/files.js';
import { VERSION } from '../src/constants.js';

const BASE = 'https://api.aicredits.in';
const KEY = 'sk-test-123';
let home;
const saved = {};

beforeEach(() => {
  home = fs.mkdtempSync(path.join(os.tmpdir(), 'aicredits-cli-'));
  for (const k of ['HOME', 'SHELL', 'XDG_CONFIG_HOME', 'AICREDITS_API_KEY', 'ANTHROPIC_API_KEY']) saved[k] = process.env[k];
  process.env.HOME = home;
  process.env.SHELL = '/bin/zsh';
  delete process.env.XDG_CONFIG_HOME;
  delete process.env.AICREDITS_API_KEY;
  delete process.env.ANTHROPIC_API_KEY;
});

afterEach(() => {
  for (const [k, v] of Object.entries(saved)) {
    if (v === undefined) delete process.env[k];
    else process.env[k] = v;
  }
  fs.rmSync(home, { recursive: true, force: true });
});

const write = (rel, text) => {
  const f = path.join(home, rel);
  fs.mkdirSync(path.dirname(f), { recursive: true });
  fs.writeFileSync(f, text);
  return f;
};
const read = (rel) => fs.readFileSync(path.join(home, rel), 'utf8');
const backups = (rel) =>
  fs.readdirSync(path.dirname(path.join(home, rel))).filter((f) => f.includes('.aicredits-backup-'));

function deps(overrides = {}) {
  const lines = [];
  return {
    lines,
    log: (m) => lines.push(m),
    checkKey: async () => ({ ok: true, balance: 250 }),
    listModels: async () => null,
    onPath: () => false,
    prompt: { interactive: false, confirm: async (_q, d) => d, secret: async () => '', close() {} },
    ...overrides,
  };
}

test('claude: keeps other settings, drops ANTHROPIC_API_KEY, sets gateway env', () => {
  write('.claude/settings.json', JSON.stringify({ theme: 'dark', env: { FOO: '1', ANTHROPIC_API_KEY: 'x' } }));
  const res = claude.configure({ home, baseUrl: BASE, key: KEY, models: null });
  const s = JSON.parse(read('.claude/settings.json'));
  assert.equal(s.theme, 'dark');
  assert.equal(s.env.FOO, '1');
  assert.equal(s.env.ANTHROPIC_API_KEY, undefined);
  assert.equal(s.env.ANTHROPIC_BASE_URL, BASE);
  assert.equal(s.env.ANTHROPIC_AUTH_TOKEN, KEY);
  assert.equal(s.env.ANTHROPIC_MODEL, 'anthropic/claude-sonnet-5.5');
  assert.equal(s.env.ANTHROPIC_DEFAULT_HAIKU_MODEL, 'anthropic/claude-haiku-5.5');
  assert.ok(res.backup && fs.existsSync(res.backup));
  assert.equal(res.notes.length, 1);
  assert.equal(fs.statSync(path.join(home, '.claude/settings.json')).mode & 0o777, 0o600);
});

test('claude: remove only touches our keys', () => {
  write('.claude/settings.json', JSON.stringify({ env: { FOO: '1' } }));
  claude.configure({ home, baseUrl: BASE, key: KEY, models: null });
  claude.remove({ home, baseUrl: BASE });
  assert.deepEqual(JSON.parse(read('.claude/settings.json')), { env: { FOO: '1' } });
});

test('claude: remove leaves a different gateway alone', () => {
  write('.claude/settings.json', JSON.stringify({ env: { ANTHROPIC_BASE_URL: 'https://other.example' } }));
  assert.equal(claude.remove({ home, baseUrl: BASE }), null);
});

test('claude: models missing from the catalogue are not written', () => {
  claude.configure({ home, baseUrl: BASE, key: KEY, models: new Set(['anthropic/claude-sonnet-5.5']) });
  const env = JSON.parse(read('.claude/settings.json')).env;
  assert.equal(env.ANTHROPIC_DEFAULT_SONNET_MODEL, 'anthropic/claude-sonnet-5.5');
  assert.equal(env.ANTHROPIC_DEFAULT_OPUS_MODEL, undefined);
});

const CODEX_BEFORE = `model = "gpt-5.5"
approval_policy = "on-request"

[tui]
theme = "dark"

[mcp_servers.t3]
command = "t3"
`;

test('codex: sets default at top level, keeps tables, appends provider block', () => {
  write('.codex/config.toml', CODEX_BEFORE);
  codex.configure({ home, baseUrl: BASE, models: null, makeDefault: true });
  const t = read('.codex/config.toml');
  const lines = t.split('\n');
  assert.match(lines[0], /^# aicredits previous: model = "gpt-5.5"/);
  assert.match(lines[1], /^model_provider = "aicredits"/);
  assert.match(lines[2], /^model = "openai\/gpt-6-luna"/);
  assert.ok(t.includes('approval_policy = "on-request"'));
  assert.ok(t.includes('[mcp_servers.t3]\ncommand = "t3"'));
  assert.ok(t.includes('[model_providers.aicredits]'));
  assert.ok(t.includes('base_url = "https://api.aicredits.in/v1"'));
  assert.ok(t.includes('env_key = "AICREDITS_API_KEY"'));
  assert.ok(t.includes('wire_api = "responses"'));
  const firstTable = lines.findIndex((l) => l.startsWith('['));
  assert.ok(lines.slice(0, firstTable).every((l) => !l.startsWith('[')));
  assert.deepEqual(codex.status({ home }), { configured: true, isDefault: true, model: 'openai/gpt-6-luna' });
});

test('codex: running twice is idempotent and remove restores the old model', () => {
  write('.codex/config.toml', CODEX_BEFORE);
  codex.configure({ home, baseUrl: BASE, models: null, makeDefault: true });
  const once = read('.codex/config.toml');
  codex.configure({ home, baseUrl: BASE, models: null, makeDefault: true });
  assert.equal(read('.codex/config.toml'), once);
  codex.remove({ home });
  const after = read('.codex/config.toml');
  assert.ok(after.startsWith('model = "gpt-5.5"\napproval_policy'));
  assert.ok(!after.includes('aicredits'));
  assert.ok(after.includes('[mcp_servers.t3]'));
});

test('codex: replaces an unmarked hand-written aicredits table', () => {
  write('.codex/config.toml', '[model_providers.aicredits]\nbase_url = "old"\n\n[tui]\nx = 1\n');
  codex.configure({ home, baseUrl: BASE, models: null, makeDefault: false });
  const t = read('.codex/config.toml');
  assert.equal(t.match(/\[model_providers\.aicredits\]/g).length, 1);
  assert.ok(!t.includes('"old"'));
  assert.ok(!t.includes('model_provider ='));
  assert.ok(t.includes('[tui]\nx = 1'));
});

test('codex: omits model line when the catalogue lacks the default model', () => {
  codex.configure({ home, baseUrl: BASE, models: new Set(['x/y']), makeDefault: true });
  const t = read('.codex/config.toml');
  assert.ok(t.includes('model_provider = "aicredits"'));
  assert.ok(!/^model = /m.test(t));
});

test('opencode: creates opencode.json with schema and default model', () => {
  opencode.configure({ home, baseUrl: BASE, key: KEY, models: null, makeDefault: true });
  const c = JSON.parse(read('.config/opencode/opencode.json'));
  assert.equal(c.$schema, 'https://opencode.ai/config.json');
  assert.equal(c.provider.aicredits.options.baseURL, 'https://api.aicredits.in/v1');
  assert.equal(c.provider.aicredits.options.apiKey, KEY);
  assert.equal(c.model, 'aicredits/anthropic/claude-sonnet-5.5');
  assert.ok(c.provider.aicredits.models['z-ai/glm-5.2']);
});

test('opencode: keeps other providers and an existing config.json; remove cleans up', () => {
  write('.config/opencode/config.json', JSON.stringify({ provider: { other: { name: 'X' } }, model: 'other/a' }));
  opencode.configure({ home, baseUrl: BASE, key: KEY, models: null, makeDefault: false });
  let c = JSON.parse(read('.config/opencode/config.json'));
  assert.equal(c.model, 'other/a');
  assert.ok(c.provider.other && c.provider.aicredits);
  assert.equal(c.$schema, undefined);
  opencode.remove({ home });
  c = JSON.parse(read('.config/opencode/config.json'));
  assert.deepEqual(c, { provider: { other: { name: 'X' } }, model: 'other/a' });
});

test('opencode: refuses to rewrite jsonc', () => {
  write('.config/opencode/opencode.jsonc', '// comment\n{}');
  assert.throws(() => opencode.configure({ home, baseUrl: BASE, key: KEY, models: null }), /comments/);
});

test('shell: env block is replaced, quoted, and removable', () => {
  write('.zshrc', 'alias ll="ls -l"\n');
  const p = shellProfile(home, '/bin/zsh');
  writeEnvVar(p, "sk-a'b");
  writeEnvVar(p, 'sk-new');
  const t = read('.zshrc');
  assert.equal(t.match(/AICREDITS_API_KEY/g).length, 1);
  assert.ok(t.includes("export AICREDITS_API_KEY='sk-new'"));
  removeEnvVar(p);
  assert.equal(read('.zshrc'), 'alias ll="ls -l"\n');
  assert.equal(shellProfile(home, '/usr/bin/fish').fish, true);
});

test('init --yes configures detected tools, writes shell var, warns about ANTHROPIC_API_KEY', async () => {
  write('.zshrc', 'export ANTHROPIC_API_KEY=abc\n');
  fs.mkdirSync(path.join(home, '.claude'));
  fs.mkdirSync(path.join(home, '.codex'));
  const d = deps();
  const code = await main(['init', '--key', KEY, '--yes'], d);
  assert.equal(code, 0);
  assert.ok(JSON.parse(read('.claude/settings.json')).env.ANTHROPIC_AUTH_TOKEN === KEY);
  assert.ok(read('.codex/config.toml').includes('[model_providers.aicredits]'));
  assert.ok(read('.zshrc').includes("export AICREDITS_API_KEY='sk-test-123'"));
  const out = d.lines.join('\n');
  assert.match(out, /Wallet balance: ₹250\.00/);
  assert.match(out, /ANTHROPIC_API_KEY is set/);
  assert.ok(!fs.existsSync(path.join(home, '.config/opencode')));
});

test('init rejects an invalid key before touching files', async () => {
  fs.mkdirSync(path.join(home, '.claude'));
  const d = deps({ checkKey: async () => ({ ok: false, reason: 'invalid' }) });
  await assert.rejects(main(['init', '--key', KEY, '--yes'], d), /rejected/);
  assert.ok(!fs.existsSync(path.join(home, '.claude/settings.json')));
});

test('init without a key in a non-interactive shell fails clearly', async () => {
  await assert.rejects(main(['init'], deps()), /No key given/);
});

test('init with nothing installed explains what to install', async () => {
  const d = deps();
  assert.equal(await main(['init', '--key', KEY], d), 0);
  assert.match(d.lines.join('\n'), /No supported terminal tool/);
});

test('--tools forces a tool even when not detected; remove undoes it', async () => {
  const d = deps();
  await main(['init', '--key', KEY, '--tools', 'opencode', '--yes'], d);
  assert.ok(fs.existsSync(path.join(home, '.config/opencode/opencode.json')));
  await main(['remove', '--yes'], d);
  assert.equal(JSON.parse(read('.config/opencode/opencode.json')).provider, undefined);
  assert.ok(backups('.config/opencode/opencode.json').length >= 1);
});

test('parseArgs validates tools and normalises base url', () => {
  assert.throws(() => parseArgs(['init', '--tools', 'vim']), /Unknown tool vim/);
  assert.equal(parseArgs(['--base-url', 'http://localhost:8080/v1/']).baseUrl, 'http://localhost:8080');
  assert.throws(() => parseArgs(['--bogus']), /Unknown option/);
});

test('checkKey talks to /v1/credits with a bearer token', async () => {
  const server = http.createServer((req, res) => {
    if (req.url !== '/v1/credits') return res.writeHead(404).end();
    if (req.headers.authorization !== `Bearer ${KEY}`) return res.writeHead(401).end();
    assert.match(req.headers['user-agent'], /^aicredits-cli\//);
    res.writeHead(200, { 'content-type': 'application/json' }).end(JSON.stringify({ data: { credits_inr: 842.5 } }));
  });
  await new Promise((r) => server.listen(0, '127.0.0.1', r));
  const base = `http://127.0.0.1:${server.address().port}`;
  try {
    assert.deepEqual(await checkKey(base, KEY), { ok: true, balance: 842.5 });
    assert.equal((await checkKey(base, 'sk-wrong')).reason, 'invalid');
  } finally {
    server.close();
  }
});

test('claude: remove recognises any aicredits.in base url', () => {
  write('.claude/settings.json', JSON.stringify({ env: { ANTHROPIC_BASE_URL: 'https://api1.aicredits.in', FOO: '1' } }));
  assert.ok(claude.remove({ home, baseUrl: BASE }));
  assert.deepEqual(JSON.parse(read('.claude/settings.json')), { env: { FOO: '1' } });
});

test('backups are readable only by the owner, even when the original is not', () => {
  const file = path.join(home, '.zshrc');
  fs.writeFileSync(file, "export AICREDITS_API_KEY='sk-secret'\n", { mode: 0o644 });
  fs.chmodSync(file, 0o644);
  const saved = backup(file);
  assert.ok(saved);
  assert.equal(fs.statSync(saved).mode & 0o777, process.platform === 'win32' ? fs.statSync(saved).mode & 0o777 : 0o600);
});

test('VERSION comes from package.json', () => {
  const pkg = JSON.parse(fs.readFileSync(new URL('../package.json', import.meta.url), 'utf8'));
  assert.equal(VERSION, pkg.version);
});

test('claude: status tolerates a trailing slash on the base url', () => {
  write('.claude/settings.json', JSON.stringify({ env: { ANTHROPIC_BASE_URL: 'https://api.aicredits.in/', ANTHROPIC_MODEL: 'm' } }));
  assert.deepEqual(claude.status({ home, baseUrl: BASE }), { configured: true, model: 'm', conflict: false });
});

test('doctor falls back to the key stored in Claude settings', async () => {
  write('.claude/settings.json', JSON.stringify({ env: { ANTHROPIC_BASE_URL: BASE, ANTHROPIC_AUTH_TOKEN: 'sk-stored-claude' } }));
  let seen;
  const d = deps({ checkKey: async (_b, k) => ((seen = k), { ok: true, balance: 42 }) });
  assert.equal(await main(['doctor'], d), 0);
  assert.equal(seen, 'sk-stored-claude');
  assert.match(d.lines.join('\n'), /Wallet balance: ₹42\.00/);
});

test('doctor falls back to the key stored in OpenCode config', async () => {
  fs.mkdirSync(path.join(home, '.config/opencode'), { recursive: true });
  opencode.configure({ home, baseUrl: BASE, key: 'sk-stored-oc', models: null, makeDefault: true });
  let seen;
  const d = deps({ checkKey: async (_b, k) => ((seen = k), { ok: true, balance: 7 }) });
  assert.equal(await main(['doctor'], d), 0);
  assert.equal(seen, 'sk-stored-oc');
});

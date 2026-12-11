import os from 'node:os';
import fs from 'node:fs';
import path from 'node:path';
import readline from 'node:readline';
import { Writable } from 'node:stream';
import { checkKey, listModels } from './api.js';
import { BILLING_URL, DEFAULT_BASE_URL, DOCS_URL, ENV_VAR, KEYS_URL, VERSION } from './constants.js';
import { findAnthropicKeyConflicts, removeEnvVar, shellProfile, writeEnvVar } from './shell.js';
import { claude } from './tools/claude.js';
import { codex } from './tools/codex.js';
import { opencode } from './tools/opencode.js';
import { MANUAL_TOOLS } from './tools/manual.js';

export const TOOLS = [claude, codex, opencode];

const HELP = `aicredits ${VERSION}: use Claude Code, Codex CLI and OpenCode with AICredits (pay in INR)

Usage:
  npx aicredits init      Set up your coding tools with your AICredits key
  npx aicredits doctor    Check what is set up and your wallet balance
  npx aicredits remove    Undo what init changed

Options for init:
  --key <sk-...>          API key (otherwise read from ${ENV_VAR} or asked)
  --tools <list>          Comma list: ${TOOLS.map((t) => t.id).join(',')} (default: the ones installed)
  -y, --yes               Accept every default without asking
  --no-default            Add AICredits without making it the default in Codex and OpenCode
  --no-shell              Do not add ${ENV_VAR} to your shell profile (Codex needs it)
  --base-url <url>        API base URL (default ${DEFAULT_BASE_URL})

Every file is backed up next to itself before it is changed.
Get a key: ${KEYS_URL}
`;

export function parseArgs(argv) {
  const opts = { command: null, yes: false, makeDefault: true, shell: true, baseUrl: DEFAULT_BASE_URL };
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    const value = () => {
      const v = argv[++i];
      if (v === undefined) throw new Error(`${a} needs a value`);
      return v;
    };
    if (a === '--key') opts.key = value();
    else if (a === '--tools') opts.tools = value().split(',').map((s) => s.trim()).filter(Boolean);
    else if (a === '--base-url') opts.baseUrl = value().replace(/\/+$/, '').replace(/\/v1$/, '');
    else if (a === '-y' || a === '--yes') opts.yes = true;
    else if (a === '--no-default') opts.makeDefault = false;
    else if (a === '--no-shell') opts.shell = false;
    else if (a === '-h' || a === '--help') opts.command = 'help';
    else if (a === '-v' || a === '--version') opts.command = 'version';
    else if (a.startsWith('-')) throw new Error(`Unknown option ${a}. Run "npx aicredits --help".`);
    else if (!opts.command) opts.command = a;
    else throw new Error(`Unexpected argument ${a}`);
  }
  if (opts.tools) {
    const known = new Set(TOOLS.map((t) => t.id));
    const bad = opts.tools.filter((t) => !known.has(t));
    if (bad.length) throw new Error(`Unknown tool ${bad.join(', ')}. Choose from ${[...known].join(', ')}.`);
  }
  return opts;
}

function onPath(cmd) {
  const exts = process.platform === 'win32' ? ['.exe', '.cmd', '.bat', ''] : [''];
  return (process.env.PATH ?? '').split(path.delimiter).some((dir) =>
    exts.some((ext) => {
      try {
        fs.accessSync(path.join(dir, cmd + ext), fs.constants.X_OK);
        return true;
      } catch {
        return false;
      }
    }),
  );
}

function createPrompter() {
  const interactive = Boolean(process.stdin.isTTY);
  let muted = false;
  const rl = interactive
    ? readline.createInterface({
        input: process.stdin,
        output: new Writable({
          write(chunk, enc, cb) {
            if (!muted) process.stdout.write(chunk, enc);
            cb();
          },
        }),
        terminal: true,
      })
    : null;
  const ask = (q) =>
    new Promise((resolve) => {
      rl.question(q, (a) => resolve(a.trim()));
    });
  return {
    interactive,
    async confirm(question, def = true) {
      if (!interactive) return def;
      const a = (await ask(`${question} ${def ? '(Y/n)' : '(y/N)'} `)).toLowerCase();
      return a === '' ? def : a.startsWith('y');
    },
    async secret(question) {
      if (!interactive) return '';
      process.stdout.write(question);
      muted = true;
      const a = await ask('');
      muted = false;
      process.stdout.write('\n');
      return a;
    },
    close() {
      rl?.close();
    },
  };
}

function rel(file, home) {
  return file.startsWith(home) ? `~${file.slice(home.length)}` : file;
}

function formatINR(n) {
  return `₹${n.toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
}

async function runInit(opts, io) {
  const home = os.homedir();
  const log = io.log;
  log(`\nAICredits setup ${VERSION}\n`);

  let key = opts.key ?? process.env[ENV_VAR] ?? '';
  if (!key) {
    if (!io.prompt.interactive) throw new Error(`No key given. Pass --key sk-... or set ${ENV_VAR}.`);
    log(`Create a key at ${KEYS_URL}`);
    key = await io.prompt.secret('Paste your AICredits API key (hidden): ');
  }
  key = key.trim();
  if (!key.startsWith('sk-')) throw new Error('That does not look like an AICredits key (they start with "sk-").');

  const check = await io.checkKey(opts.baseUrl, key);
  if (!check.ok && check.reason === 'invalid') {
    throw new Error(`The key was rejected. Check it at ${KEYS_URL}`);
  }
  if (!check.ok) {
    log(`! Could not reach ${opts.baseUrl} to check the key (${check.message}). Continuing anyway.`);
  } else if (check.balance !== null) {
    log(`✓ Key works. Wallet balance: ${formatINR(check.balance)}`);
    if (check.balance <= 0) log(`  Your wallet is empty. Top up with UPI: ${BILLING_URL}`);
  } else {
    log('✓ Key works.');
  }
  const models = check.ok ? await io.listModels(opts.baseUrl, key) : null;

  const detected = TOOLS.filter((t) => t.detect({ home, onPath: io.onPath }));
  let chosen;
  if (opts.tools) chosen = TOOLS.filter((t) => opts.tools.includes(t.id));
  else if (detected.length === 0) chosen = [];
  else if (opts.yes) chosen = detected;
  else {
    chosen = [];
    for (const t of detected) if (await io.prompt.confirm(`Set up ${t.name}?`)) chosen.push(t);
  }

  if (chosen.length === 0) {
    log('\nNo supported terminal tool found (Claude Code, Codex CLI or OpenCode).');
    log('Install one, then run "npx aicredits init" again:');
    log('  npm install -g @anthropic-ai/claude-code');
    log('  npm install -g @openai/codex');
    printManual(log);
    return 0;
  }

  let makeDefault = opts.makeDefault;
  if (makeDefault && !opts.yes && chosen.some((t) => t !== claude)) {
    makeDefault = await io.prompt.confirm('Make AICredits the default provider in Codex and OpenCode?');
  }

  const changed = [];
  let failed = 0;
  for (const t of chosen) {
    try {
      const res = t.configure({ home, baseUrl: opts.baseUrl, key, models, makeDefault });
      changed.push({ tool: t, ...res });
      log(`✓ ${t.name}: updated ${rel(res.file, home)}`);
      for (const n of res.notes) log(`  ${n}`);
    } catch (err) {
      failed++;
      log(`✗ ${t.name}: ${err.message}`);
    }
  }

  const codexDone = changed.some((c) => c.tool === codex);
  let shellFile = null;
  if (codexDone) {
    const profile = shellProfile(home);
    if (!profile) {
      log(`\n  Codex reads the key from ${ENV_VAR}. On Windows run once, then open a new terminal:`);
      log(`    setx ${ENV_VAR} "${key.slice(0, 6)}..."   (use your full key)`);
    } else if (process.env[ENV_VAR] === key) {
      log(`  ${ENV_VAR} is already set in this shell.`);
    } else if (
      opts.shell &&
      (opts.yes || (await io.prompt.confirm(`Codex needs ${ENV_VAR}. Add it to ${rel(profile.file, home)}?`)))
    ) {
      const res = writeEnvVar(profile, key);
      shellFile = res.file;
      log(`✓ Shell: added ${ENV_VAR} to ${rel(res.file, home)}`);
    } else {
      log(`  Codex needs this in your shell profile: export ${ENV_VAR}=<your key>`);
    }
  }

  if (changed.some((c) => c.tool === claude)) {
    const hits = findAnthropicKeyConflicts(home);
    if (process.env.ANTHROPIC_API_KEY || hits.length) {
      log('\n! ANTHROPIC_API_KEY is set. Remove it, or Claude Code will send each request twice:');
      for (const h of hits) log(`    ${rel(h, home)}`);
      if (process.env.ANTHROPIC_API_KEY && !hits.length) log('    (set in this shell; unset ANTHROPIC_API_KEY)');
    }
  }

  const backups = changed.map((c) => c.backup).filter(Boolean);
  if (backups.length) log(`\nBackups saved next to each file (*.aicredits-backup-*). Undo with "npx aicredits remove".`);

  log('\nNext:');
  if (codexDone || shellFile) log('  Open a new terminal so the settings load.');
  if (changed.some((c) => c.tool === claude)) log('  claude      (Claude Code now bills to your AICredits wallet)');
  if (codexDone) log('  codex');
  if (changed.some((c) => c.tool === opencode)) log('  opencode');
  log(`  Usage in rupees: https://aicredits.in/dashboard/usage`);
  printManual(log);
  return failed ? 1 : 0;
}

function printManual(log) {
  log(`\nEditor tools are set up from their settings screen: ${MANUAL_TOOLS.map((t) => t.name).join(', ')}.`);
  log(`Guides: ${DOCS_URL}/community`);
}

async function runDoctor(opts, io) {
  const home = os.homedir();
  const log = io.log;
  log(`\nAICredits doctor ${VERSION}\n`);
  for (const t of TOOLS) {
    let s;
    try {
      s = t.status({ home, baseUrl: opts.baseUrl });
    } catch (err) {
      log(`✗ ${t.name}: ${err.message}`);
      continue;
    }
    if (!s.configured) {
      const installed = t.detect({ home, onPath: io.onPath });
      log(`- ${t.name}: ${installed ? 'installed, not using AICredits' : 'not installed'}`);
      continue;
    }
    const extra = [s.model && `model ${s.model}`, s.isDefault === false && 'not the default provider']
      .filter(Boolean)
      .join(', ');
    log(`✓ ${t.name}: using AICredits${extra ? ` (${extra})` : ''}`);
    if (s.conflict) log('  ! ANTHROPIC_API_KEY is also set in settings.json; remove it.');
  }
  if (codex.status({ home }).configured && !process.env[ENV_VAR]) {
    log(`! ${ENV_VAR} is not set in this shell, so Codex cannot authenticate. Open a new terminal or run init again.`);
  }
  const hits = findAnthropicKeyConflicts(home);
  if (process.env.ANTHROPIC_API_KEY || hits.length) {
    log('! ANTHROPIC_API_KEY is set; Claude Code may send each request twice.');
    for (const h of hits) log(`    ${rel(h, home)}`);
  }
  const key = opts.key ?? process.env[ENV_VAR] ?? claude.storedKey({ home }) ?? opencode.storedKey({ home });
  if (key) {
    const check = await io.checkKey(opts.baseUrl, key);
    if (check.ok && check.balance !== null) log(`\nWallet balance: ${formatINR(check.balance)}`);
    else if (!check.ok && check.reason === 'invalid') log(`\n✗ The AICredits key was rejected.`);
    else if (!check.ok) log(`\n! Could not reach the API: ${check.message}`);
  }
  return 0;
}

async function runRemove(opts, io) {
  const home = os.homedir();
  const log = io.log;
  if (!opts.yes && !(await io.prompt.confirm('Remove AICredits from Claude Code, Codex, OpenCode and your shell profile?'))) {
    return 0;
  }
  let any = false;
  for (const t of TOOLS) {
    try {
      const res = t.remove({ home, baseUrl: opts.baseUrl });
      if (res) {
        any = true;
        log(`✓ ${t.name}: removed from ${rel(res.file, home)}`);
      }
    } catch (err) {
      log(`✗ ${t.name}: ${err.message}`);
    }
  }
  const profile = shellProfile(home);
  const res = profile && removeEnvVar(profile);
  if (res) {
    any = true;
    log(`✓ Shell: removed ${ENV_VAR} from ${rel(res.file, home)}`);
  }
  log(any ? '\nDone. Open a new terminal. Backups of each file were kept.' : 'Nothing to remove.');
  return 0;
}

export async function main(argv, deps = {}) {
  const opts = parseArgs(argv);
  const io = {
    log: deps.log ?? ((m) => console.log(m)),
    checkKey: deps.checkKey ?? checkKey,
    listModels: deps.listModels ?? listModels,
    onPath: deps.onPath ?? onPath,
    prompt: deps.prompt ?? createPrompter(),
  };
  try {
    switch (opts.command ?? 'init') {
      case 'init':
        return await runInit(opts, io);
      case 'doctor':
        return await runDoctor(opts, io);
      case 'remove':
      case 'uninstall':
        return await runRemove(opts, io);
      case 'help':
        io.log(HELP);
        return 0;
      case 'version':
        io.log(VERSION);
        return 0;
      default:
        io.log(HELP);
        return 1;
    }
  } finally {
    io.prompt.close?.();
  }
}

import { VERSION } from './constants.js';

function headers(key) {
  return {
    Authorization: `Bearer ${key}`,
    'User-Agent': `aicredits-cli/${VERSION}`,
  };
}

export async function checkKey(baseUrl, key) {
  let res;
  try {
    res = await fetch(`${baseUrl}/v1/credits`, { headers: headers(key), signal: AbortSignal.timeout(15000) });
  } catch (err) {
    return { ok: false, reason: 'network', message: err.message };
  }
  if (res.status === 401 || res.status === 403) return { ok: false, reason: 'invalid' };
  if (!res.ok) return { ok: false, reason: 'http', message: `HTTP ${res.status}` };
  const body = await res.json().catch(() => ({}));
  const balance = body?.data?.credits_inr;
  return { ok: true, balance: typeof balance === 'number' ? balance : null };
}

export async function listModels(baseUrl, key) {
  try {
    const res = await fetch(`${baseUrl}/v1/models`, { headers: headers(key), signal: AbortSignal.timeout(15000) });
    if (!res.ok) return null;
    const body = await res.json();
    return new Set((body?.data ?? []).map((m) => m.id));
  } catch {
    return null;
  }
}

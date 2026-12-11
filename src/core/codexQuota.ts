import { spawn } from 'child_process';
import type { Quota } from '../types';
import { createInterface } from 'readline';

export const codexAccountEnv = (home: string) => ({
  CODEX_HOME: home, OPENAI_API_KEY: null, CODEX_API_KEY: null, CODEX_ACCESS_TOKEN: null,
});

function quotaBucket(value: unknown) {
  if (!value || typeof value !== 'object') return;
  const result = value as {
    rateLimits?: unknown;
    rateLimitsByLimitId?: { codex?: unknown };
  };
  const bucket = result.rateLimitsByLimitId?.codex ?? result.rateLimits;
  if (!bucket || typeof bucket !== 'object') return;
  return bucket as {
    primary?: RateWindow;
    secondary?: RateWindow;
    rateLimitReachedType?: string;
    planType?: string;
  };
}

interface RateWindow { usedPercent?: number; windowDurationMins?: number; resetsAt?: number }

export function quotaState(value: unknown): 'available' | 'exhausted' | undefined {
  const bucket = quotaBucket(value);
  if (!bucket) return;
  const { primary, secondary, rateLimitReachedType } = bucket;
  if (rateLimitReachedType) return 'exhausted';
  const windows = [primary, secondary].filter(window => window != null);
  if (windows.some(window => typeof window!.usedPercent === 'number' && window!.usedPercent >= 100)) return 'exhausted';
  if (windows.length && windows.every(window => Number.isFinite(window!.usedPercent) && window!.usedPercent! >= 0)) return 'available';
}

export function parseCodexQuota(value: unknown, updatedAt = Date.now()): Quota | undefined {
  const bucket = quotaBucket(value);
  if (!bucket) return;
  const windows = [bucket.primary, bucket.secondary].flatMap((window, index) => {
    if (!window || typeof window.usedPercent !== 'number' || !Number.isFinite(window.usedPercent) || window.usedPercent < 0) return [];
    const windowMinutes = window.windowDurationMins;
    const label = windowMinutes === 300 ? '5h' : windowMinutes === 10_080 ? '7d' : index ? 'Secondary' : 'Primary';
    const resetsAt = typeof window.resetsAt === 'number' && Number.isFinite(window.resetsAt) ? window.resetsAt * 1000 : undefined;
    return [{ label, usedPercent: window.usedPercent, windowMinutes, resetsAt }];
  });
  if (windows.length) return { agent: 'codex', source: 'official', windows, updatedAt, plan: bucket.planType ?? undefined };
}

export function quotaRotationState(
  result: { state?: ReturnType<typeof quotaState>; quota?: Quota },
  fiveHour: number, weekly: number,
): 'blocked' | 'available' | 'unknown' {
  if (result.state === 'exhausted') return 'blocked';
  const reached = result.quota?.windows.some(window => {
    const limit = window.windowMinutes === 300 ? fiveHour
      : window.windowMinutes === 10_080 ? weekly : 100;
    return window.usedPercent != null && window.usedPercent >= limit;
  });
  if (reached) return 'blocked';
  return result.state === 'available' && result.quota?.windows.length ? 'available' : 'unknown';
}

interface AccountResult {
  account?: { type: string; email?: string; planType?: string } | null;
  quota?: Quota;
  state?: ReturnType<typeof quotaState>;
}

export function queryCodexAccount(home: string, version: string, includeIdentity = false): Promise<AccountResult> {
  const env = { ...process.env };
  const overrides = codexAccountEnv(home);
  for (const key of Object.keys(env)) {
    if (Object.hasOwn(overrides, key.toUpperCase())) delete env[key];
  }
  env.CODEX_HOME = home;
  return new Promise(resolve => {
    // On Windows npm installs a .cmd shim. The shell receives only this fixed command.
    const child = spawn('codex', ['app-server'], {
      cwd: home, env, shell: process.platform === 'win32', windowsHide: true,
      stdio: ['pipe', 'pipe', 'ignore'],
    });
    const lines = createInterface({ input: child.stdout });
    const timer = setTimeout(() => finish(), 15_000);
    let finished = false;
    const result: AccountResult = {};
    function finish() {
      if (finished) return;
      finished = true;
      clearTimeout(timer);
      lines.close();
      child.stdin.end();
      child.kill();
      resolve(result);
    }
    const send = (message: object) => child.stdin.write(JSON.stringify(message) + '\n');
    child.once('error', () => finish());
    child.once('close', () => finish());
    child.stdin.on('error', () => finish());
    lines.on('line', line => {
      let message;
      try { message = JSON.parse(line); } catch { return; }
      if (message?.id === 1) {
        if (message.error) { finish(); return; }
        send({ method: 'initialized' });
        if (includeIdentity) send({ id: 3, method: 'account/read', params: { refreshToken: false } });
        else send({ id: 2, method: 'account/rateLimits/read' });
      } else if (message?.id === 2) {
        result.state = quotaState(message.result);
        result.quota = parseCodexQuota(message.result);
        finish();
      } else if (message?.id === 3 && includeIdentity) {
        result.account = message.result?.account;
        if (result.account?.type === 'chatgpt') send({ id: 2, method: 'account/rateLimits/read' });
        else finish();
      }
    });
    send({ id: 1, method: 'initialize', params: { clientInfo: { name: 'vigil-agent-hub', version } } });
  });
}

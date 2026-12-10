import { getLocale, t } from './i18n';
import type { AgentKind, SessionStatus, Tokens } from './types';

export const AGENTS: AgentKind[] = ['claude', 'codex', 'gemini', 'chatgpt'];
export const AGENT_LABEL: Record<AgentKind, string> = { claude: 'Claude', codex: 'Codex', gemini: 'Gemini', chatgpt: 'ChatGPT' };
export const AGENT_COLOR: Record<AgentKind, string> = {
  claude: 'var(--agent-claude)', codex: 'var(--agent-codex)',
  gemini: 'var(--agent-gemini)', chatgpt: 'var(--agent-chatgpt)',
};

export const STATUS_LABEL: Record<SessionStatus, string> = {
  running: t('running'), waiting: t('needsYou'), idle: t('idle'), ended: t('ended'), error: t('error'),
};

export const totalTokens = (t: Tokens) => t.input + t.output + t.cacheRead + t.cacheWrite;

function formatDecimal(value: number, digits: number): string {
  return value.toLocaleString(getLocale(), { minimumFractionDigits: digits, maximumFractionDigits: digits });
}

export function fmtNum(n: number): string {
  if (n >= 1e9) return formatDecimal(n / 1e9, n >= 1e10 ? 0 : 1) + 'B';
  if (n >= 1e6) return formatDecimal(n / 1e6, n >= 1e7 ? 0 : 1) + 'M';
  if (n >= 1e3) return formatDecimal(n / 1e3, n >= 1e4 ? 0 : 1) + 'K';
  return formatDecimal(n, 0);
}

export function fmtCost(n: number): string {
  if (n === 0) return '$0';
  if (n < 0.01) return '<$' + formatDecimal(0.01, 2);
  return '$' + formatDecimal(n, n >= 100 ? 0 : 2);
}

export function relTime(at: number, now = Date.now()): string {
  const s = Math.max(0, Math.round((now - at) / 1000));
  if (s < 45) return t('justNow');
  const relative = new Intl.RelativeTimeFormat(getLocale());
  const m = Math.round(s / 60);
  if (m < 60) return relative.format(-m, 'minute');
  const h = Math.round(m / 60);
  if (h < 24) return relative.format(-h, 'hour');
  const d = Math.round(h / 24);
  if (d < 30) return relative.format(-d, 'day');
  return new Date(at).toLocaleDateString(getLocale());
}

export const fmtClock = (at: number) => new Date(at).toLocaleTimeString(getLocale(), { hour: '2-digit', minute: '2-digit' });
export const fmtDateTime = (at: number) => new Date(at).toLocaleString(getLocale(), { hour: '2-digit', minute: '2-digit', day: '2-digit', month: '2-digit' });

export const basename = (p: string) => p.replace(/[\\/]+$/, '').split(/[\\/]/).pop() || p;

/** Path shown relative to project root when possible. */
export function shortPath(p: string, root?: string): string {
  const n = p.replace(/\\/g, '/');
  if (root) {
    const r = root.replace(/\\/g, '/').replace(/\/$/, '');
    if (n.toLowerCase().startsWith(r.toLowerCase() + '/')) return n.slice(r.length + 1);
  }
  const parts = n.split('/');
  return parts.length > 3 ? '…/' + parts.slice(-3).join('/') : n;
}

export const isToday = (at: number) => new Date(at).toDateString() === new Date().toDateString();

export function cx(...c: (string | false | undefined | null)[]) { return c.filter(Boolean).join(' '); }

/** "claude-opus-5-5" → "Claude Opus 5.5", "gpt-6.2-sol" → "GPT 6.2 Sol" */
export function modelLabel(model?: string): string {
  if (!model) return '';
  const parts = model.split(/[-_]/).filter(Boolean);
  const out: string[] = [];
  for (let i = 0; i < parts.length; i++) {
    const p = parts[i];
    if (/^\d+$/.test(p) && i + 1 < parts.length && /^\d+$/.test(parts[i + 1])) { out.push(`${p}.${parts[++i]}`); continue; }
    out.push(/^gpt$/i.test(p) ? 'GPT' : /^\d/.test(p) ? p : p.charAt(0).toUpperCase() + p.slice(1));
  }
  return out.join(' ');
}

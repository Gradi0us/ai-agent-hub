import type { AgentKind, SessionStatus, Tokens } from './types';

export const AGENTS: AgentKind[] = ['claude', 'codex', 'gemini', 'chatgpt'];
export const AGENT_LABEL: Record<AgentKind, string> = { claude: 'Claude', codex: 'Codex', gemini: 'Gemini', chatgpt: 'ChatGPT' };
export const AGENT_COLOR: Record<AgentKind, string> = {
  claude: 'var(--agent-claude)', codex: 'var(--agent-codex)',
  gemini: 'var(--agent-gemini)', chatgpt: 'var(--agent-chatgpt)',
};

export const STATUS_LABEL: Record<SessionStatus, string> = {
  running: 'Running', waiting: 'Cần bạn', idle: 'Idle', ended: 'Ended', error: 'Error',
};

export const totalTokens = (t: Tokens) => t.input + t.output + t.cacheRead + t.cacheWrite;

export function fmtNum(n: number): string {
  if (n >= 1e9) return (n / 1e9).toFixed(n >= 1e10 ? 0 : 1) + 'B';
  if (n >= 1e6) return (n / 1e6).toFixed(n >= 1e7 ? 0 : 1) + 'M';
  if (n >= 1e3) return (n / 1e3).toFixed(n >= 1e4 ? 0 : 1) + 'K';
  return String(Math.round(n));
}

export function fmtCost(n: number): string {
  if (n === 0) return '$0';
  if (n < 0.01) return '<$0.01';
  return '$' + (n >= 100 ? n.toFixed(0) : n.toFixed(2));
}

export function relTime(at: number, now = Date.now()): string {
  const s = Math.max(0, Math.round((now - at) / 1000));
  if (s < 45) return 'vừa xong';
  const m = Math.round(s / 60);
  if (m < 60) return `${m} phút trước`;
  const h = Math.round(m / 60);
  if (h < 24) return `${h} giờ trước`;
  const d = Math.round(h / 24);
  if (d < 30) return `${d} ngày trước`;
  return new Date(at).toLocaleDateString('vi-VN');
}

export const fmtClock = (at: number) => new Date(at).toLocaleTimeString('vi-VN', { hour: '2-digit', minute: '2-digit' });
export const fmtDateTime = (at: number) => new Date(at).toLocaleString('vi-VN', { hour: '2-digit', minute: '2-digit', day: '2-digit', month: '2-digit' });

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

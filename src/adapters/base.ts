import { AgentKind, ParseResult } from '../types';

export interface AgentAdapter {
  kind: AgentKind;
  /** 'jsonl' → parse() gets only NEW complete lines since last read (incremental, deltas).
   *  'json'  → parse() gets the whole file text each time it changes (totals). */
  mode: 'jsonl' | 'json';
  /** Directories to watch recursively (absolute). Missing dirs are ignored. */
  roots(): string[];
  /** Is this file a session file for this adapter? */
  match(file: string): boolean;
  /** Parse. Must never throw on malformed data — skip bad lines. Return null to ignore file. */
  parse(file: string, input: string[] | string): ParseResult | null;
}

const SECRET_RE = /(sk-[A-Za-z0-9_\-]{16,}|sk-ant-[A-Za-z0-9_\-]{16,}|AIza[0-9A-Za-z_\-]{30,}|ghp_[A-Za-z0-9]{30,}|eyJ[A-Za-z0-9_\-]{20,}\.[A-Za-z0-9_\-]{10,}\.[A-Za-z0-9_\-]{10,})/g;

/** Redact secrets + collapse whitespace + truncate. Use for every summary. */
export function clean(text: unknown, max = 300): string {
  let s = typeof text === 'string' ? text : text == null ? '' : JSON.stringify(text);
  s = s.replace(SECRET_RE, '[redacted]').replace(/\s+/g, ' ').trim();
  return s.length > max ? s.slice(0, max - 1) + '…' : s;
}

export function toMs(t: unknown): number | undefined {
  if (typeof t === 'number') return t < 1e12 ? t * 1000 : t;
  if (typeof t === 'string') { const n = Date.parse(t); return isNaN(n) ? undefined : n; }
  return undefined;
}

export function isMd(p: string): boolean { return /\.(md|mdx|markdown)$/i.test(p); }

/** USD per 1M tokens. Rough; unknown model → 0. */
const PRICES: [RegExp, { in: number; out: number; cacheRead: number; cacheWrite: number }][] = [
  [/opus/i, { in: 15, out: 75, cacheRead: 1.5, cacheWrite: 18.75 }],
  [/sonnet/i, { in: 3, out: 15, cacheRead: 0.3, cacheWrite: 3.75 }],
  [/haiku/i, { in: 1, out: 5, cacheRead: 0.1, cacheWrite: 1.25 }],
  [/gpt-\d|codex|\bo[34]\b/i, { in: 1.25, out: 10, cacheRead: 0.125, cacheWrite: 0 }],
  [/gemini.*pro/i, { in: 1.25, out: 10, cacheRead: 0.31, cacheWrite: 0 }],
  [/gemini.*flash/i, { in: 0.3, out: 2.5, cacheRead: 0.075, cacheWrite: 0 }],
];
export function estimateCost(model: string | undefined, t: { input?: number; output?: number; cacheRead?: number; cacheWrite?: number }): number {
  if (!model) return 0;
  const p = PRICES.find(([re]) => re.test(model))?.[1];
  if (!p) return 0;
  return ((t.input ?? 0) * p.in + (t.output ?? 0) * p.out + (t.cacheRead ?? 0) * p.cacheRead + (t.cacheWrite ?? 0) * p.cacheWrite) / 1e6;
}

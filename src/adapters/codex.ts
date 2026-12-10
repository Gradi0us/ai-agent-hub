import * as fs from 'fs';
import * as path from 'path';
import { AgentAdapter, clean, estimateCost, isMd, toMs } from './base';
import { Artifact, ParseResult, TaskStatus, TimelineEvent } from '../types';

interface Totals { input: number; cached: number; output: number; }
interface FileMem { id?: string; cwd?: string; model?: string; effort?: string; last?: Totals; titled?: boolean; }

const INJECTED_RE = /^\s*(<environment_context|<user_instructions|<permissions|<skills_instructions|<turn_aborted|<user_action|# AGENTS\.md instructions|<INSTRUCTIONS>)/i;

function mapStatus(s: unknown): TaskStatus {
  const v = String(s ?? '').toLowerCase();
  if (v === 'completed' || v === 'done') return 'done';
  if (v === 'in_progress' || v === 'in-progress' || v === 'active') return 'in_progress';
  return 'pending';
}

function textOf(content: unknown): string {
  if (typeof content === 'string') return content;
  if (!Array.isArray(content)) return '';
  return content.map((c: any) => (typeof c?.text === 'string' ? c.text : '')).filter(Boolean).join('\n');
}

/** Codex CLI: ~/.codex/sessions/YYYY/MM/DD/rollout-*.jsonl, titles from ~/.codex/session_index.jsonl. */
export class CodexAdapter implements AgentAdapter {
  kind = 'codex' as const;
  mode: 'jsonl' | 'json' = 'jsonl';
  private mem = new Map<string, FileMem>();
  private index = new Map<string, string>();
  private indexMtime = -1;
  constructor(private baseDir: string) {}

  roots(): string[] { return [path.join(this.baseDir, 'sessions')]; }

  match(file: string): boolean {
    const f = file.replace(/\\/g, '/').toLowerCase();
    const root = path.join(this.baseDir, 'sessions').replace(/\\/g, '/').toLowerCase();
    return f.startsWith(root + '/') && f.endsWith('.jsonl');
  }

  private threadName(id: string | undefined): string | undefined {
    if (!id) return undefined;
    const f = path.join(this.baseDir, 'session_index.jsonl');
    try {
      const m = fs.statSync(f).mtimeMs;
      if (m !== this.indexMtime) {
        this.indexMtime = m;
        this.index.clear();
        for (const l of fs.readFileSync(f, 'utf8').split(/\r?\n/)) {
          try { const o = JSON.parse(l); if (o?.id && typeof o.thread_name === 'string' && o.thread_name.trim()) this.index.set(o.id, o.thread_name); } catch { /* skip */ }
        }
      }
    } catch { /* no index */ }
    return this.index.get(id);
  }

  parse(file: string, input: string[] | string): ParseResult | null {
    const lines = Array.isArray(input) ? input : input.split(/\r?\n/);
    let mem = this.mem.get(file);
    if (!mem) { mem = {}; this.mem.set(file, mem); }
    const stemId = /([0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12})\.jsonl$/i.exec(file)?.[1] ?? path.basename(file, '.jsonl');
    const r: ParseResult = { nativeId: mem.id ?? stemId, events: [], artifacts: [] };
    let tIn = 0, tCached = 0, tOut = 0, cost = 0, error = false;
    const ev = (at: number, kind: TimelineEvent['kind'], summary: string, extra: Partial<TimelineEvent> = {}) => {
      if (summary) r.events.push({ sessionId: '', at, kind, summary, ...extra });
    };
    const art = (p: string, op: Artifact['op'], at: number) => {
      const abs = path.isAbsolute(p) || !mem!.cwd ? p : path.resolve(mem!.cwd, p);
      r.artifacts.push({ path: abs, op, isMarkdown: isMd(abs), at });
    };
    const scanPatch = (text: string, at: number) => {
      for (const m of text.matchAll(/^\*\*\* (Add|Update|Delete) File: (.+)$/gm)) {
        if (m[1] !== 'Delete') art(m[2].trim(), m[1] === 'Add' ? 'create' : 'edit', at);
      }
    };
    const plan = (args: any, at: number) => {
      if (!Array.isArray(args?.plan)) return;
      r.tasks = args.plan.map((p: any, i: number) => ({ id: `plan-${i}`, text: clean(p?.step ?? ''), status: mapStatus(p?.status), source: 'agent' as const, updatedAt: at }));
    };

    for (const line of lines) {
      if (!line || line[0] !== '{') continue;
      let o: any;
      try { o = JSON.parse(line); } catch { continue; }
      try {
        const p = o?.payload ?? {};
        const at = toMs(o.timestamp) ?? Date.now();
        if (r.startedAt === undefined) r.startedAt = at;
        switch (o?.type) {
          case 'session_meta': {
            const id = p.id ?? p.session_id;
            if (typeof id === 'string') { mem.id = id; r.nativeId = id; }
            if (p.cwd) mem.cwd = p.cwd;
            if (p.git?.branch) r.gitBranch = p.git.branch;
            const ts = toMs(p.timestamp); if (ts) r.startedAt = ts;
            break;
          }
          case 'turn_context':
            if (p.cwd && !mem.cwd) mem.cwd = p.cwd;
            if (typeof p.model === 'string') mem.model = p.model;
            if (typeof p.reasoning_effort === 'string') mem.effort = p.reasoning_effort;
            break;
          case 'response_item': this.responseItem(p, at, ev, scanPatch, plan); break;
          case 'event_msg':
            if (p.type === 'thread_settings_applied' && typeof p.thread_settings?.model === 'string') mem.model = p.thread_settings.model;
            else if (p.type === 'token_count' && p.info?.total_token_usage) {
              const t = p.info.total_token_usage;
              const cur: Totals = { input: +t.input_tokens || 0, cached: +t.cached_input_tokens || 0, output: (+t.output_tokens || 0) };
              const prev = mem.last ?? { input: 0, cached: 0, output: 0 };
              const dIn = cur.input >= prev.input && cur.output >= prev.output ? cur.input - prev.input : cur.input; // else counter reset
              const dCached = cur.input >= prev.input && cur.output >= prev.output ? cur.cached - prev.cached : cur.cached;
              const dOut = cur.input >= prev.input && cur.output >= prev.output ? cur.output - prev.output : cur.output;
              tIn += dIn; tCached += dCached; tOut += dOut;
              if (dIn + dOut > 0) {
                const uncached = Math.max(0, dIn - dCached);
                (r.usage ??= []).push({ at, tokens: uncached + dOut, cost: estimateCost(mem.model, { input: uncached, output: dOut, cacheRead: dCached, cacheWrite: 0 }) });
              }
              mem.last = cur;
              const rl = p.rate_limits ?? p.info?.rate_limits;
              if (rl && typeof rl === 'object') {
                const w = (x: any, label: string) => x && typeof x.used_percent === 'number'
                  ? { label, usedPercent: x.used_percent, windowMinutes: x.window_minutes, resetsAt: toMs(x.resets_at) } : undefined;
                const windows = [w(rl.primary, rl.primary?.window_minutes === 300 ? '5h' : 'Primary'), w(rl.secondary, rl.secondary?.window_minutes === 10080 ? '7d' : 'Secondary')].filter(Boolean) as any[];
                if (windows.length) r.quota = { source: 'official', plan: rl.plan_type ?? undefined, windows, updatedAt: at,
                  note: rl.rate_limit_reached_type ? `quotaReached:${rl.rate_limit_reached_type}` : undefined };
              }
            } else if (p.type === 'task_complete' && p.error) {
              error = true; ev(at, 'error', clean(p.error.message ?? p.error));
            } else if (p.type === 'error' || p.type === 'stream_error') {
              error = true; ev(at, 'error', clean(p.message ?? 'error'));
            }
            break;
          case 'token_usage_record':
            if (typeof p.model === 'string') mem.model = p.model;
            break;
        }
      } catch { /* skip */ }
    }

    if (mem.cwd) r.projectPath = mem.cwd;
    if (mem.model) r.model = mem.model;
    if (mem.effort) r.effort = mem.effort;
    const name = this.threadName(mem.id ?? stemId);
    if (name) r.title = clean(name, 120);
    if (tIn || tOut) {
      // Codex input_tokens INCLUDES cached tokens; split so cost isn't double-counted.
      r.tokens = { input: Math.max(0, tIn - tCached), output: tOut, cacheRead: tCached, cacheWrite: 0 };
      cost = estimateCost(mem.model, r.tokens);
      r.costUsd = cost;
    }
    if (error) r.error = true;
    r.resumeCommand = `codex resume ${r.nativeId}`;
    return r;
  }

  private responseItem(p: any, at: number, ev: (at: number, k: TimelineEvent['kind'], s: string, e?: Partial<TimelineEvent>) => void,
    scanPatch: (t: string, at: number) => void, plan: (a: any, at: number) => void) {
    if (p.type === 'message') {
      const t = textOf(p.content);
      if (p.role === 'user' && t.trim() && !INJECTED_RE.test(t)) ev(at, 'prompt', clean(t));
      else if (p.role === 'assistant' && t.trim()) ev(at, 'reply', clean(t));
      return;
    }
    if (p.type === 'function_call' || p.type === 'custom_tool_call' || p.type === 'local_shell_call') {
      const name = String(p.name ?? (p.type === 'local_shell_call' ? 'shell' : 'tool'));
      let args: any = p.arguments ?? p.input ?? p.action;
      if (typeof args === 'string' && p.type === 'function_call') { try { args = JSON.parse(args); } catch { /* keep string */ } }
      let detail: string;
      if (name === 'update_plan') { plan(args, at); detail = `${Array.isArray(args?.plan) ? args.plan.length : 0} steps`; }
      else if (name === 'shell' || name === 'exec_command' || name === 'shell_command') {
        const c = args?.command ?? args?.cmd; detail = Array.isArray(c) ? c.join(' ') : String(c ?? '');
      } else detail = typeof args === 'string' ? args : JSON.stringify(args ?? '');
      const raw = typeof args === 'string' ? args : JSON.stringify(args ?? '');
      // apply_patch may be direct or nested inside an `exec` JS script / shell heredoc.
      const patchText = typeof args === 'string' ? args : (typeof args?.input === 'string' ? args.input : raw.replace(/\\n/g, '\n'));
      if (/\*\*\* (Add|Update) File:/.test(patchText)) scanPatch(patchText, at);
      if (name !== 'update_plan' && /update_plan/.test(raw)) {
        const m = /"plan"\s*:\s*(\[[\s\S]*?\])/.exec(raw.replace(/\\"/g, '"'));
        if (m) { try { plan({ plan: JSON.parse(m[1]) }, at); } catch { /* skip */ } }
      }
      const fp = /^\*\*\* (?:Add|Update) File: (.+)$/m.exec(patchText)?.[1]?.trim();
      ev(at, 'tool', clean(`${name}: ${detail}`), { tool: name, filePath: fp });
      return;
    }
    if ((p.type === 'function_call_output' || p.type === 'custom_tool_call_output')) {
      const out = typeof p.output === 'string' ? p.output : textOf(p.output);
      if (/"success"\s*:\s*false|^\s*(error|Error:)/.test(out)) ev(at, 'error', clean(out));
    }
  }
}

import * as fs from 'fs';
import * as path from 'path';
import { AgentAdapter, clean, estimateCost, isMd, toMs } from './base';
import { Artifact, ParseResult, TaskStatus, TimelineEvent, Tokens } from '../types';

type Task = NonNullable<ParseResult['tasks']>[number];

interface FileMem {
  seenMsgIds: Set<string>;
  todos: Task[];                    // latest TodoWrite list
  tasks: Map<string, Task>;         // TaskCreate/TaskUpdate list (keyed by task id)
  nextTaskId: number;
  model?: string;
}

const NOISE_RE = /^\s*<(local-command-|command-|system-reminder|task-notification|ide_|ide-|stdin|tool|artifact-content|tools-used|user-prompt-submit-hook)/i;
const NOISE_PREFIX = [/^Base directory for this skill:/i, /^Caveat: /i, /^\[Request interrupted/i, /^This session is being continued from a previous conversation/i];

function mapStatus(s: unknown): TaskStatus {
  const v = String(s ?? '').toLowerCase();
  if (v === 'completed' || v === 'done') return 'done';
  if (v === 'in_progress' || v === 'in-progress' || v === 'active') return 'in_progress';
  return 'pending';
}

/**
 * Claude Code: ~/.claude/projects/<encoded-cwd>/<sessionId>.jsonl
 * Subagent sidechains live in <sessionId>/subagents/agent-*.jsonl; they are FOLDED into the parent
 * session (same nativeId) but contribute only tokens/cost/artifacts (no events/title/tasks) so the
 * parent timeline stays readable while spend is complete.
 */
export class ClaudeAdapter implements AgentAdapter {
  kind = 'claude' as const;
  mode: 'jsonl' | 'json' = 'jsonl';
  private mem = new Map<string, FileMem>();
  /** Subagent deltas that arrived before the parent session file was parsed (keyed by parent file). */
  private pending = new Map<string, { tokens: Tokens; cost: number; artifacts: ParseResult['artifacts'] }>();
  constructor(private baseDir: string) {}

  roots(): string[] { return [path.join(this.baseDir, 'projects')]; }

  match(file: string): boolean {
    const f = file.replace(/\\/g, '/');
    const root = path.join(this.baseDir, 'projects').replace(/\\/g, '/');
    return f.toLowerCase().startsWith(root.toLowerCase() + '/') && f.endsWith('.jsonl');
  }

  private isSubagent(file: string): boolean { return /[\\/]subagents[\\/][^\\/]+\.jsonl$/i.test(file); }

  parse(file: string, input: string[] | string): ParseResult | null {
    const lines = Array.isArray(input) ? input : input.split(/\r?\n/);
    const sub = this.isSubagent(file);
    let mem = this.mem.get(file);
    if (!mem) { mem = { seenMsgIds: new Set(), todos: [], tasks: new Map(), nextTaskId: 1 }; this.mem.set(file, mem); }

    const nativeId = sub ? path.basename(path.dirname(path.dirname(file))) : path.basename(file, '.jsonl');
    const r: ParseResult = { nativeId, events: [], artifacts: [] };
    const tok: Tokens = { input: 0, output: 0, cacheRead: 0, cacheWrite: 0 };
    let cost = 0, tasksTouched = false, aiTitle: string | undefined, summary: string | undefined;
    const ev = (at: number, kind: TimelineEvent['kind'], summary: string, extra: Partial<TimelineEvent> = {}) => {
      if (!sub && summary) r.events.push({ sessionId: '', at, kind, summary, ...extra });
    };
    const art = (p: unknown, op: Artifact['op'], at: number, cwd?: string) => {
      if (typeof p !== 'string' || !p) return;
      const abs = path.isAbsolute(p) || !cwd ? p : path.resolve(cwd, p);
      r.artifacts.push({ path: abs, op, isMarkdown: isMd(abs), at });
    };

    for (const line of lines) {
      if (!line || line[0] !== '{') continue;
      let o: any;
      try { o = JSON.parse(line); } catch { continue; }
      if (!o || typeof o !== 'object') continue;
      try {
        if (o.type === 'ai-title' && typeof o.aiTitle === 'string') { aiTitle = o.aiTitle; continue; }
        if (o.type === 'summary' && typeof o.summary === 'string') { summary = o.summary; continue; }
        if (o.type !== 'user' && o.type !== 'assistant') continue;
        if (!sub && o.sessionId && typeof o.sessionId === 'string') r.nativeId = o.sessionId;
        if (o.cwd && !r.projectPath && !sub) r.projectPath = o.cwd; // subagent cwd may be a worktree
        if (o.gitBranch && o.gitBranch !== 'HEAD') r.gitBranch = o.gitBranch;
        const at = toMs(o.timestamp) ?? Date.now();
        if (!sub && r.startedAt === undefined) r.startedAt = at;
        const msg = o.message ?? {};
        const content = msg.content;

        if (o.type === 'user') {
          if (o.isMeta || o.isCompactSummary) continue;
          if (typeof content === 'string') {
            if (!this.isNoise(content)) ev(at, 'prompt', clean(content));
            continue;
          }
          if (!Array.isArray(content)) continue;
          for (const b of content) {
            if (b?.type === 'text' && typeof b.text === 'string' && !this.isNoise(b.text)) ev(at, 'prompt', clean(b.text));
            else if (b?.type === 'tool_result' && b.is_error) {
              const t = Array.isArray(b.content) ? b.content.map((c: any) => c?.text ?? '').join(' ') : b.content;
              ev(at, 'error', clean(t || 'Tool error'));
            }
          }
          continue;
        }

        // assistant
        if (msg.model && msg.model !== '<synthetic>') { mem.model = msg.model; if (!sub) r.model = msg.model; }
        if (typeof o.effort === "string" && !sub) r.effort = o.effort;
        const u = msg.usage;
        const mid = typeof msg.id === 'string' ? msg.id : undefined;
        if (u && (!mid || !mem.seenMsgIds.has(mid))) {
          if (mid) mem.seenMsgIds.add(mid);
          const d = { input: +u.input_tokens || 0, output: +u.output_tokens || 0, cacheRead: +u.cache_read_input_tokens || 0, cacheWrite: +u.cache_creation_input_tokens || 0 };
          tok.input += d.input; tok.output += d.output; tok.cacheRead += d.cacheRead; tok.cacheWrite += d.cacheWrite;
          const c = estimateCost(msg.model || mem.model, d);
          cost += c;
          (r.usage ??= []).push({ at, tokens: d.input + d.output + d.cacheWrite, cost: c, id: mid });
        }
        if (!Array.isArray(content)) continue;
        for (const b of content) {
          if (b?.type === 'text' && typeof b.text === 'string' && b.text.trim()) ev(at, 'reply', clean(b.text));
          else if (b?.type === 'tool_use') {
            const name = String(b.name ?? 'tool');
            const inp = b.input ?? {};
            const fp: string | undefined = inp.file_path ?? inp.notebook_path ?? inp.path;
            ev(at, 'tool', clean(`${name}: ${this.toolDetail(name, inp)}`), { tool: name, filePath: typeof fp === 'string' ? fp : undefined });
            if (name === 'Write') art(inp.file_path, 'create', at, o.cwd);
            else if (name === 'Edit' || name === 'MultiEdit') art(inp.file_path, 'edit', at, o.cwd);
            else if (name === 'NotebookEdit') art(inp.notebook_path, 'edit', at, o.cwd);
            else if (name === 'Read') art(inp.file_path, 'read', at, o.cwd);
            if (sub) continue;
            if (name === 'TodoWrite' && Array.isArray(inp.todos)) {
              mem.todos = inp.todos.map((t: any, i: number) => ({ id: String(t?.id ?? `todo-${i}`), text: clean(t?.content ?? t?.activeForm ?? ''), status: mapStatus(t?.status), source: 'agent' as const, updatedAt: at }));
              tasksTouched = true;
            } else if (name === 'TaskCreate') {
              const id = String(inp.id ?? inp.taskId ?? mem.nextTaskId++);
              mem.tasks.set(id, { id: `task-${id}`, text: clean(inp.subject ?? inp.title ?? inp.description ?? ''), status: mapStatus(inp.status), source: 'agent', updatedAt: at });
              tasksTouched = true;
            } else if (name === 'TaskUpdate') {
              const id = String(inp.taskId ?? inp.id ?? '');
              const t = mem.tasks.get(id);
              if (t) {
                if (inp.status === 'deleted') mem.tasks.delete(id);
                else mem.tasks.set(id, { ...t, status: inp.status ? mapStatus(inp.status) : t.status, text: inp.subject ? clean(inp.subject) : t.text, updatedAt: at });
                tasksTouched = true;
              }
            }
          }
        }
      } catch { /* skip malformed */ }
    }

    if (!sub) {
      const title = aiTitle ?? summary;
      if (title) r.title = clean(title, 120);
      if (tasksTouched) r.tasks = [...mem.todos, ...mem.tasks.values()];
      r.resumeCommand = `claude --resume ${r.nativeId}`;
    }
    if (!sub) {
      const pend = this.pending.get(file);
      if (pend) {
        this.pending.delete(file);
        tok.input += pend.tokens.input; tok.output += pend.tokens.output; tok.cacheRead += pend.tokens.cacheRead; tok.cacheWrite += pend.tokens.cacheWrite;
        cost += pend.cost; r.artifacts.push(...pend.artifacts);
      }
    } else {
      // Parent not parsed yet (dir sorts before <id>.jsonl): buffer so the session is created by its own file.
      const parentFile = path.dirname(path.dirname(file)) + '.jsonl';
      if (!this.mem.has(parentFile) && fs.existsSync(parentFile)) {
        const p = this.pending.get(parentFile) ?? { tokens: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0 }, cost: 0, artifacts: [] };
        p.tokens.input += tok.input; p.tokens.output += tok.output; p.tokens.cacheRead += tok.cacheRead; p.tokens.cacheWrite += tok.cacheWrite;
        p.cost += cost; p.artifacts.push(...r.artifacts);
        this.pending.set(parentFile, p);
        return null;
      }
      if (!tok.input && !tok.output && !tok.cacheRead && !tok.cacheWrite && !r.artifacts.length) return null;
    }
    if (tok.input || tok.output || tok.cacheRead || tok.cacheWrite) { r.tokens = tok; r.costUsd = cost; }
    return r;
  }

  private isNoise(t: string): boolean {
    const s = t.trim();
    return !s || NOISE_RE.test(s) || NOISE_PREFIX.some(re => re.test(s));
  }

  private toolDetail(name: string, inp: any): string {
    switch (name) {
      case 'Bash': case 'PowerShell': return inp.command ?? '';
      case 'Read': case 'Write': case 'Edit': case 'MultiEdit': return inp.file_path ?? '';
      case 'NotebookEdit': return inp.notebook_path ?? '';
      case 'Grep': case 'Glob': return `${inp.pattern ?? ''}${inp.path ? ' in ' + inp.path : ''}`;
      case 'Agent': case 'Task': return inp.description ?? inp.prompt ?? '';
      case 'WebFetch': return inp.url ?? '';
      case 'WebSearch': return inp.query ?? '';
      case 'Skill': return inp.skill ?? '';
      case 'TodoWrite': return `${Array.isArray(inp.todos) ? inp.todos.length : 0} todos`;
      default: return typeof inp === 'object' ? JSON.stringify(inp) : String(inp);
    }
  }
}

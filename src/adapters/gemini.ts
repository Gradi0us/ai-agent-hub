import * as fs from 'fs';
import * as path from 'path';
import { AgentAdapter, clean, toMs, isMd, estimateCost } from './base';
import { ParseResult, TimelineEvent, AgentTask, Artifact, TaskStatus, UsageEntry } from '../types';

/*
 * Gemini CLI layout (verified against gemini-cli bundle + real ~/.gemini):
 *   ~/.gemini/projects.json            { projects: { "<lowercased abs path>": "<short name>" } }
 *   ~/.gemini/tmp/<name>/.project_root  abs project path (plain text)
 *   ~/.gemini/tmp/<name>/chats/session-<ts>-<id8>.jsonl   (current: append log)
 *     line 1: { sessionId, projectHash, startTime, lastUpdated, kind }
 *     message record: { id, timestamp, type: user|gemini|info|error|warning, content, model?, tokens?, toolCalls? }
 *       (same id re-appended = upsert)
 *     { $set: {...metadata} } | { $patch: { id|updates[], content?, toolCalls?, removeIds? } } | { $rewindTo: id }
 *   ~/.gemini/tmp/<name>/chats/session-*.json  (legacy: whole object with messages[])
 * Whole file is re-parsed each change → mode 'json' (totals; rewinds handled correctly).
 */

type Msg = Record<string, any>;

const WRITE_TOOLS = /^(write_file|create_file)$/;
const EDIT_TOOLS = /^(replace|edit|edit_file|smart_edit)$/;
const READ_TOOLS = /^(read_file)$/;

function textOf(content: unknown): string {
  if (typeof content === 'string') return content;
  if (Array.isArray(content)) return content.map(p => (p && typeof p === 'object' && typeof (p as any).text === 'string') ? (p as any).text : '').join(' ');
  if (content && typeof content === 'object' && typeof (content as any).text === 'string') return (content as any).text;
  return '';
}

function isIgnoredUser(text: string): boolean {
  const t = text.trim();
  return !t || t.startsWith('<session_context>');
}

export class GeminiAdapter implements AgentAdapter {
  kind = 'gemini' as const;
  mode: 'jsonl' | 'json' = 'json';
  private projMtime = -1;
  private nameToPath = new Map<string, string>();

  constructor(private baseDir: string) {}

  roots(): string[] { return [path.join(this.baseDir, 'tmp')]; }

  match(file: string): boolean {
    const parts = file.split(/[\\/]/);
    const n = parts.length;
    return n >= 2 && parts[n - 2] === 'chats' && /^session-.*\.jsonl?$/i.test(parts[n - 1]);
  }

  private lookupProject(name: string): string | undefined {
    try {
      const pj = path.join(this.baseDir, 'projects.json');
      const st = fs.statSync(pj);
      if (st.mtimeMs !== this.projMtime) {
        this.projMtime = st.mtimeMs;
        this.nameToPath.clear();
        const data = JSON.parse(fs.readFileSync(pj, 'utf8'));
        for (const [p, n] of Object.entries(data?.projects ?? {})) if (typeof n === 'string') this.nameToPath.set(n, p);
      }
    } catch { /* missing/malformed */ }
    const hit = this.nameToPath.get(name);
    if (hit) return hit;
    try {
      const root = fs.readFileSync(path.join(this.baseDir, 'tmp', name, '.project_root'), 'utf8').trim();
      if (root) return root;
    } catch { /* none */ }
    return undefined;
  }

  /** Replay the jsonl log (or legacy json) into metadata + ordered messages. */
  private load(text: string): { meta: Msg; messages: Msg[] } {
    const meta: Msg = {};
    const trimmed = text.trimStart();
    // Legacy single-object JSON
    if (trimmed.startsWith('{')) {
      try {
        const obj = JSON.parse(text);
        if (obj && Array.isArray(obj.messages)) return { meta: obj, messages: obj.messages.filter((m: any) => m && typeof m === 'object') };
      } catch { /* not whole-JSON → jsonl */ }
    }
    const map = new Map<string, Msg>();
    for (const line of text.split(/\r?\n/)) {
      if (!line.trim()) continue;
      let r: any;
      try { r = JSON.parse(line); } catch { continue; }
      if (!r || typeof r !== 'object' || Array.isArray(r)) continue;
      if (typeof r.$rewindTo === 'string') {
        let found = false;
        for (const id of [...map.keys()]) { if (id === r.$rewindTo) found = true; if (found) map.delete(id); }
        if (!found) map.clear();
      } else if (r.$patch && typeof r.$patch === 'object') {
        const p = r.$patch;
        const apply = (u: any) => {
          const ex = u && typeof u.id === 'string' ? map.get(u.id) : undefined;
          if (!ex) return;
          if (u.content !== undefined) ex.content = u.content;
          if (Array.isArray(u.toolCalls) && Array.isArray(ex.toolCalls)) {
            for (const tp of u.toolCalls) { const tc = ex.toolCalls.find((t: any) => t?.id === tp?.id); if (tc && 'result' in tp) tc.result = tp.result; }
          }
        };
        apply(p);
        if (Array.isArray(p.updates)) p.updates.forEach(apply);
        if (Array.isArray(p.removeIds)) for (const id of p.removeIds) if (typeof id === 'string') map.delete(id);
      } else if (r.$set && typeof r.$set === 'object') {
        Object.assign(meta, r.$set);
      } else if (typeof r.id === 'string' && r.type) {
        map.set(r.id, r);
      } else if (typeof r.sessionId === 'string') {
        Object.assign(meta, r);
      }
    }
    return { meta, messages: [...map.values()] };
  }

  parse(file: string, input: string[] | string): ParseResult | null {
    try {
      const text = Array.isArray(input) ? input.join('\n') : input;
      const { meta, messages } = this.load(text);
      const base = path.basename(file).replace(/\.jsonl?$/i, '');
      const nativeId = typeof meta.sessionId === 'string' && meta.sessionId ? meta.sessionId : base;
      const projName = path.basename(path.dirname(path.dirname(file)));
      const projectPath = this.lookupProject(projName);

      const events: TimelineEvent[] = [];
      const artifacts: Omit<Artifact, 'sessionId' | 'projectId'>[] = [];
      let tasks: Omit<AgentTask, 'projectId' | 'sessionId'>[] | undefined;
      let title: string | undefined;
      let model: string | undefined;
      const usage: UsageEntry[] = [];
      let error = false;
      const tok = { input: 0, output: 0, cacheRead: 0 };
      let fallbackAt = toMs(meta.startTime) ?? 0;

      for (const m of messages) {
        const at = toMs(m.timestamp) ?? fallbackAt;
        fallbackAt = at;
        const txt = textOf(m.content);
        switch (m.type) {
          case 'user':
            if (isIgnoredUser(txt)) break;
            if (!title) title = clean(txt, 120);
            events.push({ sessionId: '', at, kind: 'prompt', summary: clean(txt) });
            break;
          case 'gemini': case 'model': {
            if (typeof m.model === 'string') model = m.model;
            if (txt.trim()) events.push({ sessionId: '', at, kind: 'reply', summary: clean(txt) });
            const t = m.tokens;
            if (t && typeof t === 'object') {
              const cached = Number(t.cached) || 0;
              tok.input += Math.max(0, (Number(t.input) || 0) - cached);
              tok.cacheRead += cached;
              tok.output += (Number(t.output) || 0) + (Number(t.thoughts) || 0);
              const ui = Math.max(0, (Number(t.input) || 0) - cached), uo = (Number(t.output) || 0) + (Number(t.thoughts) || 0);
              usage.push({ at, tokens: ui + uo, cost: estimateCost(typeof m.model === 'string' ? m.model : model, { input: ui, output: uo, cacheRead: cached, cacheWrite: 0 }) });
            }
            for (const tc of Array.isArray(m.toolCalls) ? m.toolCalls : []) {
              if (!tc || typeof tc !== 'object') continue;
              const name = String(tc.name ?? 'tool');
              const args = (tc.args && typeof tc.args === 'object') ? tc.args : {};
              const fp: string | undefined = typeof args.file_path === 'string' ? args.file_path : typeof args.absolute_path === 'string' ? args.absolute_path : undefined;
              const tat = toMs(tc.timestamp) ?? at;
              const desc = fp ?? args.command ?? args.pattern ?? args.query ?? args.description ?? '';
              events.push({ sessionId: '', at: tat, kind: 'tool', tool: name, summary: clean(`${tc.displayName ?? name}${desc ? ': ' + clean(desc, 250) : ''}`), filePath: fp });
              if (tc.status === 'error') events.push({ sessionId: '', at: tat, kind: 'error', tool: name, summary: clean(textOf(tc.resultDisplay) || `${name} failed`) });
              if (fp) {
                const op = WRITE_TOOLS.test(name) ? 'create' : EDIT_TOOLS.test(name) ? 'edit' : READ_TOOLS.test(name) ? 'read' : undefined;
                if (op) artifacts.push({ path: path.isAbsolute(fp) || !projectPath ? fp : path.join(projectPath, fp), op, isMarkdown: isMd(fp), at: tat });
              }
              if (name === 'write_todos' && Array.isArray(args.todos)) {
                tasks = args.todos.filter((t: any) => t && t.status !== 'cancelled').map((t: any, i: number) => ({
                  id: `${nativeId}:todo:${i}`,
                  text: clean(t.description ?? t.content ?? t.text, 200),
                  status: (t.status === 'completed' ? 'done' : t.status === 'in_progress' ? 'in_progress' : 'pending') as TaskStatus,
                  source: 'agent' as const,
                  updatedAt: tat,
                }));
              }
            }
            break;
          }
          case 'error':
            error = true;
            events.push({ sessionId: '', at, kind: 'error', summary: clean(txt || 'error') });
            break;
          case 'info': case 'warning':
            if (txt.trim()) events.push({ sessionId: '', at, kind: 'system', summary: clean(txt) });
            break;
        }
      }

      const tokens = { input: tok.input, output: tok.output, cacheRead: tok.cacheRead, cacheWrite: 0 };
      const isUuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(nativeId);
      return {
        nativeId,
        projectPath,
        projectName: projectPath ? undefined : projName,
        title,
        model,
        startedAt: toMs(meta.startTime) ?? events[0]?.at,
        events,
        tasks,
        artifacts,
        tokens,
        costUsd: estimateCost(model, tokens),
        usage,
        error: error || undefined,
        resumeCommand: isUuid ? `gemini --resume ${nativeId}` : undefined,
      };
    } catch {
      return null;
    }
  }
}

import * as path from 'path';
import { AgentAdapter } from '../adapters/base';
import { AgentKind, AgentTask, Artifact, ParseResult, Project, Quota, Session, SessionStatus, Snapshot, TimelineEvent, UsageEntry } from '../types';

const MAX_EVENTS_PER_SESSION = 3000;
const AGENTS: AgentKind[] = ['claude', 'codex', 'gemini', 'chatgpt'];

export function normalizeProjectId(p: string): string {
  let s = p.replace(/\\/g, '/').replace(/\/+$/, '');
  if (/^[a-zA-Z]:/.test(s) || process.platform === 'win32') s = s.toLowerCase();
  return s;
}

export class Store {
  projects = new Map<string, Project>();
  sessions = new Map<string, Session>();
  events = new Map<string, TimelineEvent[]>();
  agentTasks = new Map<string, AgentTask[]>();      // by sessionId
  mdTasks = new Map<string, AgentTask[]>();         // by projectId
  artifacts = new Map<string, Map<string, Artifact>>(); // sessionId → path → artifact
  private adapterTitled = new Set<string>();
  officialQuota = new Map<AgentKind, Quota>();
  /** token usage samples for rolling-window quota estimates */
  private usage = new Map<string, { agent: AgentKind; e: UsageEntry[] }>();
  private seenUsageIds = new Set<string>();
  private listeners: (() => void)[] = [];
  private pending: NodeJS.Timeout | undefined;

  constructor(private runningWindowMs = 90_000) {}

  onChange(fn: () => void) { this.listeners.push(fn); }
  private emit() {
    if (this.pending) return;
    this.pending = setTimeout(() => { this.pending = undefined; this.listeners.forEach(f => { try { f(); } catch { /* ignore */ } }); }, 250);
  }

  ensureProject(rawPath: string | undefined, fallbackName: string | undefined, branch?: string): string {
    const id = rawPath ? normalizeProjectId(rawPath) : `unknown:${fallbackName ?? 'unknown'}`;
    const ex = this.projects.get(id);
    if (!ex) this.projects.set(id, { id, path: rawPath ?? fallbackName ?? 'unknown', name: rawPath ? path.basename(rawPath.replace(/[\\/]+$/, '')) || rawPath : (fallbackName ?? 'unknown'), gitBranch: branch });
    else if (branch) ex.gitBranch = branch;
    return id;
  }

  /** Merge one adapter result. mode decides delta vs total semantics. */
  apply(adapter: AgentAdapter, file: string, r: ParseResult, mtime: number) {
    const sid = `${adapter.kind}:${r.nativeId}`;
    let s = this.sessions.get(sid);
    const projectId = (r.projectPath || r.projectName) ? this.ensureProject(r.projectPath, r.projectName, r.gitBranch)
      : s?.projectId ?? this.ensureProject(undefined, 'unknown');
    if (s && s.projectId.startsWith('unknown:') && !projectId.startsWith('unknown:')) s.projectId = projectId;
    if (!s) {
      s = { id: sid, agent: adapter.kind, nativeId: r.nativeId, projectId, title: '', startedAt: r.startedAt ?? mtime, lastEventAt: 0,
        status: 'idle', tokens: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0 }, costUsd: 0, eventCount: 0, sourceFile: file };
      this.sessions.set(sid, s);
    }
    if (r.title) { s.title = r.title; this.adapterTitled.add(sid); }
    if (r.model) s.model = r.model;
    if (r.effort) s.effort = r.effort;
    if (r.startedAt && r.startedAt < s.startedAt) s.startedAt = r.startedAt;
    if (r.resumeCommand) s.resumeCommand = r.resumeCommand;

    const evs = adapter.mode === 'json' ? [] : (this.events.get(sid) ?? []);
    for (const e of r.events) { e.sessionId = sid; evs.push(e); }
    evs.sort((a, b) => a.at - b.at);
    if (evs.length > MAX_EVENTS_PER_SESSION) evs.splice(0, evs.length - MAX_EVENTS_PER_SESSION);
    this.events.set(sid, evs);
    s.eventCount = adapter.mode === 'json' ? r.events.length : s.eventCount + r.events.length;
    const last = evs[evs.length - 1];
    if (last) { s.lastEventAt = Math.max(s.lastEventAt, last.at); s.lastEventKind = last.kind; }
    if (!s.lastEventAt) s.lastEventAt = mtime;
    if (!this.adapterTitled.has(sid) && (!s.title || s.title === 'Untitled')) s.title = evs.find(e => e.kind === 'prompt')?.summary.slice(0, 80) || 'Untitled';

    const tokBefore = s.tokens.input + s.tokens.output + s.tokens.cacheWrite; // cache reads excluded from quota estimate
    if (r.quota && (!this.officialQuota.get(adapter.kind) || this.officialQuota.get(adapter.kind)!.updatedAt <= r.quota.updatedAt))
      this.officialQuota.set(adapter.kind, { ...r.quota, agent: adapter.kind });
    if (r.tokens) {
      const t = r.tokens;
      if (adapter.mode === 'json') s.tokens = { input: t.input ?? 0, output: t.output ?? 0, cacheRead: t.cacheRead ?? 0, cacheWrite: t.cacheWrite ?? 0 };
      else { s.tokens.input += t.input ?? 0; s.tokens.output += t.output ?? 0; s.tokens.cacheRead += t.cacheRead ?? 0; s.tokens.cacheWrite += t.cacheWrite ?? 0; }
    }
    // timestamped usage (falls back to one entry at last event for adapters that don't emit it)
    const entries = r.usage ?? ((r.tokens || r.costUsd) && adapter.mode === 'jsonl'
      ? [{ at: last?.at ?? mtime, tokens: (r.tokens?.input ?? 0) + (r.tokens?.output ?? 0) + (r.tokens?.cacheWrite ?? 0), cost: r.costUsd ?? 0 }] : undefined);
    if (entries) {
      const slot = this.usage.get(sid) ?? { agent: adapter.kind, e: [] };
      const fresh = entries.filter(x => !x.id || !this.seenUsageIds.has(x.id));
      for (const x of fresh) if (x.id) this.seenUsageIds.add(x.id);
      slot.e = adapter.mode === 'json' && r.usage ? [...entries] : slot.e.concat(fresh);
      this.usage.set(sid, slot);
    }
    if (r.costUsd != null) s.costUsd = adapter.mode === 'json' ? r.costUsd : s.costUsd + r.costUsd;
    if (r.error) s.lastEventKind = 'error';

    if (r.tasks) this.agentTasks.set(sid, r.tasks.map(t => ({ ...t, sessionId: sid, projectId: s!.projectId })));
    const arts = this.artifacts.get(sid) ?? new Map<string, Artifact>();
    for (const a of r.artifacts) {
      const prev = arts.get(a.path);
      if (!prev || prev.op === 'read' || a.op === 'create') arts.set(a.path, { ...a, op: prev && prev.op !== 'read' && a.op !== 'create' ? prev.op : a.op, sessionId: sid, projectId: s.projectId });
      else prev.at = Math.max(prev.at, a.at);
    }
    this.artifacts.set(sid, arts);
    this.emit();
  }

  setMarkdownTasks(projectId: string, tasks: AgentTask[]) { this.mdTasks.set(projectId, tasks); this.emit(); }
  touch() { this.emit(); }
  clear() { this.projects.clear(); this.sessions.clear(); this.events.clear(); this.agentTasks.clear(); this.mdTasks.clear(); this.artifacts.clear(); this.adapterTitled.clear(); this.officialQuota.clear(); this.usage.clear(); this.seenUsageIds.clear(); this.emit(); }

  computeStatus(s: Session, now = Date.now()): SessionStatus {
    const age = now - s.lastEventAt;
    if (s.lastEventKind === 'error' && age < 10 * 60_000) return 'error';
    if (age < this.runningWindowMs) return s.lastEventKind === 'reply' ? 'waiting' : 'running';
    if (age < 30 * 60_000) return s.lastEventKind === 'reply' ? 'waiting' : 'idle';
    if (age < 6 * 3600_000) return 'idle';
    return 'ended';
  }

  /** Official quota from a bridge (e.g. Claude statusLine). */
  setOfficialQuota(q: Quota) { this.officialQuota.set(q.agent, q); this.emit(); }

  quotas(now = Date.now()): Quota[] {
    const out: Quota[] = [];
    const agents = new Set<AgentKind>([...this.sessions.values()].map(s => s.agent));
    for (const agent of AGENTS) {
      if (!agents.has(agent) || agent === 'chatgpt') continue;
      const sum = (ms: number) => { let n = 0; for (const u of this.usage.values()) if (u.agent === agent) for (const x of u.e) if (x.at >= now - ms) n += x.tokens; return n; };
      const t5 = sum(5 * 3600_000), t7 = sum(7 * 86400_000);
      const off = this.officialQuota.get(agent);
      if (off) {
        out.push({ ...off, windows: off.windows.map(w => ({ ...w, tokens: w.windowMinutes === 300 ? t5 : w.windowMinutes === 10080 ? t7 : undefined })) });
      } else {
        out.push({ agent, source: 'estimated', updatedAt: now, windows: [{ label: '5h', tokens: t5, windowMinutes: 300 }, { label: '7d', tokens: t7, windowMinutes: 10080 }],
          note: agent === 'claude' ? 'quotaClaude'
            : 'quotaGemini' });
      }
    }
    return out;
  }

  snapshot(): Snapshot {
    const now = Date.now();
    const sessions = [...this.sessions.values()].map(s => ({ ...s, status: this.computeStatus(s, now) })).sort((a, b) => b.lastEventAt - a.lastEventAt);
    const startToday = new Date(); startToday.setHours(0, 0, 0, 0);
    const perAgent = Object.fromEntries(AGENTS.map(a => [a, { sessions: 0, tokens: 0, cost: 0 }])) as Snapshot['stats']['perAgent'];
    const dailyMap = new Map<string, { day: string; agent: AgentKind; tokens: number; cost: number }>();
    let tokensToday = 0, costToday = 0;
    const t0 = startToday.getTime(), cutoff = t0 - 13 * 86_400_000;
    const dayKey = (ms: number) => { const d = new Date(ms); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`; };
    const sessionsToday = sessions.filter(s => s.lastEventAt >= t0).length;
    for (const s of sessions) {
      const tok = s.tokens.input + s.tokens.output + s.tokens.cacheRead + s.tokens.cacheWrite;
      perAgent[s.agent].sessions++; perAgent[s.agent].tokens += tok; perAgent[s.agent].cost += s.costUsd;
    }
    // today + daily chart: bucket each billed response by its own timestamp, not by session's last activity
    for (const { agent, e } of this.usage.values()) for (const x of e) {
      if (x.at >= t0) { tokensToday += x.tokens; costToday += x.cost; }
      if (x.at < cutoff) continue;
      const day = dayKey(x.at), k = `${day}|${agent}`;
      const cur = dailyMap.get(k) ?? { day, agent, tokens: 0, cost: 0 };
      cur.tokens += x.tokens; cur.cost += x.cost; dailyMap.set(k, cur);
    }
    const allEvents: TimelineEvent[] = [];
    for (const s of sessions.slice(0, 40)) allEvents.push(...(this.events.get(s.id) ?? []).slice(-60));
    allEvents.sort((a, b) => b.at - a.at);
    const usedProjects = new Set(sessions.map(s => s.projectId));
    for (const k of this.mdTasks.keys()) usedProjects.add(k);
    return {
      generatedAt: now,
      projects: [...this.projects.values()].filter(p => usedProjects.has(p.id)),
      sessions,
      events: allEvents.slice(0, 1500),
      tasks: [...[...this.agentTasks.values()].flat(), ...[...this.mdTasks.values()].flat()],
      quotas: this.quotas(now),
      artifacts: [...this.artifacts.values()].flatMap(m => [...m.values()]).sort((a, b) => b.at - a.at).slice(0, 2000),
      stats: {
        running: sessions.filter(s => s.status === 'running').length,
        waiting: sessions.filter(s => s.status === 'waiting').length,
        sessionsToday, tokensToday, costToday, perAgent,
        daily: [...dailyMap.values()].sort((a, b) => a.day.localeCompare(b.day)).slice(-14 * AGENTS.length),
      },
    };
  }
}

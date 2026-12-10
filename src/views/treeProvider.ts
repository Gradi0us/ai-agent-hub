import { getLocale, t } from '../i18n';
import * as vscode from 'vscode';
import { Store } from '../core/store';
import { AgentKind, Session, SessionStatus } from '../types';

type Node =
  | { kind: 'project'; id: string }
  | { kind: 'agent'; projectId: string; agent: AgentKind }
  | { kind: 'session'; id: string };

const AGENT_LABEL: Record<AgentKind, string> = { claude: 'Claude Code', codex: 'Codex (ChatGPT)', gemini: 'Gemini CLI', chatgpt: 'ChatGPT (export)' };
const STATUS_ICON: Record<SessionStatus, [string, string?]> = {
  running: ['sync~spin', 'charts.green'], waiting: ['bell-dot', 'charts.yellow'], idle: ['circle-outline'], ended: ['circle-small'], error: ['error', 'charts.red'],
};

export function ago(ms: number): string {
  const s = Math.max(0, (Date.now() - ms) / 1000);
  if (s < 60) return t('justNow');
  const relative = new Intl.RelativeTimeFormat(getLocale());
  if (s < 3600) return relative.format(-Math.floor(s / 60), 'minute');
  if (s < 86400) return relative.format(-Math.floor(s / 3600), 'hour');
  return relative.format(-Math.floor(s / 86400), 'day');
}

export class SessionTreeProvider implements vscode.TreeDataProvider<Node> {
  private _onDidChange = new vscode.EventEmitter<void>();
  readonly onDidChangeTreeData = this._onDidChange.event;
  constructor(private store: Store) { store.onChange(() => this.refresh()); }

  refresh() { this._onDidChange.fire(); }

  private sessions(): Session[] { return [...this.store.sessions.values()].map(s => ({ ...s, status: this.store.computeStatus(s) })); }

  getChildren(n?: Node): Node[] {
    const ss = this.sessions();
    if (!n) {
      const last = new Map<string, number>();
      for (const s of ss) last.set(s.projectId, Math.max(last.get(s.projectId) ?? 0, s.lastEventAt));
      return [...last.entries()].sort((a, b) => b[1] - a[1]).map(([id]) => ({ kind: 'project', id }));
    }
    if (n.kind === 'project') {
      const agents = [...new Set(ss.filter(s => s.projectId === n.id).map(s => s.agent))];
      return agents.map(agent => ({ kind: 'agent', projectId: n.id, agent }));
    }
    if (n.kind === 'agent') return ss.filter(s => s.projectId === n.projectId && s.agent === n.agent).sort((a, b) => b.lastEventAt - a.lastEventAt).slice(0, 50).map(s => ({ kind: 'session', id: s.id }));
    return [];
  }

  getTreeItem(n: Node): vscode.TreeItem {
    const ss = this.sessions();
    if (n.kind === 'project') {
      const p = this.store.projects.get(n.id);
      const mine = ss.filter(s => s.projectId === n.id);
      const live = mine.filter(s => s.status === 'running' || s.status === 'waiting').length;
      const it = new vscode.TreeItem(p?.name ?? n.id, live ? vscode.TreeItemCollapsibleState.Expanded : vscode.TreeItemCollapsibleState.Collapsed);
      it.description = `${live ? `● ${t('live', { count: live })} · ` : ''}${t('sessions', { count: mine.length })}`;
      it.tooltip = p?.path; it.iconPath = new vscode.ThemeIcon(live ? 'folder-active' : 'folder');
      return it;
    }
    if (n.kind === 'agent') {
      const mine = ss.filter(s => s.projectId === n.projectId && s.agent === n.agent);
      const it = new vscode.TreeItem(AGENT_LABEL[n.agent], vscode.TreeItemCollapsibleState.Collapsed);
      it.description = `${mine.length}`; it.iconPath = new vscode.ThemeIcon(n.agent === 'claude' ? 'sparkle' : n.agent === 'gemini' ? 'star-full' : 'hubot');
      return it;
    }
    const s = ss.find(x => x.id === n.id)!;
    const it = new vscode.TreeItem(s?.title || t('untitled'), vscode.TreeItemCollapsibleState.None);
    if (!s) return it;
    const [icon, color] = STATUS_ICON[s.status];
    it.iconPath = new vscode.ThemeIcon(icon, color ? new vscode.ThemeColor(color) : undefined);
    it.description = `${t(s.status)} · ${ago(s.lastEventAt)}${s.costUsd ? ` · $${s.costUsd.toLocaleString(getLocale(), { minimumFractionDigits: 2, maximumFractionDigits: 2 })}` : ''}`;
    it.tooltip = new vscode.MarkdownString(`**${s.title}**\n\n${s.agent} · ${s.model ?? ''}\n\n${t('events', { count: s.eventCount })} · ${t('tokens', { count: s.tokens.input + s.tokens.output })}`);
    it.command = { command: 'aiAgentHub.openSession', title: t('open'), arguments: [s.id] };
    return it;
  }
}

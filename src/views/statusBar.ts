import { localizedSnapshot } from './localizedQuota';
import { getLocale, t } from '../i18n';
import * as vscode from 'vscode';
import { Store } from '../core/store';
import { AgentKind, Quota, Session, Snapshot } from '../types';
import { ago } from './treeProvider';

const NAME: Record<AgentKind, string> = { claude: 'Claude', codex: 'Codex', gemini: 'Gemini', chatgpt: 'ChatGPT' };
const ICON: Record<AgentKind, string> = { claude: '$(sparkle)', codex: '$(hubot)', gemini: '$(star-full)', chatgpt: '$(comment-discussion)' };

export function fmtTok(n: number): string {
  if (n >= 1e9) return (n / 1e9).toLocaleString(getLocale(), { minimumFractionDigits: 1, maximumFractionDigits: 1 }) + 'B';
  if (n >= 1e6) return (n / 1e6).toLocaleString(getLocale(), { minimumFractionDigits: 1, maximumFractionDigits: 1 }) + 'M';
  if (n >= 1e3) return (n / 1e3).toLocaleString(getLocale(), { maximumFractionDigits: 0 }) + 'K';
  return n.toLocaleString(getLocale());
}
function bar(pct: number, width = 12): string {
  const f = Math.round(Math.min(100, Math.max(0, pct)) / 100 * width);
  return '█'.repeat(f) + '░'.repeat(width - f);
}
function until(ms?: number): string {
  if (!ms) return '';
  const m = Math.max(0, Math.round((ms - Date.now()) / 60000));
  if (m < 60) return t('resetMinutes', { minutes: m });
  if (m < 1440) return t('resetHours', { hours: Math.floor(m / 60), minutes: String(m % 60).padStart(2, '0') });
  return t('resetDays', { days: Math.floor(m / 1440) });
}
function quotaShort(q: Quota): string {
  const w = q.windows[0];
  if (!w) return '';
  if (w.usedPercent != null) return `${NAME[q.agent]} ${Math.round(w.usedPercent)}%`;
  return `${NAME[q.agent]} ${fmtTok(w.tokens ?? 0)}`;
}

/** Right-side status bar item: live/waiting counts + quota glance. Click → quick view. */
export class HubStatusBar implements vscode.Disposable {
  private item = vscode.window.createStatusBarItem('aiAgentHub.status', vscode.StatusBarAlignment.Right, 1000);
  constructor(private store: Store) {
    this.item.name = 'AI Agent Hub';
    this.item.command = 'aiAgentHub.togglePanel';
    this.item.show();
  }

  update(snap: Snapshot) {
    const { running, waiting } = snap.stats;
    const parts = [`$(hubot)`];
    if (running) parts.push(`$(sync~spin) ${running}`);
    if (waiting) parts.push(`$(bell-dot) ${waiting}`);
    const qs = snap.quotas.map(quotaShort).filter(Boolean);
    if (qs.length) parts.push(qs.join(' · '));
    this.item.text = parts.join(' ');
    const hot = snap.quotas.some(q => q.windows.some(w => (w.usedPercent ?? 0) >= 80));
    this.item.backgroundColor = hot ? new vscode.ThemeColor('statusBarItem.warningBackground') : undefined;

    this.item.tooltip = t('tooltip', { running, waiting });
  }

  private projectName(s: Session) { return this.store.projects.get(s.projectId)?.name ?? '?'; }

  /** Quick pick: quota + live sessions + recent; choose to open. */
  async quickView() {
    const snap = localizedSnapshot(this.store.snapshot());
    type Item = vscode.QuickPickItem & { sessionId?: string; cmd?: string };
    const items: Item[] = [];
    items.push({ label: t('quota'), kind: vscode.QuickPickItemKind.Separator });
    for (const q of snap.quotas) for (const w of q.windows) {
      items.push({
        label: `${ICON[q.agent]} ${NAME[q.agent]} · ${w.label}`,
        description: w.usedPercent != null ? `${bar(w.usedPercent, 16)} ${w.usedPercent.toFixed(0)}%` : t('estimated', { tokens: fmtTok(w.tokens ?? 0) }),
        detail: [q.plan && t('plan', { plan: q.plan }), until(w.resetsAt), w.usedPercent != null && w.tokens ? t('recorded', { tokens: fmtTok(w.tokens) }) : '', q.note].filter(Boolean).join(' · ') || undefined,
      });
    }
    const groups: [string, Session[]][] = [
      [t('waiting'), snap.sessions.filter(s => s.status === 'waiting')],
      [t('running'), snap.sessions.filter(s => s.status === 'running')],
      [t('recent'), snap.sessions.filter(s => s.status !== 'waiting' && s.status !== 'running').slice(0, 8)],
    ];
    for (const [name, list] of groups) {
      if (!list.length) continue;
      items.push({ label: name, kind: vscode.QuickPickItemKind.Separator });
      for (const s of list) items.push({
        label: `${s.status === 'running' ? '$(sync~spin)' : s.status === 'waiting' ? '$(bell-dot)' : s.status === 'error' ? '$(error)' : '$(circle-outline)'} ${s.title}`,
        description: `${NAME[s.agent]} · ${this.projectName(s)}`,
        detail: `${ago(s.lastEventAt)} · ${t('tokens', { count: fmtTok(s.tokens.input + s.tokens.output) })}${s.model ? ` · ${s.model}` : ''}`,
        sessionId: s.id,
      });
    }
    items.push({ label: '', kind: vscode.QuickPickItemKind.Separator });
    items.push({ label: `$(dashboard) ${t('openDashboard')}`, cmd: 'aiAgentHub.openDashboard' });
    const pick = await vscode.window.showQuickPick(items, { title: t('quickView'), matchOnDescription: true, matchOnDetail: true, placeHolder: t('chooseSession') });
    if (pick?.sessionId) void vscode.commands.executeCommand('aiAgentHub.openSession', pick.sessionId);
    else if (pick?.cmd) void vscode.commands.executeCommand(pick.cmd);
  }

  dispose() { this.item.dispose(); }
}

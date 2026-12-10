import * as vscode from 'vscode';
import { Store } from '../core/store';
import { AgentKind, Quota, Session, Snapshot } from '../types';
import { ago } from './treeProvider';

const NAME: Record<AgentKind, string> = { claude: 'Claude', codex: 'Codex', gemini: 'Gemini', chatgpt: 'ChatGPT' };
const ICON: Record<AgentKind, string> = { claude: '$(sparkle)', codex: '$(hubot)', gemini: '$(star-full)', chatgpt: '$(comment-discussion)' };

export function fmtTok(n: number): string {
  if (n >= 1e9) return (n / 1e9).toFixed(1) + 'B';
  if (n >= 1e6) return (n / 1e6).toFixed(1) + 'M';
  if (n >= 1e3) return (n / 1e3).toFixed(0) + 'K';
  return String(n);
}
function bar(pct: number, width = 12): string {
  const f = Math.round(Math.min(100, Math.max(0, pct)) / 100 * width);
  return '█'.repeat(f) + '░'.repeat(width - f);
}
function until(ms?: number): string {
  if (!ms) return '';
  const m = Math.max(0, Math.round((ms - Date.now()) / 60000));
  if (m < 60) return `reset sau ${m}p`;
  if (m < 1440) return `reset sau ${Math.floor(m / 60)}h${String(m % 60).padStart(2, '0')}`;
  return `reset sau ${Math.floor(m / 1440)} ngày`;
}
function quotaShort(q: Quota): string {
  const w = q.windows[0];
  if (!w) return '';
  if (w.usedPercent != null) return `${NAME[q.agent]} ${Math.round(w.usedPercent)}%`;
  return `${NAME[q.agent]} ${fmtTok(w.tokens ?? 0)}`;
}
function quotaLine(q: Quota, w: Quota['windows'][number]): string {
  if (w.usedPercent != null) return `\`${bar(w.usedPercent)}\` **${w.usedPercent.toFixed(0)}%** · ${w.label} · ${until(w.resetsAt)}`;
  return `${fmtTok(w.tokens ?? 0)} tokens · ${w.label} (ước tính)`;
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

    const md = new vscode.MarkdownString(undefined, true);
    md.isTrusted = true; md.supportThemeIcons = true;
    md.appendMarkdown(`**$(hubot) AI Agent Hub** — ${running} đang chạy · ${waiting} chờ bạn · ${snap.stats.sessionsToday} session hôm nay\n\n`);
    md.appendMarkdown(`---\n\n**Quota**\n\n`);
    for (const q of snap.quotas) {
      md.appendMarkdown(`${ICON[q.agent]} **${NAME[q.agent]}**${q.plan ? ` · ${q.plan}` : ''}${q.source === 'estimated' ? ' · _ước tính_' : ''}\n\n`);
      for (const w of q.windows) md.appendMarkdown(`&nbsp;&nbsp;${quotaLine(q, w)}\n\n`);
    }
    const live = snap.sessions.filter(s => s.status === 'running' || s.status === 'waiting').slice(0, 6);
    if (live.length) {
      md.appendMarkdown(`---\n\n**Đang hoạt động**\n\n`);
      for (const s of live) md.appendMarkdown(`${s.status === 'running' ? '$(sync~spin)' : '$(bell-dot)'} ${NAME[s.agent]} · ${this.projectName(s)} — ${s.title.slice(0, 50)} _(${ago(s.lastEventAt)})_\n\n`);
    }
    md.appendMarkdown(`---\n\n[$(layout-panel) Xem nhanh](command:aiAgentHub.togglePanel) · [$(dashboard) Mở Dashboard](command:aiAgentHub.openDashboard) · [$(list-flat) Danh sách](command:aiAgentHub.quickView) · [$(refresh) Rescan](command:aiAgentHub.refresh)`);
    this.item.tooltip = md;
  }

  private projectName(s: Session) { return this.store.projects.get(s.projectId)?.name ?? '?'; }

  /** Quick pick: quota + live sessions + recent; choose to open. */
  async quickView() {
    const snap = this.store.snapshot();
    type Item = vscode.QuickPickItem & { sessionId?: string; cmd?: string };
    const items: Item[] = [];
    items.push({ label: 'Quota', kind: vscode.QuickPickItemKind.Separator });
    for (const q of snap.quotas) for (const w of q.windows) {
      items.push({
        label: `${ICON[q.agent]} ${NAME[q.agent]} · ${w.label}`,
        description: w.usedPercent != null ? `${bar(w.usedPercent, 16)} ${w.usedPercent.toFixed(0)}%` : `${fmtTok(w.tokens ?? 0)} tokens (ước tính)`,
        detail: [q.plan && `gói ${q.plan}`, until(w.resetsAt), w.usedPercent != null && w.tokens ? `${fmtTok(w.tokens)} tokens ghi nhận` : '', q.note].filter(Boolean).join(' · ') || undefined,
      });
    }
    const groups: [string, Session[]][] = [
      ['Chờ bạn', snap.sessions.filter(s => s.status === 'waiting')],
      ['Đang chạy', snap.sessions.filter(s => s.status === 'running')],
      ['Gần đây', snap.sessions.filter(s => s.status !== 'waiting' && s.status !== 'running').slice(0, 8)],
    ];
    for (const [name, list] of groups) {
      if (!list.length) continue;
      items.push({ label: name, kind: vscode.QuickPickItemKind.Separator });
      for (const s of list) items.push({
        label: `${s.status === 'running' ? '$(sync~spin)' : s.status === 'waiting' ? '$(bell-dot)' : s.status === 'error' ? '$(error)' : '$(circle-outline)'} ${s.title}`,
        description: `${NAME[s.agent]} · ${this.projectName(s)}`,
        detail: `${ago(s.lastEventAt)} trước · ${fmtTok(s.tokens.input + s.tokens.output)} tokens${s.model ? ` · ${s.model}` : ''}`,
        sessionId: s.id,
      });
    }
    items.push({ label: '', kind: vscode.QuickPickItemKind.Separator });
    items.push({ label: '$(dashboard) Mở Dashboard', cmd: 'aiAgentHub.openDashboard' });
    const pick = await vscode.window.showQuickPick(items, { title: 'AI Agent Hub — xem nhanh', matchOnDescription: true, matchOnDetail: true, placeHolder: 'Chọn session để mở chi tiết' });
    if (pick?.sessionId) void vscode.commands.executeCommand('aiAgentHub.openSession', pick.sessionId);
    else if (pick?.cmd) void vscode.commands.executeCommand(pick.cmd);
  }

  dispose() { this.item.dispose(); }
}

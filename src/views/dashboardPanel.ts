import { localizedSnapshot } from './localizedQuota';
import { t } from '../i18n';
import * as vscode from 'vscode';
import * as fs from 'fs';
import { Store } from '../core/store';
import { CodexAccountRotation, codexSessionHome } from '../core/codexAccounts';
import { FromWebview, ToWebview } from '../types';
import { webviewHtml } from './webviewHtml';

export class DashboardPanel {
  static current: DashboardPanel | undefined;
  private disposables: vscode.Disposable[] = [];

  static show(ctx: vscode.ExtensionContext, store: Store, rotation: CodexAccountRotation, focusSessionId?: string) {
    if (DashboardPanel.current) { DashboardPanel.current.panel.reveal(); if (focusSessionId) DashboardPanel.current.focus(focusSessionId); return; }
    const panel = vscode.window.createWebviewPanel('aiAgentHub.dashboard', 'AI Agent Hub', vscode.ViewColumn.One, {
      enableScripts: true, retainContextWhenHidden: true,
      localResourceRoots: [vscode.Uri.joinPath(ctx.extensionUri, 'webview-ui', 'dist')],
    });
    panel.iconPath = new vscode.ThemeIcon('hubot');
    DashboardPanel.current = new DashboardPanel(panel, ctx, store, rotation);
    if (focusSessionId) DashboardPanel.current.focus(focusSessionId);
  }

  private constructor(private panel: vscode.WebviewPanel, private ctx: vscode.ExtensionContext, private store: Store, private rotation: CodexAccountRotation) {
    panel.webview.html = this.html();
    panel.onDidDispose(() => this.dispose(), null, this.disposables);
    panel.webview.onDidReceiveMessage((m: FromWebview) => this.onMessage(m), null, this.disposables);
    store.onChange(() => { if (DashboardPanel.current === this) this.pushSnapshot(); });
    const timer = setInterval(() => {
      if (!panel.visible) return;
      const accounts = this.accountSummaries();
      if (JSON.stringify(accounts) !== this.lastAccounts) this.pushSnapshot(accounts);
    }, 2000);
    this.disposables.push({ dispose: () => clearInterval(timer) });
  }

  private pendingFocus: string | undefined;
  focus(sessionId: string) { this.pendingFocus = sessionId; this.post({ type: 'sessionEvents', sessionId, events: this.store.events.get(sessionId) ?? [] }); }

  private post(m: ToWebview) { if (DashboardPanel.current === this) void this.panel.webview.postMessage(m); }
  private lastAccounts = '';
  private accountSummaries() {
    try {
      return this.rotation.accounts().flatMap(account => account?.signedIn ? [account] : []);
    } catch {
      return [];
    }
  }
  private pushSnapshot(accounts = this.accountSummaries()) {
    if (DashboardPanel.current !== this) return;
    this.lastAccounts = JSON.stringify(accounts);
    this.post({ type: 'snapshot', data: localizedSnapshot({ ...this.store.snapshot(), codexAccounts: accounts }) });
  }

  private async onMessage(m: FromWebview) {
    switch (m.type) {
      case 'ready': this.pushSnapshot(); if (this.pendingFocus) this.focus(this.pendingFocus); break;
      case 'openCodexAccounts': void vscode.commands.executeCommand('aiAgentHub.codexAccounts'); break;
      case 'switchCodexAccount':
        if (m.accountId === undefined || typeof m.accountId === 'string') await this.rotation.switchAccount(m.accountId);
        this.pushSnapshot();
        break;
      case 'refresh': void vscode.commands.executeCommand('aiAgentHub.refresh'); break;
      case 'getSessionEvents': this.post({ type: 'sessionEvents', sessionId: m.sessionId, events: this.store.events.get(m.sessionId) ?? [] }); break;
      case 'openFile': {
        try {
          const doc = await vscode.workspace.openTextDocument(vscode.Uri.file(m.path));
          const ed = await vscode.window.showTextDocument(doc, { preview: true, viewColumn: vscode.ViewColumn.Beside });
          if (m.line) { const p = new vscode.Position(Math.max(0, m.line - 1), 0); ed.selection = new vscode.Selection(p, p); ed.revealRange(new vscode.Range(p, p)); }
        } catch { void vscode.window.showWarningMessage(t('openFailed', { path: m.path })); }
        break;
      }
      case 'previewMarkdown': {
        try {
          const text = await fs.promises.readFile(m.path, 'utf8');
          const html = await vscode.commands.executeCommand<string>('markdown.api.render', text.slice(0, 400_000));
          this.post({ type: 'markdown', path: m.path, html: html ?? '' });
        } catch { this.post({ type: 'markdown', path: m.path, html: `<p><em>${t('readFailed')}</em></p>` }); }
        break;
      }
      case 'resume': {
        const s = this.store.sessions.get(m.sessionId);
        if (!s?.resumeCommand) { void vscode.window.showInformationMessage(t('resumeUnsupported')); break; }
        const p = this.store.projects.get(s.projectId);
        const cwd = p && !p.id.startsWith('unknown:') && fs.existsSync(p.path) ? p.path : undefined;
        const name = `${s.agent}: ${s.title.slice(0, 30)}`;
        const home = s.agent === 'codex' ? codexSessionHome(this.ctx, s.sourceFile) : undefined;
        if (home) {
          if (/^[a-f0-9]{8}-(?:[a-f0-9]{4}-){3}[a-f0-9]{12}$/i.test(s.nativeId)) {
            this.rotation.open(home, name, `codex resume ${s.nativeId}`, cwd);
          } else {
            void vscode.window.showInformationMessage(t('resumeUnsupported'));
          }
          break;
        }
        const term = vscode.window.createTerminal({ name, cwd });
        term.show(); term.sendText(s.resumeCommand);
        break;
      }
      case 'openDashboard': if (m.sessionId) this.focus(m.sessionId); break;
      case 'openSessionSource': {
        const s = this.store.sessions.get(m.sessionId);
        if (s) void vscode.window.showTextDocument(vscode.Uri.file(s.sourceFile), { preview: true });
        break;
      }
    }
  }

  reload() { this.panel.webview.html = this.html(); }

  private html(): string { return webviewHtml(this.panel.webview, this.ctx.extensionUri, 'dashboard'); }

  dispose() { DashboardPanel.current = undefined; this.panel.dispose(); this.disposables.forEach(d => d.dispose()); }
}

import * as vscode from 'vscode';
import * as fs from 'fs';
import * as path from 'path';
import { Store } from '../core/store';
import { FromWebview, ToWebview } from '../types';

export class DashboardPanel {
  static current: DashboardPanel | undefined;
  private disposables: vscode.Disposable[] = [];

  static show(ctx: vscode.ExtensionContext, store: Store, focusSessionId?: string) {
    if (DashboardPanel.current) { DashboardPanel.current.panel.reveal(); if (focusSessionId) DashboardPanel.current.focus(focusSessionId); return; }
    const panel = vscode.window.createWebviewPanel('aiAgentHub.dashboard', 'AI Agent Hub', vscode.ViewColumn.One, {
      enableScripts: true, retainContextWhenHidden: true,
      localResourceRoots: [vscode.Uri.joinPath(ctx.extensionUri, 'webview-ui', 'dist')],
    });
    panel.iconPath = new vscode.ThemeIcon('hubot');
    DashboardPanel.current = new DashboardPanel(panel, ctx, store);
    if (focusSessionId) DashboardPanel.current.focus(focusSessionId);
  }

  private constructor(private panel: vscode.WebviewPanel, private ctx: vscode.ExtensionContext, private store: Store) {
    panel.webview.html = this.html();
    panel.onDidDispose(() => this.dispose(), null, this.disposables);
    panel.webview.onDidReceiveMessage((m: FromWebview) => this.onMessage(m), null, this.disposables);
    store.onChange(() => this.pushSnapshot());
  }

  private pendingFocus: string | undefined;
  focus(sessionId: string) { this.pendingFocus = sessionId; this.post({ type: 'sessionEvents', sessionId, events: this.store.events.get(sessionId) ?? [] }); }

  private post(m: ToWebview) { if (DashboardPanel.current === this) void this.panel.webview.postMessage(m); }
  private pushSnapshot() { this.post({ type: 'snapshot', data: this.store.snapshot() }); }

  private async onMessage(m: FromWebview) {
    switch (m.type) {
      case 'ready': this.pushSnapshot(); if (this.pendingFocus) this.focus(this.pendingFocus); break;
      case 'refresh': void vscode.commands.executeCommand('aiAgentHub.refresh'); break;
      case 'getSessionEvents': this.post({ type: 'sessionEvents', sessionId: m.sessionId, events: this.store.events.get(m.sessionId) ?? [] }); break;
      case 'openFile': {
        try {
          const doc = await vscode.workspace.openTextDocument(vscode.Uri.file(m.path));
          const ed = await vscode.window.showTextDocument(doc, { preview: true, viewColumn: vscode.ViewColumn.Beside });
          if (m.line) { const p = new vscode.Position(Math.max(0, m.line - 1), 0); ed.selection = new vscode.Selection(p, p); ed.revealRange(new vscode.Range(p, p)); }
        } catch { void vscode.window.showWarningMessage(`Không mở được file: ${m.path}`); }
        break;
      }
      case 'previewMarkdown': {
        try {
          const text = await fs.promises.readFile(m.path, 'utf8');
          const html = await vscode.commands.executeCommand<string>('markdown.api.render', text.slice(0, 400_000));
          this.post({ type: 'markdown', path: m.path, html: html ?? '' });
        } catch { this.post({ type: 'markdown', path: m.path, html: '<p><em>Không đọc được file.</em></p>' }); }
        break;
      }
      case 'resume': {
        const s = this.store.sessions.get(m.sessionId);
        if (!s?.resumeCommand) { void vscode.window.showInformationMessage('Session này không hỗ trợ resume.'); break; }
        const p = this.store.projects.get(s.projectId);
        const cwd = p && !p.id.startsWith('unknown:') && fs.existsSync(p.path) ? p.path : undefined;
        const term = vscode.window.createTerminal({ name: `${s.agent}: ${s.title.slice(0, 30)}`, cwd });
        term.show(); term.sendText(s.resumeCommand);
        break;
      }
      case 'openSessionSource': {
        const s = this.store.sessions.get(m.sessionId);
        if (s) void vscode.window.showTextDocument(vscode.Uri.file(s.sourceFile), { preview: true });
        break;
      }
    }
  }

  private html(): string {
    const dist = vscode.Uri.joinPath(this.ctx.extensionUri, 'webview-ui', 'dist');
    const indexPath = path.join(dist.fsPath, 'index.html');
    if (!fs.existsSync(indexPath)) return `<html><body style="font-family:sans-serif;padding:24px">Webview chưa build. Chạy <code>npm run build:ui</code>.</body></html>`;
    const w = this.panel.webview;
    const nonce = Math.random().toString(36).slice(2) + Math.random().toString(36).slice(2);
    let html = fs.readFileSync(indexPath, 'utf8');
    html = html.replace(/(src|href)="\.?\/?(assets\/[^"]+)"/g, (_m, attr, rel) => `${attr}="${w.asWebviewUri(vscode.Uri.joinPath(dist, rel))}"`);
    html = html.replace(/<script /g, `<script nonce="${nonce}" `);
    const csp = `default-src 'none'; img-src ${w.cspSource} data: https:; style-src ${w.cspSource} 'unsafe-inline'; font-src ${w.cspSource} data:; script-src 'nonce-${nonce}';`;
    return html.replace('<head>', `<head><meta http-equiv="Content-Security-Policy" content="${csp}">`);
  }

  dispose() { DashboardPanel.current = undefined; this.panel.dispose(); this.disposables.forEach(d => d.dispose()); }
}

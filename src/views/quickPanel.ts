import { localizedSnapshot } from './localizedQuota';
import * as vscode from 'vscode';
import { Store } from '../core/store';
import { FromWebview, ToWebview } from '../types';
import { webviewHtml } from './webviewHtml';

/** Compact quota + live-session view in the bottom panel; opened from the status bar. */
export class QuickPanelProvider implements vscode.WebviewViewProvider {
  static readonly viewId = 'aiAgentHub.quick';
  private view?: vscode.WebviewView;

  constructor(private ctx: vscode.ExtensionContext, private store: Store) {
    store.onChange(() => this.push());
  }

  resolveWebviewView(view: vscode.WebviewView) {
    this.view = view;
    view.webview.options = { enableScripts: true, localResourceRoots: [vscode.Uri.joinPath(this.ctx.extensionUri, 'webview-ui', 'dist')] };
    this.reload();
    view.webview.onDidReceiveMessage((m: FromWebview) => {
      if (m.type === 'ready') this.push();
      else if (m.type === 'refresh') void vscode.commands.executeCommand('aiAgentHub.refresh');
      else if (m.type === 'openDashboard') void vscode.commands.executeCommand(m.sessionId ? 'aiAgentHub.openSession' : 'aiAgentHub.openDashboard', m.sessionId);
    });
    view.onDidChangeVisibility(() => { if (view.visible) this.push(); });
    view.onDidDispose(() => { this.view = undefined; });
  }

  reload() {
    if (this.view) this.view.webview.html = webviewHtml(this.view.webview, this.ctx.extensionUri, 'quick');
  }

  get visible() { return !!this.view?.visible; }

  private push() {
    if (!this.view?.visible) return;
    const m: ToWebview = { type: 'snapshot', data: localizedSnapshot(this.store.snapshot()) };
    void this.view.webview.postMessage(m);
  }
}

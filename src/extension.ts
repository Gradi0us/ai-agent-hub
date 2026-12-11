import { t } from './i18n';
import * as vscode from 'vscode';
import * as fs from 'fs';
import { createAdapters } from './adapters';
import { CodexAdapter } from './adapters/codex';
import { AgentAdapter } from './adapters/base';
import { parseChatGPTExport } from './adapters/chatgptExport';
import { scanProjectMarkdown } from './core/mdScanner';
import { Store } from './core/store';
import { AgentWatcher } from './core/watcher';
import { ClaudeQuotaBridge } from './core/claudeQuota';
import { CodexAccountRotation, codexAccountHomes } from './core/codexAccounts';
import { showCodexAccounts } from './views/codexAccountsPanel';
import { DashboardPanel } from './views/dashboardPanel';
import { SessionTreeProvider } from './views/treeProvider';
import { QuickPanelProvider } from './views/quickPanel';
import { HubStatusBar } from './views/statusBar';

const CHATGPT: AgentAdapter = { kind: 'chatgpt', mode: 'json', roots: () => [], match: () => false, parse: () => null };

export async function activate(ctx: vscode.ExtensionContext) {
  const out = vscode.window.createOutputChannel('AI Agent Hub');
  const cfg = () => vscode.workspace.getConfiguration('aiAgentHub');
  const store = new Store(cfg().get<number>('runningWindowSec', 90) * 1000);
  const codexRotation = new CodexAccountRotation(ctx);
  const makeWatcher = () => new AgentWatcher([
    ...createAdapters({
      claudeDir: cfg().get('claudeDir'), codexDir: cfg().get('codexDir'), geminiDir: cfg().get('geminiDir'),
    }),
    ...codexAccountHomes(ctx).map(home => new CodexAdapter(home)),
  ], store, cfg().get<number>('lookbackDays', 14), m => out.appendLine(m));
  let watcher = makeWatcher();

  // Status bar (right side) + quick view
  const bar = new HubStatusBar(store);
  const waitingSeen = new Set<string>();
  store.onChange(() => {
    const snap = store.snapshot();
    bar.update(snap);
    for (const s of snap.sessions) {
      if (s.status === 'waiting' && !waitingSeen.has(s.id) && Date.now() - s.lastEventAt < 5 * 60_000) {
        waitingSeen.add(s.id);
        void vscode.window.showInformationMessage(t('waitingNotice', { agent: s.agent, title: s.title.slice(0, 60) }), t('open')).then(c => { if (c) DashboardPanel.show(ctx, store, codexRotation, s.id); });
      } else if (s.status !== 'waiting') waitingSeen.delete(s.id);
    }
  });

  // Markdown task scan per known project (throttled)
  const mdScanned = new Map<string, number>();
  const scanMd = async () => {
    for (const p of store.projects.values()) {
      if (p.id.startsWith('unknown:') || !fs.existsSync(p.path)) continue;
      if (Date.now() - (mdScanned.get(p.id) ?? 0) < 60_000) continue;
      mdScanned.set(p.id, Date.now());
      try { store.setMarkdownTasks(p.id, await scanProjectMarkdown(p.path, p.id)); } catch (e) { out.appendLine(`md scan ${p.path}: ${e}`); }
    }
  };
  const mdTimer = setInterval(() => void scanMd(), 60_000);

  const claudeBridge = new ClaudeQuotaBridge(ctx, store, m => out.appendLine(m));
  claudeBridge.start();
  const tree = new SessionTreeProvider(store);
  const quick = new QuickPanelProvider(ctx, store);
  ctx.subscriptions.push(
    out, bar, codexRotation, { dispose: () => claudeBridge.dispose() },
    vscode.workspace.onDidChangeConfiguration(e => {
      if (!e.affectsConfiguration('aiAgentHub.language')) return;
      bar.update(store.snapshot());
      tree.refresh();
      DashboardPanel.current?.reload();
      quick.reload();
    }),
    vscode.window.registerTreeDataProvider('aiAgentHub.sessions', tree),
    vscode.window.registerWebviewViewProvider(QuickPanelProvider.viewId, quick, { webviewOptions: { retainContextWhenHidden: true } }),
    vscode.commands.registerCommand('aiAgentHub.quickView', () => bar.quickView()),
    vscode.commands.registerCommand('aiAgentHub.togglePanel', () => quick.visible
      ? vscode.commands.executeCommand('workbench.action.closePanel')
      : vscode.commands.executeCommand(`${QuickPanelProvider.viewId}.focus`)),
    vscode.commands.registerCommand('aiAgentHub.openDashboard', () => DashboardPanel.show(ctx, store, codexRotation)),
    vscode.commands.registerCommand('aiAgentHub.openSession', (id: string) => DashboardPanel.show(ctx, store, codexRotation, id)),
    vscode.commands.registerCommand('aiAgentHub.codexAccounts', () =>
      showCodexAccounts(ctx, codexRotation, home => watcher.addAdapter(new CodexAdapter(home)))),
    vscode.commands.registerCommand('aiAgentHub.switchCodexAccount', () => codexRotation.switchAccount()),
    vscode.commands.registerCommand('aiAgentHub.refresh', async () => {
      watcher.dispose(); watcher = makeWatcher(); mdScanned.clear();
      await vscode.window.withProgress({ location: vscode.ProgressLocation.Window, title: t('scanning') }, () => watcher.start());
      void scanMd();
    }),
    vscode.commands.registerCommand('aiAgentHub.importChatGPT', async () => {
      const pick = await vscode.window.showOpenDialog({ canSelectMany: false, filters: { JSON: ['json'] }, title: t('chooseExport') });
      if (!pick?.[0]) return;
      const text = await fs.promises.readFile(pick[0].fsPath, 'utf8');
      const results = parseChatGPTExport(text);
      for (const r of results) store.apply(CHATGPT, pick[0].fsPath, r, r.startedAt ?? Date.now());
      void vscode.window.showInformationMessage(t('imported', { count: results.length }));
    }),
    { dispose: () => { watcher.dispose(); clearInterval(mdTimer); } },
  );

  const t0 = Date.now();
  await watcher.start();
  out.appendLine(`Initial scan: ${store.sessions.size} sessions, ${store.projects.size} projects in ${Date.now() - t0}ms`);
  void scanMd();
}

export function deactivate() {}

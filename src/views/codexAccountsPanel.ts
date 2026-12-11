import { randomBytes } from 'crypto';
import * as vscode from 'vscode';
import { CodexAccountRotation, runCodexSlot } from '../core/codexAccounts';
import { localizedQuota } from './localizedQuota';
import { getLang, t } from '../i18n';

let current: vscode.WebviewPanel | undefined;

export function showCodexAccounts(
  ctx: vscode.ExtensionContext, rotation: CodexAccountRotation, watch: (home: string) => void,
) {
  if (current) {
    current.reveal();
    return;
  }
  const panel = vscode.window.createWebviewPanel('aiAgentHub.codexAccounts', 'Codex CLI Accounts', vscode.ViewColumn.One, {
    enableScripts: true, localResourceRoots: [],
  });
  current = panel;
  const busy = new Set<number>();
  let previous = '';
  const refresh = (force = false) => {
    try {
      const slots = rotation.accounts().map(profile => profile ? {
        ...profile, quota: profile.quota && localizedQuota(profile.quota),
      } : null);
      const state = { slots, busy: [...busy] };
      const serialized = JSON.stringify(state);
      if (force || serialized !== previous) {
        previous = serialized;
        void panel.webview.postMessage(state);
      }
    } catch (error) {
      const message = t('codexAccountError', { error: String(error) });
      if (force || previous !== message) {
        previous = message;
        void panel.webview.postMessage({ error: message });
      }
    }
  };
  const receiver = panel.webview.onDidReceiveMessage(async message => {
    if (message?.action === 'ready') {
      refresh(true);
      return;
    }
    if (message?.action === 'switch') {
      if (message.accountId === undefined || typeof message.accountId === 'string') {
        await rotation.switchAccount(message.accountId);
      }
      refresh(true);
      return;
    }
    if (message?.action === 'settings') {
      await vscode.commands.executeCommand('workbench.action.openSettings', 'aiAgentHub.codexRotation');
      return;
    }
    const { index, action } = message ?? {};
    if (!Number.isInteger(index) || index < 0 || index > 5 || busy.has(index) ||
        !['login', 'open', 'logout', 'remove'].includes(action)) return;
    busy.add(index);
    refresh();
    try {
      await runCodexSlot(ctx, rotation, watch, index, action);
    } catch (error) {
      void vscode.window.showErrorMessage(t('codexAccountError', { error: String(error) }));
    } finally {
      busy.delete(index);
      refresh(true);
    }
  });
  const timer = setInterval(() => refresh(), 1000);
  panel.onDidDispose(() => {
    current = undefined;
    clearInterval(timer);
    receiver.dispose();
  });
  panel.webview.html = accountHtml();
}

function accountHtml() {
  const vi = getLang() === 'vi';
  const copy = {
    login: vi ? 'Đăng nhập trên web' : 'Sign in on the web',
    switchAccount: t('codexQuickSwitch'),
    useAccount: vi ? 'Dùng tài khoản này' : 'Use this account',
    settings: t('codexRotationSettings'),
    retry: vi ? 'Mở lại đăng nhập' : 'Restart sign-in',
    open: t('codexOpen'), logout: t('codexLogout'), remove: t('codexRemove'),
    signedIn: t('codexSignedIn'), signedOut: t('codexSignedOut'),
    defaultAccount: t('codexDefaultAccount'),
    activeAccount: t('codexActiveAccount'),
    checking: vi ? 'Đang kiểm tra quota…' : 'Checking quota…',
    unavailable: vi ? 'Chưa lấy được quota' : 'Quota unavailable',
    used: vi ? 'đã dùng' : 'used',
    resets: vi ? 'Đặt lại' : 'Resets',
    empty: vi ? 'Ô trống' : 'Empty slot',
    slot: vi ? 'Tài khoản' : 'Account',
    wait: vi ? 'Đang tải tài khoản…' : 'Loading accounts…',
    help: vi ? 'Chọn Tiếp tục với Google trên trang đăng nhập ChatGPT.' : 'Choose Continue with Google on the ChatGPT sign-in page.',
  };
  const nonce = randomBytes(18).toString('base64');
  return `<!doctype html>
<html lang="${vi ? 'vi' : 'en'}">
<head>
<meta charset="UTF-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<meta http-equiv="Content-Security-Policy" content="default-src 'none'; style-src 'nonce-${nonce}'; script-src 'nonce-${nonce}'">
<title>Codex CLI Accounts</title>
<style nonce="${nonce}">
  body { color: var(--vscode-foreground); background: var(--vscode-editor-background); font-family: var(--vscode-font-family); }
  main { max-width: 960px; margin: 40px auto; padding: 0 20px; }
  h1 { margin-bottom: 8px; font-size: 26px; font-weight: 600; }
  p { color: var(--vscode-descriptionForeground); }
  #slots { display: grid; grid-template-columns: repeat(auto-fit, minmax(min(100%, 250px), 1fr)); gap: 12px; margin-top: 24px; }
  article { display: flex; flex-direction: column; gap: 10px; min-height: 120px; padding: 16px; border: 1px solid var(--vscode-widget-border, var(--vscode-panel-border)); border-radius: 8px; }
  progress { display: block; width: 100%; margin: 3px 0 6px; accent-color: var(--vscode-progressBar-background); }
  h2 { margin: 0; font-size: 15px; overflow-wrap: anywhere; }
  small { color: var(--vscode-descriptionForeground); }
  .actions { display: flex; flex-wrap: wrap; gap: 6px; margin-top: auto; }
  .toolbar { display: flex; flex-wrap: wrap; gap: 8px; margin-top: 16px; }
  button { font: inherit; cursor: pointer; padding: 6px 10px; border: 1px solid transparent; border-radius: 4px; color: var(--vscode-button-secondaryForeground); background: var(--vscode-button-secondaryBackground); }
  button:hover { background: var(--vscode-button-secondaryHoverBackground); }
  button.primary { color: var(--vscode-button-foreground); background: var(--vscode-button-background); }
  button.primary:hover { background: var(--vscode-button-hoverBackground); }
  button:focus-visible { outline: 2px solid var(--vscode-focusBorder); }
  button:disabled { opacity: .55; cursor: wait; }
</style>
</head>
<body><main><h1>Codex CLI Accounts</h1><p>${copy.help}</p>
<div class="toolbar"><button id="switch" class="primary">${copy.switchAccount}</button><button id="settings">${copy.settings}</button></div>
<div id="slots" aria-live="polite">${copy.wait}</div></main>
<script nonce="${nonce}">
  const vscode = acquireVsCodeApi();
  const copy = ${JSON.stringify(copy)};
  const slots = document.getElementById('slots');
  for (const action of ['switch', 'settings']) {
    document.getElementById(action).addEventListener('click', () => vscode.postMessage({ action }));
  }
  window.addEventListener('message', ({ data }) => {
    if (data.error) { slots.textContent = data.error; return; }
    const focused = document.activeElement?.dataset;
    const cards = data.slots.map((profile, index) => {
      const card = document.createElement('article');
      const label = document.createElement('small');
      label.textContent = profile?.isDefault ? copy.defaultAccount : copy.slot + ' ' + (index + 1);
      const name = document.createElement('h2');
      name.textContent = profile?.title ?? copy.empty;
      const status = document.createElement('small');
      status.textContent = profile ? (profile.isActive ? copy.activeAccount + ' · ' + copy.signedIn
        : profile.signedIn ? copy.signedIn : copy.signedOut) : '';
      const actions = document.createElement('div');
      actions.className = 'actions';
      function add(action, text, primary = false) {
        const button = document.createElement('button');
        button.textContent = text;
        button.className = primary ? 'primary' : '';
        button.dataset.slot = index;
        button.dataset.action = action;
        button.disabled = data.busy.includes(index);
        button.addEventListener('click', () => {
          for (const item of actions.children) item.disabled = true;
          vscode.postMessage(action === 'switch' ? { action, accountId: profile.accountId } : { index, action });
        });
        actions.append(button);
      }
      if (profile?.signedIn) {
        if (!profile.isActive) add('switch', copy.useAccount, true);
        add('open', copy.open, true);
        if (!profile.isDefault) add('logout', copy.logout);
      } else {
        add('login', profile ? copy.retry : copy.login, true);
        if (profile) add('remove', copy.remove);
      }
      card.append(label, name);
      if (profile) card.append(status);
      if (profile?.signedIn) {
        const quota = document.createElement('div');
        if (!profile.quota) {
          quota.textContent = profile.checking ? copy.checking : copy.unavailable;
        } else {
          for (const window of profile.quota.windows) {
            const row = document.createElement('div');
            const pct = Math.round(Math.max(0, Math.min(100, window.usedPercent)));
            const label = document.createElement('small');
            label.textContent = window.label + ' ? ' + pct + '% ' + copy.used;
            if (window.resetsAt) label.title = copy.resets + ' ' + new Date(window.resetsAt).toLocaleString();
            const meter = document.createElement('progress');
            meter.max = 100;
            meter.value = pct;
            meter.setAttribute('aria-label', label.textContent);
            row.append(label, meter);
            quota.append(row);
          }
        }
        card.append(quota);
      }
      card.append(actions);
      return card;
    });
    slots.replaceChildren(...cards);
    if (focused?.slot !== undefined) {
      const buttons = cards[Number(focused.slot)]?.querySelectorAll('button:not(:disabled)');
      const button = [...(buttons ?? [])].find(item => item.dataset.action === focused.action) ?? buttons?.[0];
      button?.focus();
    }
  });
  vscode.postMessage({ action: 'ready' });
</script></body></html>`;
}

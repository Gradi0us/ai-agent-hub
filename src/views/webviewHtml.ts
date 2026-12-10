import { getLang, t } from '../i18n';
import * as vscode from 'vscode';
import * as fs from 'fs';
import * as path from 'path';

/** Load the built webview-ui bundle; `view` selects dashboard or compact quick view. */
export function webviewHtml(w: vscode.Webview, extUri: vscode.Uri, view: 'dashboard' | 'quick'): string {
  const dist = vscode.Uri.joinPath(extUri, 'webview-ui', 'dist');
  const indexPath = path.join(dist.fsPath, 'index.html');
    const lang = getLang();
  const bodyAttrs = `data-view="${view}" data-lang="${lang}"`;
  if (!fs.existsSync(indexPath)) {
    return `<html lang="${lang}"><body ${bodyAttrs} style="font-family:sans-serif;padding:24px">${t('buildWebview', { command: '<code>npm run build:ui</code>' })}</body></html>`;
  }
  const nonce = Math.random().toString(36).slice(2) + Math.random().toString(36).slice(2);
  let html = fs.readFileSync(indexPath, 'utf8');
  html = html.replace(/(src|href)="\.?\/?(assets\/[^"]+)"/g, (_m, attr, rel) => `${attr}="${w.asWebviewUri(vscode.Uri.joinPath(dist, rel))}"`);
  html = html.replace(/<script /g, `<script nonce="${nonce}" `);
  html = html.replace(/<body([^>]*)>/, `<body$1 ${bodyAttrs}>`);
  html = html.replace(/<html lang="[^"]*">/, `<html lang="${lang}">`);
  const csp = `default-src 'none'; img-src ${w.cspSource} data: https:; style-src ${w.cspSource} 'unsafe-inline'; font-src ${w.cspSource} data:; script-src 'nonce-${nonce}';`;
  return html.replace('<head>', `<head><meta http-equiv="Content-Security-Policy" content="${csp}">`);
}

import * as fs from 'fs';
import * as os from 'os';
import * as path from 'path';
import * as vscode from 'vscode';
import { Quota, QuotaWindow } from '../types';
import { toMs } from '../adapters/base';
import { Store } from './store';

const SCRIPT_NAME = 'claude-statusline.js';

/** Installs Vigil's statusLine script into Claude Code settings (only when no statusLine is set) and reads its output. */
export class ClaudeQuotaBridge {
  private timer?: NodeJS.Timeout;
  private lastMtime = 0;
  private readonly dir = path.join(os.homedir(), '.vigil');
  private readonly settingsPath = path.join(os.homedir(), '.claude', 'settings.json');
  private readonly quotaPath = path.join(this.dir, 'claude-quota.json');
  private readonly scriptPath = path.join(this.dir, SCRIPT_NAME);

  constructor(private ctx: vscode.ExtensionContext, private store: Store, private log: (m: string) => void) {}

  start() {
    try { this.install(); } catch (e) { this.log(`claude statusLine install: ${e}`); }
    this.poll();
    this.timer = setInterval(() => this.poll(), 15_000);
  }

  dispose() { if (this.timer) clearInterval(this.timer); }

  /** Copy the script to a stable path (survives extension updates) and point Claude Code at it. */
  private install() {
    const src = path.join(this.ctx.extensionUri.fsPath, 'resources', SCRIPT_NAME);
    if (!fs.existsSync(src)) return;
    fs.mkdirSync(this.dir, { recursive: true });
    fs.copyFileSync(src, this.scriptPath);
    if (!fs.existsSync(this.settingsPath)) return;
    const text = fs.readFileSync(this.settingsPath, 'utf8');
    const settings = JSON.parse(text);
    const command = `node "${this.scriptPath}"`;
    const current: string | undefined = settings.statusLine?.command;
    if (current && !current.includes(SCRIPT_NAME)) { this.log('claude statusLine already set by user; Vigil not installed'); return; }
    if (current === command) return;
    const backup = this.settingsPath + '.vigil-backup';
    if (!fs.existsSync(backup)) fs.writeFileSync(backup, text);
    settings.statusLine = { type: 'command', command };
    fs.writeFileSync(this.settingsPath, JSON.stringify(settings, null, 2) + '\n');
    this.log('claude statusLine installed for Vigil quota');
  }

  private poll() {
    let stat: fs.Stats;
    try { stat = fs.statSync(this.quotaPath); } catch { return; }
    if (stat.mtimeMs === this.lastMtime) return;
    this.lastMtime = stat.mtimeMs;
    try {
      const data = JSON.parse(fs.readFileSync(this.quotaPath, 'utf8'));
      const q = toQuota(data);
      if (q) this.store.setOfficialQuota(q);
    } catch (e) { this.log(`claude quota read: ${e}`); }
  }
}

/** Map Claude's rate_limits block to the shared Quota shape. Field names come from Claude Code's statusLine JSON. */
export function toQuota(data: { updatedAt?: number; rate_limits?: Record<string, any> }): Quota | undefined {
  const rl = data.rate_limits;
  if (!rl) return undefined;
  const win = (x: any, label: string, minutes: number): QuotaWindow | undefined =>
    x && typeof x.used_percentage === 'number'
      ? { label, usedPercent: x.used_percentage, windowMinutes: minutes, resetsAt: toMs(x.resets_at) }
      : undefined;
  const windows = [win(rl.five_hour, '5h', 300), win(rl.seven_day, '7d', 10080)].filter(Boolean) as QuotaWindow[];
  if (!windows.length) return undefined;
  return { agent: 'claude', source: 'official', windows, updatedAt: data.updatedAt ?? Date.now(), note: 'quotaClaudeOfficial' };
}

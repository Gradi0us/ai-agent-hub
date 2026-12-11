import { createHash, randomBytes } from 'crypto';
import { existsSync, promises as fs, readdirSync, readFileSync } from 'fs';
import { homedir } from 'os';
import * as path from 'path';
import * as vscode from 'vscode';
import type { CodexAccountSummary } from '../types';
import { t } from '../i18n';
import { codexAccountEnv, queryCodexAccount, quotaRotationState } from './codexQuota';

const profileId = /^[a-f0-9]{64}$/;
const maxAccounts = 5;
const root = (ctx: vscode.ExtensionContext) => path.join(ctx.globalStorageUri.fsPath, 'codex-accounts');
const accountSlots = Array.from({ length: maxAccounts }, (_, i) => `account-${i + 1}`);

function accountHome(ctx: vscode.ExtensionContext, email: string) {
  return path.join(root(ctx), createHash('sha256').update(email.toLowerCase()).digest('hex'));
}

export function codexAccountHomes(ctx: vscode.ExtensionContext): string[] {
  return profileDirectories(ctx);
}

function profileDirectories(ctx: vscode.ExtensionContext) {
  const directory = root(ctx);
  try {
    return readdirSync(directory, { withFileTypes: true })
      .filter(entry => entry.isDirectory() && profileId.test(entry.name))
      .map(entry => path.join(directory, entry.name));
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === 'ENOENT') return [];
    throw error;
  }
}

export function readCodexSlots(ctx: vscode.ExtensionContext) {
  return accountSlots.map((slot, index) => {
    const file = path.join(root(ctx), slot);
    try {
      const saved = readFileSync(file, 'utf8').trim();
      if (!saved) return undefined;
      const id = saved.startsWith('profile:') ? saved.slice('profile:'.length) : undefined;
      if (id !== undefined && !profileId.test(id)) throw new Error('Invalid Codex profile ID');
      const home = id ? path.join(root(ctx), id) : accountHome(ctx, saved);
      const authFile = path.join(home, 'auth.json');
      const signedIn = existsSync(authFile);
      const email = readAccountEmail(authFile) ?? (id ? undefined : saved);
      return { file, home, title: email ?? `Codex ${index + 1}`, signedIn };
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code === 'ENOENT') return undefined;
      throw error;
    }
  });
}

function defaultCodexHome() {
  return path.resolve(process.env.CODEX_HOME || path.join(homedir(), '.codex'));
}

function defaultSlot(slots: ReturnType<typeof readCodexSlots>) {
  const index = slots.indexOf(undefined);
  return index < 0 ? slots.length : index;
}

function readAccountEmail(authFile: string): string | undefined {
  try {
    const token = JSON.parse(readFileSync(authFile, 'utf8')).tokens?.id_token;
    if (typeof token !== 'string') return;
    const claims = JSON.parse(Buffer.from(token.split('.')[1], 'base64url').toString('utf8'));
    if (typeof claims.email === 'string') return claims.email;
  } catch {
    // Credentials may be absent or replaced while Codex signs in.
  }
}

/** Make `targetHome`'s account the default for plain `codex` (~/.codex). Saves the current default into its own slot first. */
export async function promoteCodexAccount(ctx: vscode.ExtensionContext, targetHome: string): Promise<string> {
  const defaultHome = defaultCodexHome();
  const defaultFile = path.join(defaultHome, 'auth.json');
  const targetFile = path.join(targetHome, 'auth.json');
  const target = await fs.readFile(targetFile, 'utf8');
  const targetEmail = readAccountEmail(targetFile);
  let current: string | undefined;
  try { current = await fs.readFile(defaultFile, 'utf8'); } catch { current = undefined; }
  if (current !== undefined) {
    const currentEmail = readAccountEmail(defaultFile);
    if (currentEmail && targetEmail && currentEmail.toLowerCase() === targetEmail.toLowerCase()) return targetEmail;
    // Keep the outgoing account's latest tokens (Codex refreshes them in place) in its own profile.
    if (currentEmail) {
      const slots = readCodexSlots(ctx);
      const existing = slots.find(profile => profile && profile.signedIn && readAccountEmail(path.join(profile.home, 'auth.json'))?.toLowerCase() === currentEmail.toLowerCase());
      let home = existing?.home;
      if (!home) {
        const free = slots.indexOf(undefined);
        if (free < 0) throw new Error('No free Codex account slot to keep the current account');
        const id = createHash('sha256').update(currentEmail.toLowerCase()).digest('hex');
        home = path.join(root(ctx), id);
        await fs.mkdir(home, { recursive: true, mode: 0o700 });
        await fs.writeFile(path.join(home, 'config.toml'), 'cli_auth_credentials_store = "file"\n', { flag: 'w', mode: 0o600 });
        await fs.writeFile(path.join(root(ctx), accountSlots[free]), `profile:${id}`, { mode: 0o600 });
      }
      await fs.writeFile(path.join(home, 'auth.json'), current, { mode: 0o600 });
    }
    await fs.writeFile(path.join(defaultHome, 'auth.json.vigil-backup'), current, { mode: 0o600 });
  }
  const tmp = defaultFile + '.vigil-tmp';
  await fs.writeFile(tmp, target, { mode: 0o600 });
  await fs.rename(tmp, defaultFile);
  return targetEmail ?? 'Codex';
}

export async function runCodexSlot(
  ctx: vscode.ExtensionContext, rotation: CodexAccountRotation,
  watch: (home: string) => void, index: number, action: 'login' | 'open' | 'logout' | 'remove',
) {
  const slots = readCodexSlots(ctx);
  if (index === defaultSlot(slots) && rotation.defaultAccount()) {
    if (action === 'open') {
      rotation.open(defaultCodexHome(), 'Codex', 'codex', vscode.workspace.workspaceFolders?.[0]?.uri.fsPath);
    }
    return;
  }
  const slot = accountSlots[index];
  if (!slot) return;
  let profile = slots[index];
  if (!profile && action === 'login') {
    const id = randomBytes(32).toString('hex');
    const home = path.join(root(ctx), id);
    const file = path.join(root(ctx), slot);
    await fs.mkdir(path.join(home, 'sessions'), { recursive: true, mode: 0o700 });
    await fs.writeFile(path.join(home, 'config.toml'), 'cli_auth_credentials_store = "file"\n', { flag: 'wx', mode: 0o600 });
    await fs.writeFile(file, `profile:${id}`, { flag: 'wx', mode: 0o600 });
    profile = { file, home, title: `Codex ${index + 1}`, signedIn: false };
  }
  if (!profile) return;
  const { file, home, title, signedIn } = profile;
  const name = `Codex: ${title}`;
  if (action === 'remove') {
    if (signedIn) {
      void vscode.window.showWarningMessage(t('codexRemoveSignedIn'));
      return;
    }
    rotation.stop(home);
    await fs.unlink(file);
    return;
  }
  watch(home);
  if (action === 'open') {
    rotation.open(home, name, 'codex', vscode.workspace.workspaceFolders?.[0]?.uri.fsPath);
  } else {
    if (action === 'logout') rotation.stop(home);
    openCodexTerminal(home, name, action === 'login' ? 'codex login' : 'codex logout');
  }
}

export function codexSessionHome(ctx: vscode.ExtensionContext, file: string): string | undefined {
  const directory = root(ctx);
  const [id, sessions, first] = path.relative(directory, file).split(path.sep);
  if (profileId.test(id) && sessions === 'sessions' && first) return path.join(directory, id);
}

function openCodexTerminal(home: string, name: string, command: string, cwd?: string, reveal = true) {
  const windows = process.platform === 'win32';
  const terminal = vscode.window.createTerminal({
    name, cwd: cwd && existsSync(cwd) ? cwd : undefined,
    ...(windows ? { shellPath: 'cmd.exe', shellArgs: ['/d', '/k', command] } : {}),
    env: codexAccountEnv(home),
  });
  if (reveal) terminal.show();
  if (!windows) terminal.sendText(command);
  return terminal;
}

export class CodexAccountRotation implements vscode.Disposable {
  private active?: { home: string; cwd?: string; terminal: vscode.Terminal; notified?: string };
  private timer = setInterval(() => this.scan(), 30_000);
  private closes = vscode.window.onDidCloseTerminal(terminal => {
    if (this.active?.terminal !== terminal) return;
    this.active = undefined;
    if (terminal.exitStatus?.code) {
      void vscode.window.showErrorMessage(t('codexTerminalExited', { code: terminal.exitStatus.code }));
    }
  });
  private settings = vscode.workspace.onDidChangeConfiguration(event => {
    if (!event.affectsConfiguration('aiAgentHub.codexRotation')) return;
    if (this.active) this.active.notified = undefined;
    this.scan();
  });

  private accountChecks = new Map<string, {
    startedAt: number;
    identity: string;
    pending: boolean;
    result?: Awaited<ReturnType<typeof queryCodexAccount>>;
  }>();
  private disposed = false;

  constructor(private ctx: vscode.ExtensionContext) {
    this.scan();
  }

  private defaultProfile() {
    const home = defaultCodexHome();
    const email = readAccountEmail(path.join(home, 'auth.json'));
    return { home, email };
  }

  defaultAccount(): CodexAccountSummary | undefined {
    const { home, email } = this.defaultProfile();
    const result = this.accountChecks.get(home)?.result;
    const account = result?.account;
    if (account?.type !== 'chatgpt' && (account !== undefined || !email)) return;
    return {
      title: account?.email ?? email ?? t('codexDefaultAccount'),
      accountId: createHash('sha256').update(home).digest('hex'),
      signedIn: true,
      isDefault: true,
      isActive: this.active ? this.active.home === home : true,
      quota: account?.type === 'chatgpt' ? result?.quota : undefined,
      checking: this.accountChecks.get(home)?.pending,
    };
  }

  accounts(): (CodexAccountSummary | null)[] {
    const saved = readCodexSlots(this.ctx);
    const { home, email } = this.defaultProfile();
    if (existsSync(home)) this.refreshAccount(home, email ?? '', true);
    const activeHomes = new Set([home]);
    const defaultEmail = email?.toLowerCase();
    const accounts = saved.map((profile): CodexAccountSummary | null => {
      if (!profile) return null;
      if (profile.signedIn) {
        activeHomes.add(profile.home);
        this.refreshAccount(profile.home, profile.title);
      }
      const check = profile.signedIn ? this.accountChecks.get(profile.home) : undefined;
      return {
        title: profile.title,
        accountId: createHash('sha256').update(profile.home).digest('hex'),
        signedIn: profile.signedIn,
        isActive: profile.signedIn && (this.active?.home === profile.home || (!!defaultEmail && readAccountEmail(path.join(profile.home, 'auth.json'))?.toLowerCase() === defaultEmail)),
        quota: check?.result?.quota,
        checking: check?.pending,
      };
    });
    for (const key of this.accountChecks.keys()) {
      if (!activeHomes.has(key)) this.accountChecks.delete(key);
    }
    const current = this.defaultAccount();
    // Only add the default as its own card when no saved slot already holds that account.
    if (current && !accounts.some(a => a && defaultEmail && a.title.toLowerCase() === defaultEmail)) accounts[defaultSlot(saved)] = current;
    return accounts;
  }

  private refreshAccount(home: string, identity: string, includeIdentity = false) {
    const previous = this.accountChecks.get(home);
    const now = Date.now();
    if (previous && previous.identity === identity && (previous.pending || now - previous.startedAt < 30_000)) return;
    const check: NonNullable<ReturnType<typeof this.accountChecks.get>> = {
      startedAt: now, identity, pending: true,
      result: previous?.identity === identity ? previous.result : undefined,
    };
    this.accountChecks.set(home, check);
    const version = this.ctx.extension.packageJSON.version as string;
    const complete = (result: Awaited<ReturnType<typeof queryCodexAccount>>) => {
      if (this.disposed || this.accountChecks.get(home) !== check) return;
      check.result = result;
      check.pending = false;
      try { this.evaluateRotation(); } catch { /* Retry on the next scan. */ }
    };
    void queryCodexAccount(home, version, includeIdentity).then(complete, () => complete({}));
  }

  open(home: string, name: string, command: string, cwd?: string, reveal = true) {
    // Managed profile paths on Windows can exceed the app-server Unix socket limit.
    const launchCommand = process.platform === 'win32' && home !== defaultCodexHome()
      ? `${command} --no-daemon` : command;
    const terminal = openCodexTerminal(home, name, launchCommand, cwd, reveal);
    this.active = { home, cwd, terminal };
    this.scan();
    return terminal;
  }

  stop(home: string) {
    if (this.active?.home === home) this.active = undefined;
  }

  dispose() {
    this.disposed = true;
    this.accountChecks.clear();
    this.active = undefined;
    clearInterval(this.timer);
    this.closes.dispose();
    this.settings.dispose();
  }

  private signedInProfiles() {
    const profiles = readCodexSlots(this.ctx).flatMap(profile =>
      profile?.signedIn ? [{ home: profile.home, title: profile.title }] : [],
    );
    const current = this.defaultAccount();
    if (current) profiles.unshift({ home: defaultCodexHome(), title: current.title });
    return profiles;
  }

  async switchAccount(accountId?: string) {
    try {
      this.scan();
      const currentHome = this.active?.home ?? (this.defaultAccount() ? defaultCodexHome() : undefined);
      const profiles = this.signedInProfiles().filter(profile => profile.home !== currentHome);
      if (!profiles.length) {
        void vscode.window.showInformationMessage(t('codexNoSwitchAccount'));
        return;
      }
      const direct = accountId ? profiles.find(profile =>
        createHash('sha256').update(profile.home).digest('hex') === accountId) : undefined;
      if (accountId && !direct) return;
      const pick = direct ? { profile: direct } : await vscode.window.showQuickPick(profiles.map(profile => ({
        label: profile.title,
        description: this.accountChecks.get(profile.home)?.result?.quota?.windows
          .map(window => `${window.label} ${Math.round(window.usedPercent ?? 0)}%`).join(' / '),
        profile,
      })), { title: t('codexQuickSwitch') });
      if (!pick) return;
      if (!this.signedInProfiles().some(profile => profile.home === pick.profile.home)) {
        void vscode.window.showWarningMessage(t('codexSwitchRequiresLogin'));
        return;
      }
      const email = await promoteCodexAccount(this.ctx, pick.profile.home);
      this.scan();
      void vscode.window.showInformationMessage(t('codexPromoted', { email }));
    } catch (error) {
      void vscode.window.showErrorMessage(t('codexAccountError', { error: String(error) }));
    }
  }

  private scan() {
    try {
      this.accounts();
      this.evaluateRotation();
    } catch {
      // A later scan can recover after profile storage becomes readable.
    }
  }

  private evaluateRotation() {
    const active = this.active;
    const cfg = vscode.workspace.getConfiguration('aiAgentHub.codexRotation');
    if (!active || this.disposed || !cfg.get('enabled', true)) return;
    const profiles = this.signedInProfiles();
    const selected = profiles.findIndex(profile => profile.home === active.home);
    if (selected < 0) return;
    const state = (home: string) => {
      const check = this.accountChecks.get(home);
      if (!check?.result || check.pending) return 'unknown';
      return quotaRotationState(check.result, cfg.get('fiveHourPercent', 99), cfg.get('weeklyPercent', 99));
    };
    const activeState = state(active.home);
    if (activeState !== 'blocked') {
      if (activeState === 'available') active.notified = undefined;
      return;
    }
    const candidates = [...profiles.slice(selected + 1), ...profiles.slice(0, selected)];
    const next = candidates.find(profile => state(profile.home) === 'available');
    if (next) {
      active.notified = undefined;
      void promoteCodexAccount(this.ctx, next.home).then(email => {
        this.scan();
        void vscode.window.showInformationMessage(t('codexPromoted', { email }));
      }, error => void vscode.window.showErrorMessage(t('codexAccountError', { error: String(error) })));
      return;
    }
    if (candidates.some(profile => this.accountChecks.get(profile.home)?.pending)) return;
    const allBlocked = candidates.every(profile => state(profile.home) === 'blocked');
    const notice = allBlocked ? 'codexAllAtThreshold' : 'codexRotationUnverified';
    if (active.notified === notice) return;
    active.notified = notice;
    const settings = t('codexRotationSettings');
    void vscode.window.showWarningMessage(t(notice), settings).then(choice => {
      if (choice === settings) void vscode.commands.executeCommand('workbench.action.openSettings', 'aiAgentHub.codexRotation');
    });
  }
}

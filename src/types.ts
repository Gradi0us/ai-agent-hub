// ─── Shared data contract. Adapters produce ParseResult; Store merges; UI reads Snapshot. ───
// Keep in sync with webview-ui/src/types.ts (copied verbatim there).

export type AgentKind = 'claude' | 'codex' | 'gemini' | 'chatgpt';
export type SessionStatus = 'running' | 'waiting' | 'idle' | 'ended' | 'error';
export type EventKind = 'prompt' | 'reply' | 'tool' | 'error' | 'system';
export type TaskStatus = 'pending' | 'in_progress' | 'done';

export interface Tokens { input: number; output: number; cacheRead: number; cacheWrite: number; }

export interface Project {
  id: string;            // normalized path (lowercase, forward slashes, no trailing slash) or 'unknown:<name>'
  path: string;          // display path
  name: string;          // basename
  gitBranch?: string;
}

export interface Session {
  id: string;            // `${agent}:${nativeId}`
  agent: AgentKind;
  nativeId: string;
  projectId: string;
  title: string;
  startedAt: number;     // epoch ms
  lastEventAt: number;
  lastEventKind?: EventKind;
  status: SessionStatus;
  model?: string;
  effort?: string;
  tokens: Tokens;
  costUsd: number;
  eventCount: number;
  sourceFile: string;
  resumeCommand?: string; // e.g. `claude --resume <id>`
}

export interface TimelineEvent {
  sessionId: string;
  at: number;
  kind: EventKind;
  summary: string;       // <= 300 chars, secrets redacted
  tool?: string;
  filePath?: string;
}

export interface AgentTask {
  id: string;
  sessionId?: string;
  projectId: string;
  text: string;
  status: TaskStatus;
  source: 'agent' | 'markdown';
  file?: string;         // markdown source file
  line?: number;
  updatedAt: number;
}

export interface Artifact {
  path: string;          // absolute
  sessionId: string;
  projectId: string;
  op: 'create' | 'edit' | 'read';
  isMarkdown: boolean;
  at: number;
}

export interface QuotaWindow { label: string; usedPercent?: number; tokens?: number; resetsAt?: number; windowMinutes?: number; }
export interface Quota { agent: AgentKind; source: 'official' | 'estimated'; plan?: string; windows: QuotaWindow[]; updatedAt: number; note?: string; }

/** What an adapter returns for one chunk (jsonl: new lines; json: whole file). */
export interface ParseResult {
  nativeId: string;
  projectPath?: string;          // raw cwd/path; store normalizes
  projectName?: string;          // when no path known (gemini tmp name, chatgpt)
  gitBranch?: string;
  title?: string;
  model?: string;
  effort?: string;               // reasoning effort, e.g. low|medium|high (when the agent logs it)
  startedAt?: number;
  events: TimelineEvent[];       // sessionId may be '' — store fills it
  tasks?: Omit<AgentTask, 'projectId' | 'sessionId'>[]; // if present: REPLACES this session's agent tasks
  artifacts: Omit<Artifact, 'sessionId' | 'projectId'>[];
  tokens?: Partial<Tokens>;      // DELTA for jsonl; TOTAL for json mode
  costUsd?: number;              // DELTA for jsonl; TOTAL for json mode
  error?: boolean;
  resumeCommand?: string;
  quota?: Omit<Quota, 'agent'>;  // official rate-limit info when the agent logs it
  /** timestamped usage: APPENDED for jsonl, REPLACES the session's list for json mode */
  usage?: UsageEntry[];
}

/** One billed model response. tokens = input+output+cacheWrite (cache reads excluded); id dedupes across files. */
export interface UsageEntry { at: number; tokens: number; cost: number; id?: string; }

export interface CodexAccountSummary {
  accountId: string;
  title: string;
  signedIn: boolean;
  isDefault?: boolean;
  isActive?: boolean;
  checking?: boolean;
  quota?: Quota;
}

export interface Snapshot {
  codexAccounts?: CodexAccountSummary[];
  generatedAt: number;
  projects: Project[];
  sessions: Session[];
  events: TimelineEvent[];       // most recent N across all sessions (UI asks per-session for more)
  tasks: AgentTask[];
  artifacts: Artifact[];
  quotas: Quota[];
  stats: {
    running: number; waiting: number; sessionsToday: number;
    tokensToday: number; costToday: number;
    perAgent: Record<AgentKind, { sessions: number; tokens: number; cost: number }>;
    daily: { day: string; agent: AgentKind; tokens: number; cost: number }[]; // last 14 days
  };
}

// Webview ⇄ extension messages
export type ToWebview =
  | { type: 'snapshot'; data: Snapshot }
  | { type: 'sessionEvents'; sessionId: string; events: TimelineEvent[] }
  | { type: 'markdown'; path: string; html: string };

export type FromWebview =
  | { type: 'ready' }
  | { type: 'refresh' }
  | { type: 'openCodexAccounts' }
  | { type: 'switchCodexAccount'; accountId?: string }
  | { type: 'openFile'; path: string; line?: number }
  | { type: 'previewMarkdown'; path: string }
  | { type: 'getSessionEvents'; sessionId: string }
  | { type: 'resume'; sessionId: string }
  | { type: 'openSessionSource'; sessionId: string }
  | { type: 'openDashboard'; sessionId?: string };

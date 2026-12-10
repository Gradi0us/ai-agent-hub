import { t } from './i18n';
import type { AgentKind, AgentTask, Artifact, EventKind, Project, Session, Snapshot, TimelineEvent } from './types';

// Deterministic pseudo-random so the mock is stable between reloads.
let seed = 42;
const rnd = () => { seed = (seed * 16807) % 2147483647; return (seed - 1) / 2147483646; };
const pick = <T,>(a: T[]) => a[Math.floor(rnd() * a.length)];

const MIN = 60_000, HOUR = 60 * MIN, DAY = 24 * HOUR;

export function buildMockSnapshot(now = Date.now()): Snapshot {
  seed = 42;
  const root = 'C:/Users/dev/Desktop';
  const projects: Project[] = [
    { id: 'c:/users/dev/desktop/tool', path: `${root}/tool`, name: 'tool', gitBranch: 'main' },
    { id: 'c:/users/dev/desktop/mobile_indle', path: `${root}/mobile_indle`, name: 'mobile_indle', gitBranch: 'dev' },
    { id: 'c:/users/dev/desktop/vibeharness', path: `${root}/vibeharness`, name: 'vibeharness', gitBranch: 'feat/v0.6-hooks' },
    { id: 'c:/users/dev/desktop/infra-k8s', path: `${root}/infra-k8s`, name: 'infra-k8s', gitBranch: 'main' },
    { id: 'unknown:chatgpt-export', path: 'ChatGPT export', name: 'ChatGPT export' },
  ];
  const models: Record<AgentKind, string[]> = {
    claude: ['claude-opus-4-5', 'claude-sonnet-4-5'], codex: ['gpt-5-codex'], gemini: ['gemini-2.5-pro'], chatgpt: ['gpt-4o'],
  };
  const titles = [
    'Deep research VS Code extension', 'Fix flaky e2e login test', 'Refactor store merge logic', 'Add Kanban board view',
    'Kafka consumer lag RCA', 'Migrate Tailwind v3 → v4', 'Write DESIGN doc dashboard', 'Hook strategy brainstorm',
    'Helm chart for monitoring stack', 'Optimize SQL query orders', 'Implement resume in terminal', 'Codex adapter parser',
    'Gemini tmp session discovery', 'Explain React Server Components', 'Benchmark jsonl tail reader', 'Add markdown preview drawer',
  ];
  const plan: [AgentKind, number, Session['status'], number][] = [
    // agent, projectIdx, status, minutesAgo
    ['claude', 0, 'running', 1], ['codex', 0, 'waiting', 4], ['claude', 2, 'running', 0.3], ['gemini', 1, 'idle', 35],
    ['claude', 1, 'ended', 130], ['codex', 3, 'ended', 260], ['gemini', 3, 'error', 410], ['claude', 0, 'ended', 900],
    ['codex', 2, 'ended', 1500], ['chatgpt', 4, 'ended', 2900], ['claude', 3, 'ended', 4300], ['gemini', 0, 'ended', 6000],
    ['chatgpt', 4, 'ended', 9000], ['claude', 2, 'idle', 70], ['codex', 1, 'ended', 12000], ['claude', 0, 'ended', 15000],
  ];
  const sessions: Session[] = plan.map(([agent, pi, status, ago], i) => {
    const last = now - ago * MIN;
    const start = last - (20 + rnd() * 160) * MIN;
    const input = Math.round(20_000 + rnd() * 400_000), output = Math.round(5_000 + rnd() * 60_000);
    const cacheRead = agent === 'claude' ? Math.round(rnd() * 2_000_000) : Math.round(rnd() * 200_000);
    const tokens = { input, output, cacheRead, cacheWrite: Math.round(cacheRead * 0.1) };
    const costUsd = agent === 'chatgpt' ? 0 : (input * 3 + output * 15 + cacheRead * 0.3) / 1e6;
    const nativeId = Math.abs(Math.floor(rnd() * 1e12)).toString(16) + '-' + i;
    return {
      id: `${agent}:${nativeId}`, agent, nativeId, projectId: projects[pi].id, title: titles[i % titles.length],
      startedAt: start, lastEventAt: last, lastEventKind: status === 'waiting' ? 'reply' : pick<EventKind>(['tool', 'reply', 'prompt']),
      status, model: pick(models[agent]), tokens, costUsd, eventCount: Math.round(10 + rnd() * 300),
      sourceFile: `C:/Users/dev/.${agent}/sessions/${nativeId}.jsonl`,
      resumeCommand: agent === 'claude' ? `claude --resume ${nativeId}` : agent === 'codex' ? `codex resume ${nativeId}` : undefined,
    };
  });

  const tools = ['Bash', 'Read', 'Edit', 'Write', 'Grep', 'Glob', 'TodoWrite', 'WebFetch', 'Skill'];
  const files = ['src/core/store.ts', 'src/adapters/claude.ts', 'docs/DESIGN-v1-dashboard.md', 'README.md', 'src/views/dashboardPanel.ts', 'PLAN-v2-release.md', 'charts/values.yaml'];
  const prompts = ['giờ tôi muốn dựng 1 tool extension tổng hợp session các agent', 'fix lỗi test login bị flaky trên CI', 'thêm view Kanban cho tasks', 'tại sao consumer lag tăng vọt lúc 14:00?', 'viết lại phần merge cho rõ ràng hơn'];
  const replies = ['Đã phân tích xong cấu trúc thư mục, đề xuất 3 hướng tiếp cận.', 'Root cause: connection pool exhausted do query thiếu index.', 'Tôi đã cập nhật store.ts và thêm unit test tương ứng.', 'Cần bạn xác nhận: có ghi đè file cấu hình hiện tại không?'];

  const events: TimelineEvent[] = [];
  const artifacts: Artifact[] = [];
  for (const s of sessions) {
    const proj = projects.find(p => p.id === s.projectId)!;
    const n = s.status === 'ended' ? 25 : 45;
    for (let k = 0; k < n; k++) {
      const at = s.startedAt + ((s.lastEventAt - s.startedAt) * k) / (n - 1);
      const r = rnd();
      const kind: EventKind = k === 0 ? 'prompt' : r < 0.12 ? 'prompt' : r < 0.32 ? 'reply' : r < 0.95 ? 'tool' : s.status === 'error' ? 'error' : 'system';
      if (kind === 'tool') {
        const tool = pick(tools);
        const f = ['Read', 'Edit', 'Write'].includes(tool) ? `${proj.path}/${pick(files)}` : undefined;
        events.push({ sessionId: s.id, at, kind, tool, filePath: f, summary: f ? f.split('/').slice(-2).join('/') : tool === 'Bash' ? pick(['npm run build', 'git status', 'pytest -q tests/unit', 'ls ~/.codex']) : `${tool} ${pick(['pattern "onMessage"', 'https://code.visualstudio.com/api', 'deep-research'])}` });
        if (f && !proj.id.startsWith('unknown')) artifacts.push({ path: f, sessionId: s.id, projectId: proj.id, op: tool === 'Write' ? 'create' : tool === 'Edit' ? 'edit' : 'read', isMarkdown: f.endsWith('.md'), at });
      } else {
        events.push({ sessionId: s.id, at, kind, summary: kind === 'prompt' ? pick(prompts) : kind === 'reply' ? pick(replies) : kind === 'error' ? 'API Error: 529 overloaded — retrying in 8s' : 'Context compacted (auto)' });
      }
    }
  }
  events.sort((a, b) => b.at - a.at);
  // dedupe artifacts per (session,path) keep latest
  const seen = new Map<string, Artifact>();
  for (const a of artifacts) { const key = a.sessionId + a.path; const p = seen.get(key); if (!p || p.at < a.at) seen.set(key, a); }

  const taskTexts = ['Scan local data dirs', 'Write design doc', 'Build MVP adapters', 'Wire webview protocol', 'Add unit tests store', 'Smoke test real sessions', 'Package .vsix', 'Update README'];
  const tasks: AgentTask[] = [];
  sessions.slice(0, 7).forEach((s, si) => {
    const count = 3 + (si % 4);
    for (let k = 0; k < count; k++) {
      const status = k < count / 2 ? 'done' : k === Math.ceil(count / 2) && s.status !== 'ended' ? 'in_progress' : s.status === 'ended' ? 'done' : 'pending';
      tasks.push({ id: `${s.id}#${k}`, sessionId: s.id, projectId: s.projectId, text: taskTexts[(si + k) % taskTexts.length], status, source: 'agent', updatedAt: s.lastEventAt - k * MIN });
    }
  });
  ['Chốt kiến trúc adapter', 'Viết RCA-v2 kafka lag', 'Thêm alert consumer lag > 10k', 'Review PR #42'].forEach((text, k) =>
    tasks.push({ id: `md:${k}`, projectId: projects[k % 4].id, text, status: k === 0 ? 'done' : k === 1 ? 'in_progress' : 'pending', source: 'markdown', file: `${projects[k % 4].path}/TASK-v1-tracker.md`, line: 12 + k * 3, updatedAt: now - k * HOUR }));

  const daily: Snapshot['stats']['daily'] = [];
  for (let d = 13; d >= 0; d--) {
    const day = new Date(now - d * DAY).toISOString().slice(0, 10);
    for (const agent of ['claude', 'codex', 'gemini', 'chatgpt'] as AgentKind[]) {
      const base = { claude: 900_000, codex: 400_000, gemini: 250_000, chatgpt: 60_000 }[agent];
      const tokens = Math.round(base * (0.3 + rnd() * 1.4) * (d % 7 === 5 || d % 7 === 6 ? 0.3 : 1));
      daily.push({ day, agent, tokens, cost: agent === 'chatgpt' ? 0 : tokens * (agent === 'claude' ? 2.4 : 1.6) / 1e6 });
    }
  }
  const today = daily.filter(x => x.day === daily[daily.length - 1].day);
  const perAgent = {} as Snapshot['stats']['perAgent'];
  for (const a of ['claude', 'codex', 'gemini', 'chatgpt'] as AgentKind[]) {
    const ss = sessions.filter(s => s.agent === a);
    perAgent[a] = { sessions: ss.length, tokens: daily.filter(x => x.agent === a).reduce((n, x) => n + x.tokens, 0), cost: daily.filter(x => x.agent === a).reduce((n, x) => n + x.cost, 0) };
  }
  return {
    generatedAt: now, projects, sessions, events: events.slice(0, 500), tasks, artifacts: [...seen.values()],
    quotas: [
      { agent: 'claude', source: 'estimated', updatedAt: now, windows: [{ label: t('fiveHours'), tokens: 12_400_000, windowMinutes: 300 }, { label: t('sevenDays'), tokens: 233_000_000, windowMinutes: 10080 }], note: t('mockQuotaNote') },
      { agent: 'codex', source: 'official', plan: 'team', updatedAt: now, windows: [{ label: t('fiveHours'), usedPercent: 34, windowMinutes: 300, resetsAt: now + 2.5 * 3600_000, tokens: 180_000 }, { label: t('sevenDays'), usedPercent: 82, windowMinutes: 10080, resetsAt: now + 3 * DAY }] },
      { agent: 'gemini', source: 'estimated', updatedAt: now, windows: [{ label: t('fiveHours'), tokens: 0, windowMinutes: 300 }, { label: t('sevenDays'), tokens: 1_200_000, windowMinutes: 10080 }] },
    ],
    stats: {
      running: sessions.filter(s => s.status === 'running').length, waiting: sessions.filter(s => s.status === 'waiting').length,
      sessionsToday: sessions.filter(s => now - s.lastEventAt < DAY).length,
      tokensToday: today.reduce((n, x) => n + x.tokens, 0), costToday: today.reduce((n, x) => n + x.cost, 0), perAgent, daily,
    },
  };
}

export const MOCK_MARKDOWN = `<h1>DESIGN-v1 — AI Agent Hub</h1><p><strong>Last Updated</strong>: mock preview</p><h2>Key Findings</h2><table><thead><tr><th>#</th><th>Finding</th></tr></thead><tbody><tr><td>1</td><td>Adapters per agent</td></tr><tr><td>2</td><td>Webview React + Vite</td></tr></tbody></table><pre><code>npm run build:ui</code></pre><ul><li>Overview</li><li>Sessions</li><li>Tasks</li></ul>`;

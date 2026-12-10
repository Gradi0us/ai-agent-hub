import { useMemo, useState } from 'react';
import type { AgentKind, Project, Session } from '../types';
import { useApp } from '../state';
import { AGENTS, AGENT_COLOR, AGENT_LABEL, basename, cx, fmtCost, fmtNum, relTime, STATUS_LABEL } from '../util';
import { AgentMark, Empty, Icon, Progress, Section, Sparkline, StatusDot } from '../ui';

export default function Overview() {
  const { snap, f } = useApp();
  const days = useMemo(() => [...new Set(snap.stats.daily.map(d => d.day))].sort(), [snap]);
  const series = (k: 'tokens' | 'cost') => days.map(day => f.daily.filter(d => d.day === day).reduce((n, d) => n + d[k], 0));
  const sessionsPerDay = days.map(day => f.sessions.filter(s => new Date(s.lastEventAt).toISOString().slice(0, 10) === day).length);
  const st = snap.stats;
  const running = f.sessions.filter(s => s.status === 'running').length;
  const waiting = f.sessions.filter(s => s.status === 'waiting');

  return (
    <div className="page">
      <div className="kpis">
        <Kpi icon="pulse" label="Running" value={String(running)} tone="running" hint={running ? 'đang chạy' : 'không có session chạy'} />
        <Kpi icon="bell-dot" label="Waiting" value={String(waiting.length)} tone={waiting.length ? 'waiting' : undefined} hint="cần bạn" />
        <Kpi icon="history" label="Sessions hôm nay" value={String(st.sessionsToday)} spark={sessionsPerDay} />
        <Kpi icon="symbol-numeric" label="Tokens hôm nay" value={fmtNum(st.tokensToday)} spark={series('tokens')} />
        <Kpi icon="credit-card" label="Cost hôm nay" value={fmtCost(st.costToday)} spark={series('cost')} />
      </div>

      {(snap.quotas?.length ?? 0) > 0 && (
        <Section title="Quota" icon="dashboard" right={<span className="muted small">5 giờ · 7 ngày</span>}>
          <QuotaGrid />
        </Section>
      )}

      {waiting.length > 0 && <WaitingStrip sessions={waiting} />}

      <Section title="Projects" icon="repo" right={<span className="muted small tnum">{f.projects.length} project</span>}>
        <ProjectGrid />
      </Section>

      <Section title="Activity 24h" icon="pulse" right={<span className="muted small">mỗi ô = 15 phút</span>}>
        <Swimlane />
      </Section>
    </div>
  );
}

function Kpi({ icon, label, value, hint, spark, tone }: { icon: string; label: string; value: string; hint?: string; spark?: number[]; tone?: 'running' | 'waiting' }) {
  return (
    <div className={cx('card kpi', tone && `kpi-${tone}`)}>
      <div className="kpi-label"><Icon name={icon} />{label}</div>
      <div className="kpi-value tnum">{value}</div>
      {spark ? <Sparkline values={spark} /> : <div className="kpi-hint muted small">{hint}</div>}
    </div>
  );
}

function WaitingStrip({ sessions }: { sessions: Session[] }) {
  const { openSession, projectById, now } = useApp();
  return (
    <div className="waiting-strip" role="status">
      <Icon name="bell-dot" />
      <span className="strong">Cần bạn phản hồi</span>
      <div className="waiting-list">
        {sessions.slice(0, 4).map(s => (
          <button key={s.id} className="link-btn" onClick={() => openSession(s.id)}>
            <AgentMark agent={s.agent} />{projectById.get(s.projectId)?.name} · <span className="ellipsis">{s.title}</span> <span className="muted tnum">{relTime(s.lastEventAt, now)}</span>
          </button>
        ))}
      </div>
    </div>
  );
}

function ProjectGrid() {
  const { f } = useApp();
  const cards = useMemo(() => {
    return f.projects.map(p => {
      const ss = f.sessions.filter(s => s.projectId === p.id);
      return { p, ss, last: ss[0]?.lastEventAt ?? 0 };
    }).filter(c => c.ss.length).sort((a, b) => b.last - a.last);
  }, [f]);
  if (!cards.length) return <Empty icon="repo" title="Chưa có project nào" hint="Chạy một agent (Claude Code, Codex, Gemini) rồi bấm Refresh." />;
  return <div className="grid-cards">{cards.slice(0, 24).map(c => <ProjectCard key={c.p.id} p={c.p} ss={c.ss} />)}</div>;
}

function ProjectCard({ p, ss }: { p: Project; ss: Session[] }) {
  const { f, now, openSession, previewMd } = useApp();
  const live = ss.some(s => s.status === 'running' || s.status === 'waiting');
  const tasks = f.tasks.filter(t => t.projectId === p.id);
  const done = tasks.filter(t => t.status === 'done').length;
  const mds = f.artifacts.filter(a => a.projectId === p.id && a.isMarkdown && a.op !== 'read').sort((a, b) => b.at - a.at)
    .filter((a, i, arr) => arr.findIndex(x => x.path === a.path) === i).slice(0, 2);
  const byAgent = AGENTS.map(a => ss.find(s => s.agent === a)).filter((s): s is Session => !!s);
  const cost = ss.reduce((n, s) => n + s.costUsd, 0);

  return (
    <article className={cx('card project', live && 'is-live')}>
      <header className="project-head">
        <div className="project-name">
          <Icon name="repo" />
          <span className="ellipsis" title={p.path}>{p.name}</span>
        </div>
        {p.gitBranch && <span className="branch" title="git branch"><Icon name="git-branch" />{p.gitBranch}</span>}
        {live && <span className="live"><span className="live-dot" />LIVE</span>}
      </header>
      <ul className="agent-rows">
        {byAgent.map(s => (
          <li key={s.id}>
            <button className="agent-row" onClick={() => openSession(s.id)} title={`${STATUS_LABEL[s.status]} · ${s.title}`}>
              <AgentMark agent={s.agent} />
              <span className="agent-row-name">{AGENT_LABEL[s.agent]}</span>
              <StatusDot status={s.status} />
              <span className="ellipsis agent-row-title">{s.status === 'running' || s.status === 'waiting' ? s.title : relTime(s.lastEventAt, now)}</span>
            </button>
          </li>
        ))}
      </ul>
      {tasks.length > 0 && (
        <div className="project-tasks">
          <div className="row-between small"><span className="muted">Tasks</span><span className="tnum">{done}/{tasks.length}</span></div>
          <Progress done={done} total={tasks.length} />
        </div>
      )}
      <footer className="project-foot">
        {mds.length ? mds.map(a => (
          <button key={a.path} className="md-link" onClick={() => previewMd(a.path)} title={a.path}>
            <Icon name="markdown" /><span className="ellipsis">{basename(a.path)}</span>
          </button>
        )) : <span className="muted small">Chưa có .md mới</span>}
        <span className="spacer" />
        <span className="muted small tnum" title="Tổng cost project">{ss.length} sess · {fmtCost(cost)}</span>
      </footer>
    </article>
  );
}

function Swimlane() {
  const { f, now, sessionById } = useApp();
  const [hover, setHover] = useState<{ agent: AgentKind; bin: number; n: number } | null>(null);
  const BINS = 96, span = 24 * 3600_000, binMs = span / BINS, start = now - span;
  const grid = useMemo(() => {
    const g = Object.fromEntries(AGENTS.map(a => [a, new Array<number>(BINS).fill(0)])) as Record<AgentKind, number[]>;
    for (const e of f.events) {
      if (e.at < start) continue;
      const s = sessionById.get(e.sessionId);
      if (!s) continue;
      g[s.agent][Math.min(BINS - 1, Math.floor((e.at - start) / binMs))]++;
    }
    return g;
  }, [f, start, binMs, sessionById]);
  const lanes = AGENTS.filter(a => f.sessions.some(s => s.agent === a));
  const max = Math.max(1, ...lanes.flatMap(a => grid[a]));
  if (!lanes.length || !f.events.some(e => e.at >= start)) return <Empty icon="pulse" title="Không có hoạt động trong 24h qua" />;
  const ticks = [0, 6, 12, 18, 24].map(h => ({ h, x: (h / 24) * 100, label: new Date(start + h * 3600_000).toLocaleTimeString('vi-VN', { hour: '2-digit', minute: '2-digit' }) }));

  return (
    <div className="card swim">
      {lanes.map(a => (
        <div className="swim-row" key={a}>
          <div className="swim-label"><AgentMark agent={a} />{AGENT_LABEL[a]}</div>
          <div className="swim-track" onMouseLeave={() => setHover(null)}>
            {grid[a].map((n, i) => n > 0 && (
              <span key={i} className="swim-cell" onMouseEnter={() => setHover({ agent: a, bin: i, n })}
                style={{ left: `${(i / BINS) * 100}%`, width: `${100 / BINS}%`, background: AGENT_COLOR[a], opacity: 0.25 + 0.75 * (n / max) }} />
            ))}
            {hover?.agent === a && (
              <div className="swim-tip tnum" style={{ left: `${Math.min(85, (hover.bin / BINS) * 100)}%` }}>
                {new Date(start + hover.bin * binMs).toLocaleTimeString('vi-VN', { hour: '2-digit', minute: '2-digit' })} · {hover.n} events
              </div>
            )}
          </div>
        </div>
      ))}
      <div className="swim-row swim-axis">
        <div className="swim-label" />
        <div className="swim-track axis">{ticks.map(t => <span key={t.h} style={{ left: `${t.x}%` }} className="tnum">{t.h === 24 ? 'bây giờ' : t.label}</span>)}</div>
      </div>
    </div>
  );
}

function resetIn(ms?: number) {
  if (!ms) return '';
  const m = Math.max(0, Math.round((ms - Date.now()) / 60000));
  return m < 60 ? `reset sau ${m}p` : m < 1440 ? `reset sau ${Math.floor(m / 60)}h${String(m % 60).padStart(2, '0')}` : `reset sau ${Math.floor(m / 1440)} ngày`;
}

function QuotaGrid() {
  const { snap } = useApp();
  return (
    <div className="quota-grid">
      {snap.quotas.map(q => (
        <div key={q.agent} className="card quota-card" title={q.note}>
          <div className="quota-head">
            <AgentMark agent={q.agent} />
            <strong>{AGENT_LABEL[q.agent]}</strong>
            {q.plan && <span className="quota-plan">{q.plan}</span>}
            <span className="muted small" style={{ marginLeft: 'auto' }}>{q.source === 'official' ? 'chính thức' : 'ước tính'}</span>
          </div>
          {q.windows.map(w => {
            const pct = w.usedPercent;
            const tone = pct == null ? '' : pct >= 90 ? 'danger' : pct >= 70 ? 'warn' : 'ok';
            return (
              <div key={w.label} className="quota-row">
                <div className="quota-row-top">
                  <span>{w.label}</span>
                  <span className="tnum">{pct != null ? `${pct.toFixed(0)}%` : `${fmtNum(w.tokens ?? 0)} tokens`}</span>
                </div>
                {pct != null
                  ? <div className={cx('quota-bar', tone)}><div style={{ width: `${Math.min(100, pct)}%` }} /></div>
                  : <div className="quota-bar est"><div style={{ width: '100%', background: AGENT_COLOR[q.agent], opacity: 0.25 }} /></div>}
                <div className="muted small tnum">{[resetIn(w.resetsAt), pct != null && w.tokens ? `${fmtNum(w.tokens)} tokens` : ''].filter(Boolean).join(' · ') || '\u00a0'}</div>
              </div>
            );
          })}
          {q.note && <div className="muted small quota-note">{q.note}</div>}
        </div>
      ))}
    </div>
  );
}

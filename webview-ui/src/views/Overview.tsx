import { getLocale, t } from '../i18n';
import { useMemo, useState } from 'react';
import type { AgentKind, Project, Session } from '../types';
import { post } from '../vscode';
import QuotaCard from '../QuotaCard';
import AgentActivity from '../AgentActivity';
import { useActiveAgents } from '../activityState';
import { useApp } from '../state';
import { AGENTS, AGENT_COLOR, basename, cx, fmtCost, fmtNum, relTime, STATUS_LABEL } from '../util';
import { AgentBadge, AnimatedNumber, Empty, Icon, Progress, ProjectLink, Section, Sparkline, StatusDot, SupportLink } from '../ui';

export default function Overview({ live }: { live: Session[] }) {
  const { snap, f, now, sessionEvents } = useApp();
  const days = useMemo(() => [...new Set(snap.stats.daily.map(d => d.day))].sort(), [snap]);
  const series = (k: 'tokens' | 'cost') => days.map(day => f.daily.filter(d => d.day === day).reduce((n, d) => n + d[k], 0));
  const sessionsPerDay = days.map(day => f.sessions.filter(s => new Date(s.lastEventAt).toISOString().slice(0, 10) === day).length);
  const st = snap.stats;
  const running = f.sessions.filter(s => s.status === 'running').length;
  const waiting = f.sessions.filter(s => s.status === 'waiting');

  return (
    <div className="page">
      <AgentActivity sessions={live} projects={snap.projects} events={snap.events} sessionEvents={sessionEvents} now={now} />
      <div className="kpis">
        <Kpi icon="pulse" label={t('running')} value={running} tone="running" hint={running ? t('runningHint') : t('noneRunning')} />
        <Kpi icon="bell-dot" label={t('waitingShort')} value={waiting.length} tone={waiting.length ? 'waiting' : undefined} hint={t('needsYouHint')} />
        <Kpi icon="history" label={t('sessionsToday')} value={st.sessionsToday} spark={sessionsPerDay} />
        <Kpi icon="symbol-numeric" label={t('tokensToday')} value={st.tokensToday} format={fmtNum} spark={series('tokens')} />
        <Kpi icon="credit-card" label={t('costToday')} value={st.costToday} format={fmtCost} spark={series('cost')} />
      </div>

      <Section title={t('quota')} icon="dashboard" right={
        <div className="quota-section-actions">
          <button type="button" className="btn secondary sm" onClick={() => post({ type: 'switchCodexAccount' })}>
            {t('switchCodexAccount')}
          </button>
          <button type="button" className="btn secondary sm" onClick={() => post({ type: 'openCodexAccounts' })}>
            {t('manageCodexAccounts')}
          </button>
        </div>
      }>
        <div className="quota-grid">
          {snap.quotas.filter(q => q.agent !== 'codex' || !snap.codexAccounts?.length).map(q => (
            <QuotaCard key={q.agent} agent={q.agent} quota={q} now={now} />
          ))}
          {snap.codexAccounts?.map((account, index) => (
            <QuotaCard key={index} agent="codex" quota={account.quota} now={now}
              accountTitle={account.title} checking={account.checking} isActive={account.isActive} isDefault={account.isDefault}
              onSelect={() => post({ type: 'switchCodexAccount', accountId: account.accountId })} />
          ))}
        </div>
      </Section>

      {waiting.length > 0 && <WaitingStrip sessions={waiting} />}

      <Section title={t('projects')} icon="repo" right={<span className="muted small tnum">{t('projectCount', { count: f.projects.length })}</span>}>
        <ProjectGrid />
      </Section>

      <Section title={t('activity24h')} icon="pulse" right={<span className="muted small">{t('activityBin')}</span>}>
        <Swimlane />
      </Section>
      <section className="card support-card">
        <h2>{t('supportVigil')}</h2>
        <SupportLink />
      </section>
    </div>
  );
}

function Kpi({ icon, label, value, format, hint, spark, tone }: { icon: string; label: string; value: number; format?: (n: number) => string; hint?: string; spark?: number[]; tone?: 'running' | 'waiting' }) {
  return (
    <div className={cx('card kpi', tone && `kpi-${tone}`)}>
      <div className="kpi-label"><Icon name={icon} />{label}</div>
      <div className="kpi-value tnum"><AnimatedNumber value={value} format={format} /></div>
      {spark ? <Sparkline values={spark} /> : <div className="kpi-hint muted small">{hint}</div>}
    </div>
  );
}

function WaitingStrip({ sessions }: { sessions: Session[] }) {
  const { openSession, now } = useApp();
  return (
    <section className="waiting-strip">
      <header className="waiting-head">
        <span className="waiting-dot" aria-hidden="true" />
        <h2>{t('needsReply')}</h2>
        <span className="count tnum">{sessions.length}</span>
        <span className="muted small">{t('needsReplyHint')}</span>
      </header>
      <div className="waiting-grid">
        {sessions.map(session => (
          <article key={session.id} className="card waiting-card">
            <div className="waiting-card-meta">
              <AgentBadge agent={session.agent} />
              <ProjectLink id={session.projectId} />
            </div>
            <h3 className="waiting-title" title={session.title}>{session.title || t('untitled')}</h3>
            <footer className="waiting-card-footer">
              <button type="button" className="btn secondary sm" onClick={() => openSession(session.id)}>
                {t('openSessionButton')}
              </button>
              <span className="muted small tnum">{relTime(session.lastEventAt, now)}</span>
            </footer>
          </article>
        ))}
      </div>
    </section>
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
  if (!cards.length) return <Empty icon="repo" title={t('noProjects')} hint={t('runAgentHint')} />;
  return <div className="grid-cards">{cards.slice(0, 24).map(c => <ProjectCard key={c.p.id} p={c.p} ss={c.ss} />)}</div>;
}

function ProjectCard({ p, ss }: { p: Project; ss: Session[] }) {
  const { f, now, openSession, openProject, previewMd } = useApp();
  const live = ss.some(s => s.status === 'running' || s.status === 'waiting');
  const tasks = f.tasks.filter(t => t.projectId === p.id);
  const done = tasks.filter(t => t.status === 'done').length;
  const mds = f.artifacts.filter(a => a.projectId === p.id && a.isMarkdown && a.op !== 'read').sort((a, b) => b.at - a.at)
    .filter((a, i, arr) => arr.findIndex(x => x.path === a.path) === i).slice(0, 2);
  const byAgent = AGENTS.map(a => ss.find(s => s.agent === a)).filter((s): s is Session => !!s);
  const cost = ss.reduce((n, s) => n + s.costUsd, 0);

  return (
    <article className={cx('card project project-clickable', live && 'is-live')}
      onClick={event => { if (!(event.target as Element).closest('button')) openProject(p.id); }}>
      <header className="project-head">
        <div className="project-name">
          <Icon name="repo" />
          <ProjectLink id={p.id} />
        </div>
        {p.gitBranch && <span className="branch" title="git branch"><Icon name="git-branch" />{p.gitBranch}</span>}
        {live && <span className="live"><span className="live-dot" />LIVE</span>}
      </header>
      <ul className="agent-rows">
        {byAgent.map(s => (
          <li key={s.id}>
            <button className="agent-row" onClick={() => openSession(s.id)} title={`${STATUS_LABEL[s.status]} · ${s.title}`}>
              <AgentBadge agent={s.agent} plain />
              <StatusDot status={s.status} />
              <span className="ellipsis agent-row-title">{s.status === 'running' || s.status === 'waiting' ? s.title : relTime(s.lastEventAt, now)}</span>
            </button>
          </li>
        ))}
      </ul>
      {tasks.length > 0 && (
        <div className="project-tasks">
          <div className="row-between small"><span className="muted">{t('tasks')}</span><span className="tnum">{done}/{tasks.length}</span></div>
          <Progress done={done} total={tasks.length} />
        </div>
      )}
      <footer className="project-foot">
        {mds.length ? mds.map(a => (
          <button key={a.path} className="md-link" onClick={() => previewMd(a.path)} title={a.path}>
            <Icon name="markdown" /><span className="ellipsis">{basename(a.path)}</span>
          </button>
        )) : <span className="muted small">{t('noRecentMarkdown')}</span>}
        <span className="spacer" />
        <span className="muted small tnum" title={t('projectCost')}>{t('sessionCount', { count: ss.length })} · {fmtCost(cost)}</span>
      </footer>
    </article>
  );
}

function Swimlane() {
  const { f, now, sessionById } = useApp();
  const activeAgents = useActiveAgents();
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
  if (!lanes.length || !f.events.some(e => e.at >= start)) return <Empty icon="pulse" title={t('noActivity')} />;
  const ticks = [0, 6, 12, 18, 24].map(h => ({ h, x: (h / 24) * 100, label: new Date(start + h * 3600_000).toLocaleTimeString(getLocale(), { hour: '2-digit', minute: '2-digit' }) }));

  return (
    <div className="card swim">
      {lanes.map(a => (
        <div className="swim-row" key={a}>
          <div className="swim-label"><AgentBadge agent={a} plain /></div>
          <div className={cx('swim-track', !activeAgents.has(a) && 'agent-chart-idle')} onMouseLeave={() => setHover(null)}>
            {grid[a].map((n, i) => n > 0 && (
              <span key={i} className="swim-cell" onMouseEnter={() => setHover({ agent: a, bin: i, n })}
                style={{ left: `${(i / BINS) * 100}%`, width: `${100 / BINS}%`, background: AGENT_COLOR[a], opacity: 0.25 + 0.75 * (n / max) }} />
            ))}
            {hover?.agent === a && (
              <div className="swim-tip tnum" style={{ left: `${Math.min(85, (hover.bin / BINS) * 100)}%` }}>
                {new Date(start + hover.bin * binMs).toLocaleTimeString(getLocale(), { hour: '2-digit', minute: '2-digit' })} · {t('eventCount', { count: hover.n })}
              </div>
            )}
          </div>
        </div>
      ))}
      <div className="swim-row swim-axis">
        <div className="swim-label" />
        <div className="swim-track axis">{ticks.map(tick => <span key={tick.h} style={{ left: `${tick.x}%` }} className="tnum">{tick.h === 24 ? t('now') : tick.label}</span>)}</div>
      </div>
    </div>
  );
}

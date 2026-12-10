import { t } from '../i18n';
import { useEffect, useMemo, useState } from 'react';
import { buildMockSnapshot } from '../mock';
import QuotaCard from '../QuotaCard';
import AgentActivity from '../AgentActivity';
import { ActiveAgentsContext, useAgentActivity } from '../activityState';
import type { AgentKind, Snapshot, ToWebview } from '../types';
import { AgentBadge, AnimatedNumber, Icon, StatusDot, SupportLink } from '../ui';
import { fmtCost, fmtNum, relTime, STATUS_LABEL } from '../util';
import { inVsCode, post } from '../vscode';

const QUOTA_AGENTS: AgentKind[] = ['claude', 'codex', 'gemini'];

export default function QuickPanel() {
  const [snapshot, setSnapshot] = useState<Snapshot | null>(null);
  const [now, setNow] = useState(Date.now);

  useEffect(() => {
    const receive = ({ data }: MessageEvent<ToWebview>) => {
      if (data?.type === 'snapshot') {
        setSnapshot(data.data);
        setNow(Date.now());
      }
    };
    window.addEventListener('message', receive);
    const clock = window.setInterval(() => setNow(Date.now()), 15_000);
    const mock = inVsCode ? undefined : window.setTimeout(() => setSnapshot(buildMockSnapshot()), 400);
    post({ type: 'ready' });
    return () => {
      window.removeEventListener('message', receive);
      window.clearInterval(clock);
      window.clearTimeout(mock);
    };
  }, []);

  const { activeAgents, live } = useAgentActivity(snapshot, now);
  const projects = useMemo(() => new Map(snapshot?.projects.map(p => [p.id, p.name])), [snapshot]);

  return (
    <main className="quick tnum" aria-label="AI Agent Hub">
      <ActiveAgentsContext.Provider value={activeAgents}>
      {snapshot && <AgentActivity sessions={live} projects={snapshot.projects} events={snapshot.events} now={now} />}
      <section className="quick-section">
        <h2><Icon name="dashboard" /> {t('quota')}</h2>
        <div className="quick-quotas" aria-busy={!snapshot}>
          {QUOTA_AGENTS.map(agent => snapshot
            ? <QuotaCard key={agent} agent={agent} quota={snapshot.quotas?.find(q => q.agent === agent)} now={now} compact />
            : <div key={agent} className="card sk quick-placeholder" />)}
        </div>
      </section>

      <section className="quick-section">
        <h2><Icon name="pulse" />{t('activeSessions')} {snapshot && <span className="count">{live.length}</span>}</h2>
        <div className={snapshot ? 'card quick-live' : 'card sk quick-placeholder'} aria-busy={!snapshot}>
          {snapshot && (live.length ? (
            <ul className="quick-sessions">
              {live.map(session => {
                const project = projects.get(session.projectId) ?? session.projectId;
                const title = session.title || t('quickUntitled');
                return (
                  <li key={session.id}>
                    <button className="quick-session" title={`${STATUS_LABEL[session.status]} · ${project} · ${title}`}
                      onClick={() => post({ type: 'openDashboard', sessionId: session.id })}>
                      <StatusDot status={session.status} />
                      <AgentBadge agent={session.agent} />
                      <strong className="ellipsis">{title}</strong>
                      <span className="muted ellipsis quick-project">{project}</span>
                      <span className="muted quick-time">{relTime(session.lastEventAt, now)}</span>
                    </button>
                  </li>
                );
              })}
            </ul>
          ) : <p className="muted">{t('noActiveSessions')}</p>)}
        </div>
      </section>

      <section className="quick-section">
        <h2><Icon name="history" /> {t('today')}</h2>
        {snapshot ? (
          <dl className="card quick-totals">
            <div><dt>{t('sessions')}</dt><dd><AnimatedNumber value={snapshot.stats.sessionsToday} /></dd></div>
            <div><dt>{t('token')}</dt><dd><AnimatedNumber value={snapshot.stats.tokensToday} format={fmtNum} /></dd></div>
            <div><dt>{t('cost')}</dt><dd><AnimatedNumber value={snapshot.stats.costToday} format={fmtCost} /></dd></div>
          </dl>
        ) : <div className="card sk quick-placeholder" aria-busy="true" />}
        <footer className="quick-actions">
          <button className="btn" onClick={() => post({ type: 'openDashboard' })}><Icon name="link-external" />{t('openDashboard')}</button>
          <button className="btn secondary" onClick={() => {
            post({ type: 'refresh' });
            if (!inVsCode) setSnapshot(buildMockSnapshot());
          }}><Icon name="refresh" />{t('rescanButton')}</button>
          <SupportLink compact />
        </footer>
      </section>
      </ActiveAgentsContext.Provider>
    </main>
  );
}

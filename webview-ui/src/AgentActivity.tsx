import { useMemo } from 'react';
import { useActiveAgents } from './activityState';
import { t } from './i18n';
import type { Project, Session, TimelineEvent } from './types';
import { AgentBadge, Icon } from './ui';
import { AGENT_COLOR, cx, modelLabel, relTime } from './util';

const ROW_LIMIT = 4;

function effortLabel(effort?: string): string {
  if (!effort) return '—';
  return effort.charAt(0).toUpperCase() + effort.slice(1).toLowerCase();
}

export default function AgentActivity({ sessions, events, sessionEvents, now, projects = [] }: {
  sessions: Session[];
  projects?: Project[];
  events: TimelineEvent[];
  sessionEvents?: ReadonlyMap<string, TimelineEvent[]>;
  now: number;
}) {
  const count = useActiveAgents().size;
  const projectName = useMemo(() => new Map(projects.map(p => [p.id, p.name] as const)), [projects]);
  const latest = useMemo(() => {
    const result = new Map<string, TimelineEvent>();
    for (const event of events) {
      if (event.at >= (result.get(event.sessionId)?.at ?? -Infinity)) result.set(event.sessionId, event);
    }
    return result;
  }, [events]);
  if (!count) return null;

  return (
    <section className="card agent-activity">
      <header className="agent-activity-head">
        <h2><Icon name="pulse" />{t('agentsWorkingNow')}</h2>
        <span className="count">{t(count === 1 ? 'activeAgentCountOne' : 'activeAgentCount', { count })}</span>
      </header>
      {sessions.length > 0 && (
        <ul className="agent-activity-list" tabIndex={0} aria-label={t('agentsWorkingNow')}>
          {sessions.slice(0, ROW_LIMIT).map(session => {
            let event = latest.get(session.id);
            for (const candidate of sessionEvents?.get(session.id) ?? []) {
              if (!event || candidate.at > event.at) event = candidate;
            }
            const task = event?.summary || session.title || t('untitled');
            const waiting = session.status === 'waiting';
            return (
              <li key={session.id} className={cx('agent-activity-row', waiting && 'is-waiting')}>
                <span className="agent-activity-bar" aria-hidden="true"
                  style={{ ['--activity-color' as string]: waiting ? 'var(--c-waiting)' : AGENT_COLOR[session.agent] }} />
                <AgentBadge agent={session.agent} />
                <span className="agent-activity-model" title={session.model ?? ''}>{modelLabel(session.model) || t('agentDefaultModel')}</span>
                <span className="agent-activity-project ellipsis" title={projectName.get(session.projectId) ?? ''}>{projectName.get(session.projectId) ?? '—'}</span>
                <span className="agent-activity-task ellipsis" title={task}>{task}</span>
                <span className={cx('agent-activity-effort', session.effort && `effort-${session.effort.toLowerCase()}`)} title={t('effortLabel')}>{effortLabel(session.effort)}</span>
                <span className={cx('agent-activity-status', waiting && 'is-waiting')}>{t(waiting ? 'waitingShort' : 'running')}</span>
                <span className="agent-activity-time muted small">{relTime(event?.at ?? session.lastEventAt, now)}</span>
              </li>
            );
          })}
          {sessions.length > ROW_LIMIT && (
            <li className="muted small">{t('activityMore', { count: sessions.length - ROW_LIMIT })}</li>
          )}
        </ul>
      )}
    </section>
  );
}

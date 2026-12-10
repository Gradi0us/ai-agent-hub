import { t } from '../i18n';
import { useMemo, useState } from 'react';
import type { AgentTask, Session, TaskStatus } from '../types';
import { useApp } from '../state';
import { useActiveAgents } from '../activityState';
import { AgentBadge, AnimatedNumber, Chip, Empty, Icon, Progress, Section, Segmented, StatusDot } from '../ui';
import { AGENTS, AGENT_COLOR, AGENT_LABEL, basename, cx, fmtCost, fmtDateTime, fmtNum, relTime, shortPath } from '../util';
import { TaskStatusIcon } from './Tasks';
import { StackedBars } from './Usage';

const tokenCount = ({ tokens }: Session) =>
  (tokens?.input ?? 0) + (tokens?.output ?? 0) + (tokens?.cacheRead ?? 0) + (tokens?.cacheWrite ?? 0);
const activityAt = (session: Session) => session.lastEventAt || session.startedAt || 0;
const percent = (n: number) => `${Math.round(n)}%`;
const TASK_GROUPS: { id: TaskStatus; label: string }[] = [
  { id: 'in_progress', label: t('inProgress') },
  { id: 'pending', label: t('pending') },
  { id: 'done', label: t('done') },
];

export default function ProjectDetail({ id, onBack }: { id: string; onBack: () => void }) {
  const { snap, projectById, now, previewMd } = useApp();
  const activeAgents = useActiveAgents();
  const [copyStatus, setCopyStatus] = useState('');
  const project = projectById.get(id);
  const path = id.startsWith('unknown:') ? undefined : project?.path;
  const data = useMemo(() => {
    const sessions = snap.sessions.filter(s => s.projectId === id);
    const tasks = snap.tasks.filter(t => t.projectId === id);
    const artifacts = snap.artifacts.filter(a => a.projectId === id && a.isMarkdown && a.path)
      .sort((a, b) => (b.at ?? 0) - (a.at ?? 0));
    const paths = new Set(artifacts.map(a => a.path));
    for (const task of tasks) if (task.source === 'markdown' && task.file) paths.add(task.file);

    const totals = sessions.reduce((sum, session) => ({
      input: sum.input + (session.tokens?.input ?? 0),
      output: sum.output + (session.tokens?.output ?? 0),
      tokens: sum.tokens + tokenCount(session),
      cost: sum.cost + (session.costUsd ?? 0),
      last: Math.max(sum.last, activityAt(session)),
    }), { input: 0, output: 0, tokens: 0, cost: 0, last: 0 });
    return { sessions, tasks, paths: [...paths], totals };
  }, [id, snap]);
  const { sessions, tasks, paths, totals } = data;
  const done = tasks.filter(t => t.status === 'done').length;
  const live = sessions.some(s => s.status === 'running' || s.status === 'waiting');
  const perAgent = AGENTS.map(agent => {
    const rows = sessions.filter(s => s.agent === agent);
    return {
      agent, count: rows.length,
      tokens: rows.reduce((sum, s) => sum + tokenCount(s), 0),
      cost: rows.reduce((sum, s) => sum + (s.costUsd ?? 0), 0),
      models: [...new Set(rows.flatMap(s => s.model ? [s.model] : []))].sort(),
    };
  });

  async function copyPath(path: string) {
    try {
      await navigator.clipboard.writeText(path);
      setCopyStatus(t('copied'));
    } catch {
      setCopyStatus(t('copyFailed'));
    }
  }

  return (
    <div className="page project-detail">
      <button className="link-btn back" onClick={onBack}><Icon name="arrow-left" />{t('back')}</button>
      <header className="card detail-head">
        <div className="detail-top">
          <Icon name="repo" />
          <h2 className="detail-title">{project?.name || id}</h2>
          {project?.gitBranch && <span className="branch" title={t('gitBranch')}><Icon name="git-branch" />{project.gitBranch}</span>}
          {live && <span className="live"><span className="live-dot" />{t('live')}</span>}
        </div>
        <div className="project-path">
          <span className="mono muted">{path || t('noPath')}</span>
          {path && <button className="btn secondary sm" onClick={() => void copyPath(path)}><Icon name="copy" />{t('copyPath')}</button>}
          <span className="muted small" role="status">{copyStatus}</span>
        </div>
      </header>

      <div className="kpis">
        <div className="card kpi">
          <div className="kpi-label">{t('totalSessions')}</div>
          <div className="kpi-value tnum"><AnimatedNumber value={sessions.length} /></div>
          <div className="project-agent-counts muted small">
            {perAgent.map(({ agent, count }) => <span key={agent}><AgentBadge agent={agent} plain /> <AnimatedNumber value={count} /></span>)}
          </div>
        </div>
        <div className="card kpi">
          <div className="kpi-label">{t('totalTokens')}</div>
          <div className="kpi-value tnum"><AnimatedNumber value={totals.tokens} format={fmtNum} /></div>
          <div className="muted small tnum" title={t('includesCache')}>{t('input')} <AnimatedNumber value={totals.input} format={fmtNum} /> · {t('output')} <AnimatedNumber value={totals.output} format={fmtNum} /></div>
        </div>
        <div className="card kpi">
          <div className="kpi-label">{t('estimatedCost')}</div>
          <div className="kpi-value tnum"><AnimatedNumber value={totals.cost} format={fmtCost} /></div>
        </div>
        <div className="card kpi">
          <div className="kpi-label">{t('latestActivity')}</div>
          <div className="project-last tnum" title={totals.last ? fmtDateTime(totals.last) : undefined}>{totals.last ? relTime(totals.last, now) : '—'}</div>
        </div>
        <div className="card kpi">
          <div className="kpi-label">{t('tasksCompleted')}</div>
          <div className="kpi-value tnum">{tasks.length ? <AnimatedNumber value={100 * done / tasks.length} format={percent} /> : '—'}</div>
          {tasks.length > 0 && <Progress done={done} total={tasks.length} />}
        </div>
      </div>

      <Section title={t('perAgent')} icon="hubot">
        <div className="agent-totals">
          {perAgent.map(({ agent, count, cost, models, tokens }) => (
            <div key={agent} className={cx('card agent-total project-agent', !activeAgents.has(agent) && 'agent-card-idle')}
              style={{ borderTopColor: activeAgents.has(agent) ? AGENT_COLOR[agent] : 'var(--muted)' }}>
              <div><AgentBadge agent={agent} /></div>
              <div className="tnum"><AnimatedNumber value={count} /> {t('sessionUnit')} · <AnimatedNumber value={tokens} format={fmtNum} /> {t('tokenUnit')}</div>
              <div className="muted small tnum">{t('cost')} <AnimatedNumber value={cost} format={fmtCost} /></div>
              <div className="muted small">{t('model')} {models.length ? models.join(', ') : '—'}</div>
            </div>
          ))}
        </div>
      </Section>

      <ProjectActivity sessions={sessions} asOf={snap.generatedAt || now} />
      <ProjectSessions sessions={sessions} />
      <ProjectTasks tasks={tasks} />
      <Section title={t('markdownFiles')} icon="markdown">
        {!paths.length ? <Empty icon="markdown" title={t('noMarkdown')} /> : (
          <div className="card list">
            {paths.map(path => (
              <button key={path} className="file-row project-file" title={path} onClick={() => previewMd(path)}>
                <Icon name="markdown" />
                <span className="file-main">
                  <span className="strong ellipsis">{basename(path)}</span>
                  <span className="muted small ellipsis">{shortPath(path, project?.path)}</span>
                </span>
                <Icon name="open-preview" />
              </button>
            ))}
          </div>
        )}
      </Section>
    </div>
  );
}

type Metric = 'sessions' | 'tokens';
const dayLabel = new Intl.DateTimeFormat('sv-SE', { year: 'numeric', month: '2-digit', day: '2-digit' });

function ProjectActivity({ sessions, asOf }: { sessions: Session[]; asOf: number }) {
  const [metric, setMetric] = useState<Metric>('sessions');
  const matrix = useMemo(() => {
    const days = new Map(Array.from({ length: 14 }, (_, index) => {
      const date = new Date(asOf);
      date.setDate(date.getDate() - (13 - index));
      const day = dayLabel.format(date);
      const bucket = { day, row: { claude: 0, codex: 0, gemini: 0, chatgpt: 0 }, total: 0 };
      return [day, bucket] as const;
    }));
    for (const session of sessions) {
      const timestamp = activityAt(session);
      if (!timestamp) continue;
      const bucket = days.get(dayLabel.format(timestamp));
      if (!bucket) continue;
      const value = metric === 'sessions' ? 1 : tokenCount(session);
      bucket.row[session.agent] += value;
      bucket.total += value;
    }
    return [...days.values()];
  }, [asOf, metric, sessions]);

  return (
    <Section title={t('activity14Days')} icon="graph" right={
      <Segmented<Metric> label={t('activityMetric')} value={metric} onChange={setMetric}
        options={[{ value: 'sessions', label: t('sessions') }, { value: 'tokens', label: t('token') }]} />
    }>
      {matrix.some(day => day.total > 0) ? (
        <>
          <p className="muted small">{t('activityBasis')}</p>
          <StackedBars key={metric} matrix={matrix} agents={AGENTS} fmt={fmtNum} wholeNumbers={metric === 'sessions'}
            label={metric === 'sessions' ? t('sessionsByDay') : t('tokensByDay')} />
        </>
      ) : <Empty icon="graph" title={t('noData14Days')} />}
    </Section>
  );
}

const SESSION_COLUMNS = [
  { id: 'status', label: t('status'), value: (s: Session) => s.status },
  { id: 'agent', label: 'Agent', value: (s: Session) => AGENT_LABEL[s.agent] },
  { id: 'title', label: t('title'), value: (s: Session) => s.title ?? '' },
  { id: 'model', label: t('model'), value: (s: Session) => s.model ?? '' },
  { id: 'tokens', label: t('token'), value: tokenCount, numeric: true },
  { id: 'cost', label: t('cost'), value: (s: Session) => s.costUsd ?? 0, numeric: true },
  { id: 'started', label: t('started'), value: (s: Session) => s.startedAt ?? 0 },
  { id: 'activity', label: t('lastEvent'), value: (s: Session) => s.lastEventAt ?? 0 },
] as const satisfies readonly { id: string; label: string; value: (s: Session) => string | number; numeric?: boolean }[];

const SESSION_PAGE = 100;

function ProjectSessions({ sessions }: { sessions: Session[] }) {
  const { openSession } = useApp();
  const [sort, setSort] = useState<{ column: typeof SESSION_COLUMNS[number]; ascending: boolean }>({
    column: SESSION_COLUMNS[7], ascending: false,
  });
  const [limit, setLimit] = useState(SESSION_PAGE);
  const rows = useMemo(() => [...sessions].sort((a, b) => {
    const left = sort.column.value(a), right = sort.column.value(b);
    const order = typeof left === 'string' && typeof right === 'string'
      ? left.localeCompare(right, 'vi') : Number(left) - Number(right);
    return sort.ascending ? order : -order;
  }), [sessions, sort]);

  return (
    <Section title={t('projectSessions')} icon="comment-discussion">
      {!rows.length ? <Empty title={t('noSessions')} /> : (
        <div className="card table-card">
          <table className="table project-sessions">
            <thead>
              <tr>
                {SESSION_COLUMNS.map(column => (
                  <th key={column.id} scope="col" className={'numeric' in column ? 'num' : undefined}
                    aria-sort={sort.column === column ? (sort.ascending ? 'ascending' : 'descending') : undefined}>
                    <button className="th-btn" onClick={() => setSort(prev => ({
                      column, ascending: prev.column === column ? !prev.ascending : !('numeric' in column || column.id === 'started' || column.id === 'activity'),
                    }))}>
                      {column.label}{sort.column === column && <Icon name={sort.ascending ? 'arrow-up' : 'arrow-down'} />}
                    </button>
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {rows.slice(0, limit).map(session => (
                <tr key={session.id} className="row-link" onClick={() => openSession(session.id)}>
                  <td>{session.status ? <StatusDot status={session.status} /> : '—'}</td>
                  <td><AgentBadge agent={session.agent} /></td>
                  <td className="title-cell"><button className="file-link ellipsis" title={session.title}
                    onClick={event => { event.stopPropagation(); openSession(session.id); }}>{session.title || t('untitled')}</button></td>
                  <td className="mono muted small ellipsis-cell">{session.model || '—'}</td>
                  <td className="num tnum">{fmtNum(tokenCount(session))}</td>
                  <td className="num tnum">{fmtCost(session.costUsd ?? 0)}</td>
                  <td className="tnum muted">{session.startedAt ? fmtDateTime(session.startedAt) : '—'}</td>
                  <td className="tnum muted">{session.lastEventAt ? fmtDateTime(session.lastEventAt) : '—'}</td>
                </tr>
              ))}
            </tbody>
          </table>
          {rows.length > limit && <button className="more-btn" onClick={() => setLimit(n => n + SESSION_PAGE)}>{t('showMore', { count: rows.length - limit })}</button>}
        </div>
      )}
    </Section>
  );
}

function ProjectTasks({ tasks }: { tasks: AgentTask[] }) {
  const { openFile, sessionById } = useApp();
  const [filter, setFilter] = useState<TaskStatus | 'all'>('all');
  const groups = TASK_GROUPS.map(group => ({
    ...group,
    items: tasks.filter(task => (task.status ?? 'pending') === group.id)
      .sort((a, b) => (b.updatedAt ?? 0) - (a.updatedAt ?? 0)),
  }));
  const visible = groups.filter(group => group.items.length > 0 && (filter === 'all' || group.id === filter));

  return (
    <Section title={t('tasks')} icon="checklist">
      <div className="chips small-chips" role="group" aria-label={t('filterTasks')}>
        <Chip active={filter === 'all'} onClick={() => setFilter('all')}>{t('all')} <span className="chip-count tnum">{tasks.length}</span></Chip>
        {groups.map(group => <Chip key={group.id} active={filter === group.id} onClick={() => setFilter(group.id)}>
          {group.label} <span className="chip-count tnum">{group.items.length}</span>
        </Chip>)}
      </div>
      {!visible.length ? <Empty icon="checklist" title={t('noMatchingTasks')} /> : (
        <div className="grid-cards">
          {visible.map(group => (
            <div key={group.id} className="card pad">
              <h3>{group.label}</h3>
              <ul className="task-list project-task-list">
                {group.items.map(task => {
                  const file = task.source === 'markdown' ? task.file : undefined;
                  const session = task.sessionId ? sessionById.get(task.sessionId) : undefined;
                  return (
                    <li key={task.id}>
                      <TaskStatusIcon status={group.id} />
                      <div className="project-task-main">
                        {file ? <button className="file-link" title={file} onClick={() => openFile(file, task.line)}>{task.text}</button>
                          : <span>{task.text}</span>}
                        <div className="muted small">{task.source === 'markdown'
                          ? (file ? `${basename(file)}${task.line ? `:${task.line}` : ''}` : 'Markdown')
                          : (session ? <AgentBadge agent={session.agent} plain /> : 'Agent')}</div>
                      </div>
                    </li>
                  );
                })}
              </ul>
            </div>
          ))}
        </div>
      )}
    </Section>
  );
}

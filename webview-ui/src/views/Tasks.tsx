import { t } from '../i18n';
import { useMemo, useState } from 'react';
import type { AgentTask, TaskStatus } from '../types';
import { useApp } from '../state';
import { basename, cx, relTime } from '../util';
import { AgentBadge, Empty, Icon, ProjectLink, Segmented } from '../ui';

const COLS: { id: TaskStatus; label: string; icon: string }[] = [
  { id: 'pending', label: t('pending'), icon: 'circle-large-outline' },
  { id: 'in_progress', label: t('inProgress'), icon: 'loading' },
  { id: 'done', label: t('done'), icon: 'pass-filled' },
];
const CAP = 60;

export function TaskStatusIcon({ status }: { status: TaskStatus }) {
  const name = status === 'done' ? 'pass-filled' : status === 'in_progress' ? 'circle-large-filled' : 'circle-large-outline';
  return <span className={cx('task-ic', `ts-${status}`)}><i className={`codicon codicon-${name}`} aria-label={status} /></span>;
}

export default function Tasks() {
  const { f } = useApp();
  const [src, setSrc] = useState<'all' | 'agent' | 'markdown'>('all');
  const [q, setQ] = useState('');
  const tasks = useMemo(() => {
    const n = q.trim().toLowerCase();
    return f.tasks.filter(t => (src === 'all' || t.source === src) && (!n || t.text.toLowerCase().includes(n))).sort((a, b) => b.updatedAt - a.updatedAt);
  }, [f.tasks, src, q]);

  return (
    <div className="page">
      <div className="toolbar">
        <label className="search">
          <Icon name="search" />
          <input value={q} onChange={e => setQ(e.target.value)} placeholder={t('searchTasks')} aria-label={t('findTasks')} />
        </label>
        <Segmented label={t('taskSource')} value={src} onChange={setSrc} options={[
          { value: 'all', label: t('all') }, { value: 'agent', label: <><Icon name="hubot" />Agent</> }, { value: 'markdown', label: <><Icon name="markdown" />Markdown</> },
        ]} />
        <span className="spacer" />
        <span className="muted small tnum">{tasks.length} task</span>
      </div>
      {!tasks.length ? <Empty icon="checklist" title={t('noTasks')} hint={t('taskSourceHint')} /> : (
        <div className="kanban">
          {COLS.map(c => {
            const items = tasks.filter(t => t.status === c.id);
            return (
              <section key={c.id} className={cx('kcol', `kcol-${c.id}`)} aria-label={c.label}>
                <header className="kcol-head"><TaskStatusIcon status={c.id} />{c.label}<span className="count tnum">{items.length}</span></header>
                <div className="kcol-body">
                  {items.slice(0, CAP).map(t => <TaskCard key={t.id} t={t} />)}
                  {items.length > CAP && <div className="muted small center">{t('extraTasks', { count: items.length - CAP })}</div>}
                  {!items.length && <div className="kcol-empty muted small">{t('empty')}</div>}
                </div>
              </section>
            );
          })}
        </div>
      )}
    </div>
  );
}

function TaskCard({ t }: { t: AgentTask }) {
  const { sessionById, openFile, openSession, now } = useApp();
  const s = t.sessionId ? sessionById.get(t.sessionId) : undefined;
  const clickable = t.source === 'markdown' ? !!t.file : !!s;
  const onClick = () => { if (t.source === 'markdown' && t.file) openFile(t.file, t.line); else if (s) openSession(s.id); };
  return (
    <div className={cx('card tcard', clickable && 'clickable')}
      onClick={event => { if (clickable && !(event.target as Element).closest('button')) onClick(); }}
      title={t.source === 'markdown' && t.file ? `${t.file}:${t.line ?? 1}` : s?.title}>
      {clickable ? <button className="tcard-text task-action" onClick={onClick}>{t.text}</button>
        : <div className="tcard-text">{t.text}</div>}
      <div className="tcard-meta small">
        {s ? <><AgentBadge agent={s.agent} compact plain /><span className="ellipsis">{s.title}</span></>
          : <><Icon name="markdown" /><span className="ellipsis mono">{t.file ? `${basename(t.file)}:${t.line ?? ''}` : 'markdown'}</span></>}
      </div>
      <div className="tcard-meta small muted">
        <Icon name="repo" /><ProjectLink id={t.projectId} />
        <span className="spacer" /><span className="tnum">{relTime(t.updatedAt, now)}</span>
      </div>
    </div>
  );
}

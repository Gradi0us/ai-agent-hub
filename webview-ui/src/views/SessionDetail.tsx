import { getLocale, t } from '../i18n';
import { useMemo, useState } from 'react';
import type { EventKind, TimelineEvent } from '../types';
import { useApp } from '../state';
import { post } from '../vscode';
import { basename, cx, fmtClock, fmtCost, fmtDateTime, fmtNum, relTime, shortPath, totalTokens } from '../util';
import { AgentBadge, EVENT_ICON, Empty, Icon, Progress, ProjectLink, Segmented, StatusPill, TOOL_ICON } from '../ui';
import { TaskStatusIcon } from './Tasks';

type Tab = 'timeline' | 'tasks' | 'files';
const PAGE = 200;

export default function SessionDetail({ id, onBack }: { id: string; onBack: () => void }) {
  const { sessionById, projectById, snap, sessionEvents, now } = useApp();
  const [tab, setTab] = useState<Tab>('timeline');
  const s = sessionById.get(id);
  if (!s) return <div className="page"><BackBtn onBack={onBack} /><Empty icon="warning" title={t('sessionMissing')} hint={id} /></div>;
  const p = projectById.get(s.projectId);
  const tasks = snap.tasks.filter(t => t.sessionId === id);
  const files = snap.artifacts.filter(a => a.sessionId === id);
  const events = sessionEvents.get(id);
  const dur = s.lastEventAt - s.startedAt;

  return (
    <div className="page">
      <BackBtn onBack={onBack} />
      <header className="card detail-head" style={{ ['--agent' as string]: `var(--agent-${s.agent})` }}>
        <div className="detail-top">
          <AgentBadge agent={s.agent} />
          <span className="project-waiting"><Icon name="repo" /><ProjectLink id={s.projectId} /></span>
          {p?.gitBranch && <span className="branch"><Icon name="git-branch" />{p.gitBranch}</span>}
          <StatusPill status={s.status} />
          <span className="spacer" />
          <button className="btn" onClick={() => post({ type: 'resume', sessionId: id })} disabled={!s.resumeCommand} title={s.resumeCommand ?? t('resumeUnsupported')}>
            <Icon name="debug-continue" />{t('resume')}
          </button>
          <button className="btn secondary" onClick={() => post({ type: 'openSessionSource', sessionId: id })} title={s.sourceFile}>
            <Icon name="output" />{t('openLog')}
          </button>
        </div>
        <h2 className="detail-title">{s.title || t('untitled')}</h2>
        <dl className="stats-row tnum">
          <div><dt>{t('model')}</dt><dd className="mono">{s.model ?? '—'}</dd></div>
          <div><dt>{t('token')}</dt><dd title={`${t('input')} ${s.tokens.input.toLocaleString(getLocale())} · ${t('output')} ${s.tokens.output.toLocaleString(getLocale())} · ${t('cacheRead')} ${s.tokens.cacheRead.toLocaleString(getLocale())} · ${t('cacheWrite')} ${s.tokens.cacheWrite.toLocaleString(getLocale())}`}>{fmtNum(totalTokens(s.tokens))}
            <span className="muted small"> {t('input')} {fmtNum(s.tokens.input)} · {t('output')} {fmtNum(s.tokens.output)} · {t('cache')} {fmtNum(s.tokens.cacheRead)}</span></dd></div>
          <div><dt>{t('cost')}</dt><dd>{fmtCost(s.costUsd)}</dd></div>
          <div><dt>{t('events')}</dt><dd>{s.eventCount}</dd></div>
          <div><dt>{t('started')}</dt><dd title={new Date(s.startedAt).toLocaleString(getLocale())}>{fmtDateTime(s.startedAt)} <span className="muted small">({t('duration', { count: Math.max(1, Math.round(dur / 60000)) })})</span></dd></div>
          <div><dt>{t('lastActivity')}</dt><dd>{relTime(s.lastEventAt, now)}</dd></div>
        </dl>
      </header>

      <div className="toolbar">
        <Segmented<Tab> label={t('sessionDetails')} value={tab} onChange={setTab} options={[
          { value: 'timeline', label: <><Icon name="list-flat" />{t('timeline')}{events && <span className="count tnum">{events.length}</span>}</> },
          { value: 'tasks', label: <><Icon name="checklist" />Tasks<span className="count tnum">{tasks.length}</span></> },
          { value: 'files', label: <><Icon name="files" />Files<span className="count tnum">{files.length}</span></> },
        ]} />
      </div>

      {tab === 'timeline' && <Timeline events={events} root={p?.path} />}
      {tab === 'tasks' && <SessionTasks tasks={tasks} />}
      {tab === 'files' && <SessionFiles files={files} root={p?.path} />}
    </div>
  );
}

const BackBtn = ({ onBack }: { onBack: () => void }) =>
  <button className="link-btn back" onClick={onBack}><Icon name="arrow-left" />{t('back')}</button>;

const KINDS: EventKind[] = ['prompt', 'reply', 'tool', 'error', 'system'];
const KIND_LABEL: Record<EventKind, string> = { prompt: t('prompt'), reply: t('reply'), tool: t('tool'), error: t('error'), system: t('system') };

function Timeline({ events, root }: { events?: TimelineEvent[]; root?: string }) {
  const { openFile } = useApp();
  const [kinds, setKinds] = useState<Set<EventKind>>(new Set(KINDS));
  const [limit, setLimit] = useState(PAGE);
  const list = useMemo(() => (events ?? []).filter(e => kinds.has(e.kind)).sort((a, b) => a.at - b.at), [events, kinds]);
  if (!events) return <div className="card timeline">{Array.from({ length: 6 }, (_, i) => <div key={i} className="sk line" style={{ margin: 12 }} />)}</div>;
  if (!events.length) return <Empty icon="list-flat" title={t('noEvents')} />;
  // newest at the bottom like a chat; show the latest `limit`
  const shown = list.slice(Math.max(0, list.length - limit));
  let lastDay = '';
  return (
    <>
      <div className="chips small-chips" role="group" aria-label={t('filterEvents')}>
        {KINDS.map(k => (
          <button key={k} className={cx('chip', kinds.has(k) && 'active')} aria-pressed={kinds.has(k)}
            onClick={() => setKinds(prev => { const n = new Set(prev); n.has(k) ? n.delete(k) : n.add(k); return n.size ? n : new Set(KINDS); })}>
            <Icon name={EVENT_ICON[k]} />{KIND_LABEL[k]}<span className="chip-count tnum">{events.filter(e => e.kind === k).length}</span>
          </button>
        ))}
      </div>
      <div className="card timeline">
        {list.length > limit && <button className="more-btn" onClick={() => setLimit(l => l + PAGE)}>{t('olderEvents', { count: list.length - limit })}</button>}
        <ol>
          {shown.map((e, i) => {
            const day = new Date(e.at).toLocaleDateString(getLocale());
            const sep = day !== lastDay; lastDay = day;
            return (
              <li key={i} className={cx('ev', `ev-${e.kind}`)}>
                {sep && <div className="ev-day">{day}</div>}
                <div className="ev-row">
                  <time className="ev-time tnum" dateTime={new Date(e.at).toISOString()}>{fmtClock(e.at)}</time>
                  <span className="ev-icon"><Icon name={e.kind === 'tool' ? (TOOL_ICON[e.tool ?? ''] ?? 'tools') : EVENT_ICON[e.kind]} /></span>
                  <div className="ev-body">
                    {e.tool && <span className="tool-name">{e.tool}</span>}
                    {e.filePath
                      ? <button className="file-link" onClick={() => openFile(e.filePath!)} title={e.filePath}>{shortPath(e.filePath, root)}</button>
                      : <span className="ev-text">{e.summary}</span>}
                  </div>
                </div>
              </li>
            );
          })}
        </ol>
      </div>
    </>
  );
}

function SessionTasks({ tasks }: { tasks: ReturnType<typeof useApp>['snap']['tasks'] }) {
  if (!tasks.length) return <Empty icon="checklist" title={t('sessionNoTasks')} hint={t('sessionTaskHint')} />;
  const done = tasks.filter(t => t.status === 'done').length;
  return (
    <div className="card pad">
      <div className="row-between small"><span className="muted">{t('progress')}</span><span className="tnum">{done}/{tasks.length}</span></div>
      <Progress done={done} total={tasks.length} />
      <ul className="task-list">
        {tasks.map(t => <li key={t.id} className={cx(`ts-${t.status}`)}><TaskStatusIcon status={t.status} /><span>{t.text}</span></li>)}
      </ul>
    </div>
  );
}

function SessionFiles({ files, root }: { files: ReturnType<typeof useApp>['snap']['artifacts']; root?: string }) {
  const { openFile, previewMd, now } = useApp();
  if (!files.length) return <Empty icon="files" title={t('sessionNoFiles')} />;
  const sorted = [...files].sort((a, b) => b.at - a.at);
  return (
    <div className="card list">
      {sorted.map(a => (
        <div key={a.path + a.op} className="file-row">
          <OpBadge op={a.op} />
          <Icon name={a.isMarkdown ? 'markdown' : 'file'} />
          <button className="file-link" onClick={() => openFile(a.path)} title={a.path}><span className="strong">{basename(a.path)}</span> <span className="muted small">{shortPath(a.path, root)}</span></button>
          <span className="spacer" />
          <span className="muted small tnum">{relTime(a.at, now)}</span>
          {a.isMarkdown && <button className="btn secondary sm" onClick={() => previewMd(a.path)}><Icon name="open-preview" />{t('preview')}</button>}
        </div>
      ))}
    </div>
  );
}

export function OpBadge({ op }: { op: 'create' | 'edit' | 'read' }) {
  const label = t(op);
  return <span className={cx('op', `op-${op}`)}>{label}</span>;
}

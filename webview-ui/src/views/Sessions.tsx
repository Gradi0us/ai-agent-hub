import { t } from '../i18n';
import { useMemo, useState } from 'react';
import type { Session, SessionStatus } from '../types';
import { useApp } from '../state';
import { cx, fmtCost, fmtNum, relTime, totalTokens, fmtDateTime } from '../util';
import { AgentBadge, Empty, Icon, ProjectLink, Segmented, StatusPill } from '../ui';

type SortKey = 'lastEventAt' | 'tokens' | 'costUsd' | 'title';
type StatusFilter = 'all' | 'active' | SessionStatus;
const PAGE = 100;

export default function Sessions() {
  const { f, projectById, openSession, now } = useApp();
  const [q, setQ] = useState('');
  const [status, setStatus] = useState<StatusFilter>('all');
  const [sort, setSort] = useState<{ key: SortKey; dir: 1 | -1 }>({ key: 'lastEventAt', dir: -1 });
  const [limit, setLimit] = useState(PAGE);

  const rows = useMemo(() => {
    const needle = q.trim().toLowerCase();
    const val = (s: Session) => sort.key === 'tokens' ? totalTokens(s.tokens) : sort.key === 'title' ? s.title.toLowerCase() : s[sort.key];
    return f.sessions
      .filter(s => status === 'all' || (status === 'active' ? s.status === 'running' || s.status === 'waiting' : s.status === status))
      .filter(s => !needle || `${s.title} ${s.model ?? ''} ${projectById.get(s.projectId)?.name ?? ''} ${s.nativeId}`.toLowerCase().includes(needle))
      .sort((a, b) => { const x = val(a), y = val(b); return (x < y ? -1 : x > y ? 1 : 0) * sort.dir; });
  }, [f.sessions, q, status, sort, projectById]);

  const th = (key: SortKey, label: string, cls?: string) => (
    <th className={cls} aria-sort={sort.key === key ? (sort.dir === 1 ? 'ascending' : 'descending') : 'none'}>
      <button className="th-btn" onClick={() => setSort(s => ({ key, dir: s.key === key ? (s.dir === 1 ? -1 : 1) : -1 }))}>
        {label}{sort.key === key && <Icon name={sort.dir === 1 ? 'arrow-up' : 'arrow-down'} />}
      </button>
    </th>
  );

  return (
    <div className="page">
      <div className="toolbar">
        <label className="search">
          <Icon name="search" />
          <input value={q} onChange={e => { setQ(e.target.value); setLimit(PAGE); }} placeholder={t('searchSessions')} aria-label={t('findSession')} />
          {q && <button className="icon-btn" onClick={() => setQ('')} aria-label={t('clear')}><Icon name="close" /></button>}
        </label>
        <Segmented<StatusFilter> label={t('filterStatus')} value={status} onChange={v => { setStatus(v); setLimit(PAGE); }} options={[
          { value: 'all', label: t('all') }, { value: 'active', label: t('running') }, { value: 'waiting', label: t('needsYou') },
          { value: 'ended', label: t('ended') }, { value: 'error', label: t('error') },
        ]} />
        <span className="spacer" />
        <span className="muted small tnum">{rows.length} session</span>
      </div>

      {!rows.length ? <Empty icon="search" title={t('noMatchingSessions')} hint={t('tryFilters')} /> : (
        <div className="card table-card">
          <table className="table">
            <thead>
              <tr>
                <th style={{ width: 104 }}>Agent</th>
                <th>{t('project')}</th>
                <th style={{ width: 112 }}>{t('status')}</th>
                {th('title', t('title'))}
                <th>{t('model')}</th>
                {th('tokens', t('token'), 'num')}
                {th('costUsd', t('cost'), 'num')}
                {th('lastEventAt', t('activity'), 'num')}
              </tr>
            </thead>
            <tbody>
              {rows.slice(0, limit).map(s => (
                <tr key={s.id} tabIndex={0} className={cx('row-link', s.status === 'waiting' && 'row-waiting')}
                  onClick={() => openSession(s.id)} onKeyDown={e => { if (e.target === e.currentTarget && (e.key === 'Enter' || e.key === ' ')) { e.preventDefault(); openSession(s.id); } }}>
                  <td><AgentBadge agent={s.agent} /></td>
                  <td className="ellipsis-cell"><ProjectLink id={s.projectId} /></td>
                  <td><StatusPill status={s.status} /></td>
                  <td className="title-cell"><span className="ellipsis" title={s.title}>{s.title || <span className="muted">{t('untitled')}</span>}</span></td>
                  <td className="mono muted small ellipsis-cell">{s.model ?? '—'}</td>
                  <td className="num tnum">{fmtNum(totalTokens(s.tokens))}</td>
                  <td className="num tnum">{fmtCost(s.costUsd)}</td>
                  <td className="num tnum muted" title={fmtDateTime(s.lastEventAt)}>{relTime(s.lastEventAt, now)}</td>
                </tr>
              ))}
            </tbody>
          </table>
          {rows.length > limit && <button className="more-btn" onClick={() => setLimit(l => l + PAGE)}>{t('moreSessions', { shown: Math.min(PAGE, rows.length - limit), remaining: rows.length - limit })}</button>}
        </div>
      )}
    </div>
  );
}

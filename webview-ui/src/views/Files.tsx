import { t } from '../i18n';
import { useMemo, useState } from 'react';
import type { Artifact } from '../types';
import { useApp } from '../state';
import { basename, relTime, shortPath } from '../util';
import { AgentBadge, Empty, Icon, ProjectLink, Section, Segmented } from '../ui';
import { OpBadge } from './SessionDetail';

const CAP = 50;

export default function Files() {
  const { f, projectById, sessionById, openFile, previewMd, openSession, now } = useApp();
  const [mdOnly, setMdOnly] = useState(true);
  const [ops, setOps] = useState<'all' | 'write' | 'read'>('write');
  const [q, setQ] = useState('');
  const [expanded, setExpanded] = useState<Set<string>>(new Set());

  const groups = useMemo(() => {
    const n = q.trim().toLowerCase();
    // latest touch per path
    const latest = new Map<string, Artifact>();
    for (const a of f.artifacts) {
      if (mdOnly && !a.isMarkdown) continue;
      if (ops === 'write' && a.op === 'read') continue;
      if (ops === 'read' && a.op !== 'read') continue;
      if (n && !a.path.toLowerCase().includes(n)) continue;
      const prev = latest.get(a.path);
      if (!prev || prev.at < a.at) latest.set(a.path, a);
    }
    const byProj = new Map<string, Artifact[]>();
    for (const a of latest.values()) byProj.set(a.projectId, [...(byProj.get(a.projectId) ?? []), a]);
    return [...byProj.entries()].map(([pid, items]) => ({ pid, items: items.sort((a, b) => b.at - a.at) })).sort((a, b) => b.items[0].at - a.items[0].at);
  }, [f.artifacts, mdOnly, ops, q]);
  const total = groups.reduce((n, g) => n + g.items.length, 0);

  return (
    <div className="page">
      <div className="toolbar">
        <label className="search">
          <Icon name="search" />
          <input value={q} onChange={e => setQ(e.target.value)} placeholder={t('filterPaths')} aria-label={t('filterFiles')} />
        </label>
        <label className="check"><input type="checkbox" checked={mdOnly} onChange={e => setMdOnly(e.target.checked)} />{t('markdownOnly')}</label>
        <Segmented label={t('operation')} value={ops} onChange={setOps} options={[{ value: 'write', label: t('createEdit') }, { value: 'read', label: t('readFilter') }, { value: 'all', label: t('all') }]} />
        <span className="spacer" />
        <span className="muted small tnum">{total} file</span>
      </div>
      {!groups.length ? <Empty icon="files" title={t('noFiles')} hint={mdOnly ? t('showAllFilesHint') : undefined} /> :
        groups.map(g => {
          const p = projectById.get(g.pid);
          const open = expanded.has(g.pid);
          return (
            <Section key={g.pid} title={<ProjectLink id={g.pid} fallback={g.pid} />} icon="repo" right={<span className="muted small tnum">{t('fileCount', { count: g.items.length })}</span>}>
              <div className="card list">
                {g.items.slice(0, open ? undefined : 12).map(a => {
                  const s = sessionById.get(a.sessionId);
                  return (
                    <div key={a.path} className="file-row">
                      <OpBadge op={a.op} />
                      <Icon name={a.isMarkdown ? 'markdown' : 'file'} />
                      <div className="file-main">
                        <button className="file-link strong" onClick={() => openFile(a.path)} title={a.path}>{basename(a.path)}</button>
                        <span className="muted small ellipsis">{shortPath(a.path, p?.path)}</span>
                      </div>
                      <span className="spacer" />
                      {s && <button className="link-btn small" onClick={() => openSession(s.id)} title={s.title}><AgentBadge agent={s.agent} compact plain /><span className="ellipsis sess-ref">{s.title}</span></button>}
                      <span className="muted small tnum when">{relTime(a.at, now)}</span>
                      {a.isMarkdown && <button className="btn secondary sm" onClick={() => previewMd(a.path)}><Icon name="open-preview" />{t('preview')}</button>}
                      <button className="icon-btn" onClick={() => openFile(a.path)} aria-label={t('openFile')} title={t('openFile')}><Icon name="go-to-file" /></button>
                    </div>
                  );
                })}
                {g.items.length > 12 && (
                  <button className="more-btn" onClick={() => setExpanded(prev => { const n = new Set(prev); open ? n.delete(g.pid) : n.add(g.pid); return n; })}>
                    {open ? t('collapse') : t('showFiles', { count: Math.min(g.items.length, CAP * 10) })}
                  </button>
                )}
              </div>
            </Section>
          );
        })}
    </div>
  );
}

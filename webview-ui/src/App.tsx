import { getLocale, t } from './i18n';
import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import type { AgentKind, Snapshot, TimelineEvent, ToWebview } from './types';
import { inVsCode, post, getUiState, setUiState } from './vscode';
import { buildMockSnapshot, MOCK_MARKDOWN } from './mock';
import { AGENTS, AGENT_COLOR, cx, fmtClock, relTime, basename } from './util';
import { ActiveAgentsContext, useAgentActivity } from './activityState';
import { AppCtx, Ctx, View } from './state';
import { AgentBadge, Chip, Drawer, Icon, Skeleton } from './ui';
import Overview from './views/Overview';
import Sessions from './views/Sessions';
import SessionDetail from './views/SessionDetail';
import ProjectDetail from './views/ProjectDetail';
import Tasks from './views/Tasks';
import Files from './views/Files';
import Usage from './views/Usage';

const NAV: { id: View; label: string; icon: string }[] = [
  { id: 'overview', label: t('overview'), icon: 'dashboard' },
  { id: 'sessions', label: t('sessions'), icon: 'comment-discussion' },
  { id: 'tasks', label: t('tasks'), icon: 'checklist' },
  { id: 'files', label: t('files'), icon: 'files' },
  { id: 'usage', label: t('usage'), icon: 'graph' },
];

interface UiState { view: View; agents: AgentKind[]; projectId: string }
interface Detail { kind: 'session' | 'project'; id: string }

export default function App() {
  const saved = getUiState<UiState>();
  // dev only (`npm run dev`): ?view=usage selects a view for quick visual checks
  const devView = !inVsCode ? (new URLSearchParams(location.search).get('view') as View | null) : null;
  const [snap, setSnap] = useState<Snapshot | null>(null);
  const [view, setView] = useState<View>(devView ?? saved?.view ?? 'overview');
  const [details, setDetails] = useState<Detail[]>([]);
  const detail = details[details.length - 1];
  const [agents, setAgents] = useState<Set<AgentKind>>(new Set(saved?.agents?.length ? saved.agents : AGENTS));
  const [projectId, setProjectId] = useState(saved?.projectId ?? '');
  const [sessionEvents, setSessionEvents] = useState<Map<string, TimelineEvent[]>>(new Map());
  const [md, setMd] = useState<{ path: string; html: string | null } | null>(null);
  const [refreshing, setRefreshing] = useState(false);
  const [now, setNow] = useState(Date.now());
  const requested = useRef(new Set<string>());
  const snapRef = useRef<Snapshot | null>(null);
  const tabsRef = useRef<HTMLDivElement>(null);
  snapRef.current = snap;

  useLayoutEffect(() => {
    const tabs = tabsRef.current;
    if (!tabs) return;
    const measure = () => {
      const active = tabs.querySelector<HTMLElement>('.tab.on');
      tabs.style.setProperty('--tab-offset', `${active?.offsetLeft ?? 0}px`);
      tabs.style.setProperty('--tab-width', `${active?.offsetWidth ?? 0}px`);
    };
    measure();
    const observer = new ResizeObserver(measure);
    tabs.querySelectorAll('.tab').forEach(tab => observer.observe(tab));
    return () => observer.disconnect();
  }, [view]);

  useEffect(() => { setUiState({ view, agents: [...agents], projectId }); }, [view, agents, projectId]);
  useEffect(() => { const t = setInterval(() => setNow(Date.now()), 30_000); return () => clearInterval(t); }, []);

  useEffect(() => {
    const onMsg = (e: MessageEvent<ToWebview>) => {
      const m = e.data;
      if (!m || typeof m !== 'object') return;
      if (m.type === 'snapshot') { setSnap(m.data); setRefreshing(false); setNow(Date.now()); }
      else if (m.type === 'sessionEvents') {
        setSessionEvents(prev => new Map(prev).set(m.sessionId, m.events));
        // Unsolicited events = extension asked us to focus this session (tree view / command).
        if (!requested.current.has(m.sessionId)) setDetails([{ kind: 'session', id: m.sessionId }]);
        requested.current.delete(m.sessionId);
      } else if (m.type === 'markdown') setMd(cur => (cur && cur.path === m.path ? { path: m.path, html: m.html } : cur));
    };
    window.addEventListener('message', onMsg);
    if (inVsCode) post({ type: 'ready' });
    else setTimeout(() => {
      const m = buildMockSnapshot(); setSnap(m);
      if (new URLSearchParams(location.search).has('session')) { setDetails([{ kind: 'session', id: m.sessions[0].id }]); setSessionEvents(new Map([[m.sessions[0].id, m.events.filter(e => e.sessionId === m.sessions[0].id)]])); }
    }, 400);
    return () => window.removeEventListener('message', onMsg);
  }, []);

  const refresh = () => {
    setRefreshing(true);
    if (inVsCode) { post({ type: 'refresh' }); setTimeout(() => setRefreshing(false), 4000); }
    else setTimeout(() => { setSnap(buildMockSnapshot()); setRefreshing(false); }, 500);
  };

  const openSession = useCallback((id: string) => {
    setDetails(prev => [...prev, { kind: 'session', id }]);
    requested.current.add(id);
    if (inVsCode) post({ type: 'getSessionEvents', sessionId: id });
    else { const evs = snapRef.current?.events.filter(e => e.sessionId === id) ?? []; setSessionEvents(prev => new Map(prev).set(id, evs)); }
  }, []);
  const previewMd = useCallback((path: string) => {
    setMd({ path, html: null });
    if (inVsCode) post({ type: 'previewMarkdown', path });
    else setTimeout(() => setMd({ path, html: MOCK_MARKDOWN }), 300);
  }, []);
  const openFile = useCallback((path: string, line?: number) => post({ type: 'openFile', path, line }), []);
  const openProject = useCallback((id: string) => setDetails(prev => [...prev, { kind: 'project', id }]), []);
  const back = useCallback(() => setDetails(prev => prev.slice(0, -1)), []);
  const go = useCallback((v: View) => { setView(v); setDetails([]); }, []);
  const closeMd = useCallback(() => setMd(null), []);

  const ctx = useMemo<Ctx | null>(() => {
    if (!snap) return null;
    const projectById = new Map(snap.projects.map(p => [p.id, p]));
    const sessionById = new Map(snap.sessions.map(s => [s.id, s]));
    const okP = (pid: string) => !projectId || pid === projectId;
    const sessions = snap.sessions.filter(s => agents.has(s.agent) && okP(s.projectId)).sort((a, b) => b.lastEventAt - a.lastEventAt);
    const okS = new Set(sessions.map(s => s.id));
    const okSess = (sid?: string) => !sid || okS.has(sid) || !sessionById.has(sid);
    return {
      snap, agents, projectId, projectById, sessionById, now, openSession, openProject, previewMd, openFile, sessionEvents, go,
      f: {
        sessions,
        tasks: snap.tasks.filter(t => okP(t.projectId) && (t.source === 'markdown' || okSess(t.sessionId))),
        artifacts: snap.artifacts.filter(a => okP(a.projectId) && okS.has(a.sessionId)),
        events: snap.events.filter(e => okS.has(e.sessionId)),
        daily: snap.stats.daily.filter(d => agents.has(d.agent)),
        projects: snap.projects.filter(p => okP(p.id)),
      },
    };
  }, [snap, agents, projectId, now, openSession, openProject, previewMd, openFile, sessionEvents, go]);

  const toggleAgent = (a: AgentKind) => setAgents(prev => {
    const n = new Set(prev);
    if (n.has(a) && n.size === 1) return new Set(AGENTS);
    n.has(a) ? n.delete(a) : n.add(a);
    return n;
  });
  const soloAgent = (a: AgentKind) => setAgents(new Set([a]));

  const counts = useMemo(() => {
    const c: Record<string, number> = {};
    snap?.sessions.forEach(s => { c[s.agent] = (c[s.agent] ?? 0) + 1; });
    return c;
  }, [snap]);

  const { activeAgents, live } = useAgentActivity(snap, now);

  return (
    <div className="app">
      <ActiveAgentsContext.Provider value={activeAgents}>
      <div className="app-chrome">
        <header className="topbar">
          <div className="brand">
            <span className="brand-mark" aria-hidden><Icon name="hubot" /></span>
            <div>
              <h1>AI Agent Hub</h1>
              <div className="muted small tnum" title={snap ? new Date(snap.generatedAt).toLocaleString(getLocale()) : ''}>
                {snap ? t('updated', { clock: fmtClock(snap.generatedAt), relative: relTime(snap.generatedAt, now) }) : t('connecting')}
                {!inVsCode && <span className="tag">mock</span>}
              </div>
            </div>
          </div>
          <div className="topbar-controls">
            <div className="chips" role="group" aria-label={t('filterAgents')}>
              {AGENTS.map(a => (
                <Chip key={a} active={agents.has(a)} color={activeAgents.has(a) || !snap ? AGENT_COLOR[a] : 'var(--muted)'} onClick={() => toggleAgent(a)} title={t('toggleAgent')}>
                  <span onDoubleClick={() => soloAgent(a)} className="chip-in"><AgentBadge agent={a} plain /><span className="chip-count tnum">{counts[a] ?? 0}</span></span>
                </Chip>
              ))}
            </div>
            <label className="select-wrap">
              <Icon name="folder" />
              <span className="sr-only">{t('project')}</span>
              <select value={projectId} onChange={e => setProjectId(e.target.value)}>
                <option value="">{t('allProjects')}</option>
                {snap?.projects.map(p => <option key={p.id} value={p.id}>{p.name}</option>)}
              </select>
            </label>
            <button className="btn secondary" onClick={refresh} disabled={refreshing} title={t('rescan')}>
              <Icon name="refresh" className={cx(refreshing && 'spin')} />{t('refresh')}
            </button>
          </div>
        </header>

        <nav className="tabs" role="tablist" aria-label={t('views')}>
          <div className="tab-track" ref={tabsRef}>
          {NAV.map(n => (
            <button key={n.id} role="tab" aria-selected={view === n.id && !detail} className={cx('tab', view === n.id && 'on')} onClick={() => go(n.id)}>
              <Icon name={n.icon} />{n.label}
              {n.id === 'sessions' && snap && snap.stats.waiting > 0 && <span className="tab-badge tnum" title={t('waiting')}>{snap.stats.waiting}</span>}
            </button>
          ))}
          </div>
        </nav>
      </div>

      <main className="content">
        {!ctx ? <Skeleton /> : (
          <AppCtx.Provider value={ctx}>
            {detail?.kind === 'session' ? <SessionDetail key={detail.id} id={detail.id} onBack={back} />
              : detail?.kind === 'project' ? <ProjectDetail key={detail.id} id={detail.id} onBack={back} />
              : view === 'overview' ? <Overview live={live} />
              : view === 'sessions' ? <Sessions />
              : view === 'tasks' ? <Tasks />
              : view === 'files' ? <Files />
              : <Usage />}
          </AppCtx.Provider>
        )}
      </main>

      {md && (
        <Drawer onClose={closeMd} title={<><Icon name="markdown" /><span className="ellipsis" title={md.path}>{basename(md.path)}</span></>}
          actions={<button className="btn secondary sm" onClick={() => openFile(md.path)}><Icon name="go-to-file" />{t('openFile')}</button>}>
          {md.html === null ? <div className="md-loading"><div className="sk line" /><div className="sk line" /><div className="sk line short" /></div>
            : <article className="markdown-body" dangerouslySetInnerHTML={{ __html: md.html }} />}
        </Drawer>
      )}
      </ActiveAgentsContext.Provider>
    </div>
  );
}

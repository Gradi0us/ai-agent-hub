import { getLocale, t } from '../i18n';
import { useEffect, useMemo, useRef, useState } from 'react';
import type { AgentKind } from '../types';
import { useApp } from '../state';
import { useActiveAgents } from '../activityState';
import { AGENTS, AGENT_COLOR, cx, fmtCost, fmtNum, totalTokens } from '../util';
import { AgentBadge, Empty, Icon, ProjectLink, Section, Segmented } from '../ui';

type Metric = 'tokens' | 'cost';

export default function Usage() {
  const { f, snap, agents } = useApp();
  const activeAgents = useActiveAgents();
  const [metric, setMetric] = useState<Metric>('tokens');
  const fmt = metric === 'cost' ? fmtCost : fmtNum;

  const days = useMemo(() => [...new Set(snap.stats.daily.map(d => d.day))].sort(), [snap]);
  const shownAgents = AGENTS.filter(a => agents.has(a));
  const matrix = useMemo(() => days.map(day => {
    const row = {} as Record<AgentKind, number>;
    for (const a of AGENTS) row[a] = f.daily.filter(d => d.day === day && d.agent === a).reduce((n, d) => n + d[metric], 0);
    return { day, row, total: AGENTS.reduce((n, a) => n + row[a], 0) };
  }), [days, f.daily, metric]);

  const perAgent = shownAgents.map(a => {
    const d = f.daily.filter(x => x.agent === a);
    return { a, tokens: d.reduce((n, x) => n + x.tokens, 0), cost: d.reduce((n, x) => n + x.cost, 0), sessions: f.sessions.filter(s => s.agent === a).length };
  });
  const grand = perAgent.reduce((n, x) => n + x[metric], 0);

  const topProjects = useMemo(() => {
    const m = new Map<string, { cost: number; tokens: number; byAgent: Record<string, number> }>();
    for (const s of f.sessions) {
      const r = m.get(s.projectId) ?? { cost: 0, tokens: 0, byAgent: {} };
      r.cost += s.costUsd; r.tokens += totalTokens(s.tokens); r.byAgent[s.agent] = (r.byAgent[s.agent] ?? 0) + (metric === 'cost' ? s.costUsd : totalTokens(s.tokens));
      m.set(s.projectId, r);
    }
    return [...m.entries()].map(([pid, r]) => ({ pid, ...r })).sort((a, b) => b[metric] - a[metric]).slice(0, 8);
  }, [f.sessions, metric]);
  const topMax = Math.max(1e-9, ...topProjects.map(p => p[metric]));

  return (
    <div className="page">
      <div className="toolbar">
        <Segmented<Metric> label={t('metric')} value={metric} onChange={setMetric} options={[{ value: 'tokens', label: <><Icon name="symbol-numeric" />{t('token')}</> }, { value: 'cost', label: <><Icon name="credit-card" />{t('cost')}</> }]} />
        <span className="spacer" />
        <span className="muted small">{t('last14Days')}</span>
      </div>

      <div className="agent-totals">
        {perAgent.map(x => (
          <div key={x.a} className={cx('card agent-total', !activeAgents.has(x.a) && 'agent-card-idle')}
            style={{ ['--agent' as string]: activeAgents.has(x.a) ? AGENT_COLOR[x.a] : 'var(--muted)' }}>
            <div className="kpi-label"><AgentBadge agent={x.a} plain /></div>
            <div className="kpi-value tnum">{fmt(x[metric])}</div>
            <div className="share"><div style={{ width: `${grand ? (x[metric] / grand) * 100 : 0}%` }} /></div>
            <div className="muted small tnum">{t('sessionCount', { count: x.sessions })} · {metric === 'cost' ? t('tokenCount', { count: fmtNum(x.tokens) }) : fmtCost(x.cost)}</div>
          </div>
        ))}
      </div>

      <Section title={metric === 'cost' ? t('dailyCost') : t('dailyTokens')} icon="graph" right={<Legend agents={shownAgents} />}>
        {matrix.every(m => m.total === 0) ? <Empty icon="graph" title={t('noUsage')} /> : <StackedBars matrix={matrix} agents={shownAgents} fmt={fmt} />}
      </Section>

      <Section title={t('topProjects')} icon="flame" right={<span className="muted small">{t(metric === 'cost' ? 'usageRankingCost' : 'usageRankingTokens')}</span>}>
        {!topProjects.length ? <Empty icon="repo" title={t('noProject')} /> : (
          <div className="card list">
            {topProjects.map((p, i) => (
              <div key={p.pid} className="top-row">
                <span className="rank tnum">{i + 1}</span>
                <span className="top-name ellipsis"><ProjectLink id={p.pid} fallback={p.pid} /></span>
                <div className="top-bar" aria-hidden>
                  {shownAgents.map(a => p.byAgent[a] ? <span key={a} className={cx(!activeAgents.has(a) && 'agent-chart-idle')}
                    style={{ width: `${(p.byAgent[a] / topMax) * 100}%`, background: AGENT_COLOR[a] }} /> : null)}
                </div>
                <span className="tnum top-val">{fmt(p[metric])}</span>
                <span className="muted small tnum top-sub">{metric === 'cost' ? fmtNum(p.tokens) + ' tok' : fmtCost(p.cost)}</span>
              </div>
            ))}
          </div>
        )}
      </Section>
    </div>
  );
}

const Legend = ({ agents }: { agents: AgentKind[] }) =>
  <div className="legend">{agents.map(a => <AgentBadge key={a} agent={a} plain />)}</div>;

function niceMax(v: number) {
  if (v <= 0) return 1;
  const p = Math.pow(10, Math.floor(Math.log10(v))), n = v / p;
  return (n <= 1 ? 1 : n <= 2 ? 2 : n <= 5 ? 5 : 10) * p;
}

export function StackedBars({ matrix, agents, fmt, label = t('stackedChart'), wholeNumbers = false }: {
  matrix: { day: string; row: Record<AgentKind, number>; total: number }[];
  agents: AgentKind[];
  fmt: (n: number) => string;
  label?: string;
  wholeNumbers?: boolean;
}) {
  const activeAgents = useActiveAgents();
  const [hover, setHover] = useState<number | null>(null);
  const box = useRef<HTMLDivElement>(null);
  const [W, setW] = useState(720);
  useEffect(() => {
    const el = box.current; if (!el) return;
    const ro = new ResizeObserver(() => setW(Math.max(320, el.clientWidth - 28)));
    ro.observe(el); return () => ro.disconnect();
  }, []);
  const H = 220, L = 48, B = 22, T = 8;
  const max = niceMax(Math.max(...matrix.map(m => m.total)));
  const bw = (W - L) / matrix.length;
  const y = (v: number) => H - B - (v / max) * (H - B - T);
  const ticks = [...new Set([0, 0.2, 0.4, 0.6, 0.8, 1].map(t => wholeNumbers ? Math.round(t * max) : t * max))];
  const h = hover !== null ? matrix[hover] : null;
  return (
    <div className="card chart" ref={box}>
      <svg width={W} height={H} viewBox={`0 0 ${W} ${H}`} className="bars" role="img" aria-label={label} onMouseLeave={() => setHover(null)}>
        {ticks.map(t => (
          <g key={t}>
            <line x1={L} x2={W} y1={y(t)} y2={y(t)} className="grid" />
            <text x={L - 6} y={y(t) + 3} className="axis" textAnchor="end">{fmt(t)}</text>
          </g>
        ))}
        {matrix.map((m, i) => {
          let acc = 0;
          const x = L + i * bw + bw * 0.18, w = bw * 0.64;
          return (
            <g key={m.day} onMouseEnter={() => setHover(i)} className={hover !== null && hover !== i ? 'dim' : ''}>
              <rect x={L + i * bw} y={T} width={bw} height={H - B - T} fill="transparent" />
              {agents.map(a => {
                const v = m.row[a]; if (!v) return null;
                const y0 = y(acc), y1 = y(acc + v); acc += v;
                return <rect className={cx('chart-bar', !activeAgents.has(a) && 'agent-chart-idle')}
                  key={a} x={x} y={y1} width={w} height={Math.max(0, y0 - y1 - 1)} fill={AGENT_COLOR[a]} rx={1.5} />;
              })}
              {(i % 2 === matrix.length % 2 || matrix.length <= 8) && <text x={x + w / 2} y={H - 6} className="axis" textAnchor="middle">{new Date(`${m.day}T00:00:00`).toLocaleDateString(getLocale(), { month: '2-digit', day: '2-digit' })}</text>}
            </g>
          );
        })}
      </svg>
      {h && (
        <div className="chart-tip tnum" style={{ left: `${Math.min(78, ((L + (hover! + 0.5) * bw) / W) * 100)}%` }}>
          <div className="strong">{new Date(`${h.day}T00:00:00`).toLocaleDateString(getLocale())}</div>
          {agents.filter(a => h.row[a]).map(a => <div key={a} className="tip-row"><AgentBadge agent={a} plain /><span className="spacer" />{fmt(h.row[a])}</div>)}
          <div className="tip-row strong">{t('total')}<span className="spacer" />{fmt(h.total)}</div>
        </div>
      )}
    </div>
  );
}

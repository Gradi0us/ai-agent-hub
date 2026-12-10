import { getLocale, t } from './i18n';
import { ReactNode, useEffect, useRef, useState } from 'react';
import type { AgentKind, EventKind, SessionStatus } from './types';
import { AGENT_COLOR, AGENT_LABEL, STATUS_LABEL, cx } from './util';
import { useApp } from './state';
import { useActiveAgents } from './activityState';

export function ProjectLink({ id, fallback = '—' }: { id: string; fallback?: string }) {
  const { projectById, openProject } = useApp();
  const project = projectById.get(id);
  return id ? (
    <button type="button" className="file-link ellipsis project-link" title={project?.path || undefined}
      onClick={event => { event.stopPropagation(); openProject(id); }}>
      {project?.name || fallback}
    </button>
  ) : <span>{fallback}</span>;
}

export const Icon = ({ name, className, title }: { name: string; className?: string; title?: string }) =>
  <i className={cx('codicon', `codicon-${name}`, className)} aria-hidden={title ? undefined : true} title={title} />;

export function AgentMark({ agent, size = 8 }: { agent: AgentKind; size?: number }) {
  const idle = !useActiveAgents().has(agent);
  return <span className={cx('agent-mark', idle && 'agent-mark-idle')}
    style={{ width: size, height: size, background: AGENT_COLOR[agent] }} aria-hidden />;
}

export function AgentBadge({ agent, compact, plain }: { agent: AgentKind; compact?: boolean; plain?: boolean }) {
  const idle = !useActiveAgents().has(agent);
  return (
    <span className={cx(plain ? 'agent-label' : 'agent-badge', idle && 'agent-idle')}
      style={{ ['--agent' as string]: idle ? 'var(--muted)' : AGENT_COLOR[agent] }}>
      <AgentMark agent={agent} />{!compact && AGENT_LABEL[agent]}
      {idle && <span className="agent-idle-label">{t('agentIdle')}</span>}
    </span>
  );
}

export function SupportLink({ compact = false }: { compact?: boolean }) {
  return <a className="support-link" href="https://ko-fi.com/gradi0us" target="_blank" rel="noreferrer">
    {compact ? t('koFiLink') : t('supportVigilMessage')}
  </a>;
}

export function StatusDot({ status }: { status: SessionStatus }) {
  return <span className={cx('status-dot', `st-${status}`)}><span className="sr-only">{STATUS_LABEL[status]}</span></span>;
}

export function StatusPill({ status }: { status: SessionStatus }) {
  return <span className={cx('pill', `st-${status}`)}><StatusDot status={status} />{STATUS_LABEL[status]}</span>;
}

export const EVENT_ICON: Record<EventKind, string> = { prompt: 'account', reply: 'comment-discussion', tool: 'tools', error: 'error', system: 'info' };
export const TOOL_ICON: Record<string, string> = {
  Bash: 'terminal', Read: 'eye', Edit: 'edit', Write: 'new-file', MultiEdit: 'edit', Grep: 'search', Glob: 'files',
  TodoWrite: 'checklist', WebFetch: 'globe', WebSearch: 'globe', Skill: 'sparkle', Task: 'organization', shell: 'terminal',
};

const formatInteger = (value: number) => (Math.round(value) || 0).toLocaleString(getLocale());

export function AnimatedNumber({ value, format = formatInteger }: { value: number; format?: (n: number) => string }) {
  const [display, setDisplay] = useState(() => window.matchMedia('(prefers-reduced-motion: reduce)').matches ? value : 0);
  const current = useRef(display);
  useEffect(() => {
    const motion = window.matchMedia('(prefers-reduced-motion: reduce)');
    const from = current.current;
    const start = performance.now();
    let frame: number | undefined;
    const tick = (now: number) => {
      const progress = motion.matches ? 1 : Math.min(1, Math.max(0, (now - start) / 280));
      current.current = progress === 1 ? value : from + (value - from) * (1 - (1 - progress) ** 3);
      setDisplay(current.current);
      if (progress < 1) frame = requestAnimationFrame(tick);
    };
    if (motion.matches || from === value) tick(start + 280);
    else frame = requestAnimationFrame(tick);
    return () => { if (frame !== undefined) cancelAnimationFrame(frame); };
  }, [value]);
  return <><span aria-hidden="true">{format(display)}</span><span className="sr-only">{format(value)}</span></>;
}

export function Sparkline({ values, color = 'var(--accent)', height = 28 }: { values: number[]; color?: string; height?: number }) {
  if (values.length < 2) return <svg className="spark" height={height} />;
  const w = 100, max = Math.max(...values, 1), step = w / (values.length - 1);
  const pts = values.map((v, i) => [i * step, height - 2 - (v / max) * (height - 4)] as const);
  const line = pts.map(([x, y], i) => `${i ? 'L' : 'M'}${x.toFixed(1)},${y.toFixed(1)}`).join('');
  return (
    <svg className="spark" viewBox={`0 0 ${w} ${height}`} preserveAspectRatio="none" height={height} aria-hidden>
      <path d={`${line}L${w},${height}L0,${height}Z`} fill={color} opacity={0.12} />
      <path className="spark-line" d={line} pathLength={1} fill="none" stroke={color} strokeWidth={1.5} vectorEffect="non-scaling-stroke" />
    </svg>
  );
}

export function Progress({ done, total }: { done: number; total: number }) {
  const pct = total ? Math.round((done / total) * 100) : 0;
  return (
    <div className="progress" role="progressbar" aria-valuenow={pct} aria-valuemin={0} aria-valuemax={100}>
      <div className="progress-fill" style={{ width: `${pct}%` }} />
    </div>
  );
}

export function Empty({ icon = 'inbox', title, hint }: { icon?: string; title: string; hint?: ReactNode }) {
  return <div className="empty"><Icon name={icon} className="empty-icon" /><div className="empty-title">{title}</div>{hint && <div className="muted">{hint}</div>}</div>;
}

export function Skeleton() {
  return (
    <div className="page" aria-busy="true" aria-label={t('loading')}>
      <div className="kpis">{Array.from({ length: 5 }, (_, i) => <div key={i} className="card sk" style={{ height: 92 }} />)}</div>
      <div className="grid-cards" style={{ marginTop: 20 }}>{Array.from({ length: 4 }, (_, i) => <div key={i} className="card sk" style={{ height: 170 }} />)}</div>
    </div>
  );
}

export function Section({ title, icon, right, children }: { title: ReactNode; icon?: string; right?: ReactNode; children: ReactNode }) {
  return (
    <section className="section">
      <div className="section-head"><h2>{icon && <Icon name={icon} />}{title}</h2>{right}</div>
      {children}
    </section>
  );
}

export function Chip({ active, onClick, children, color, title }: { active: boolean; onClick: () => void; children: ReactNode; color?: string; title?: string }) {
  return (
    <button type="button" className={cx('chip', active && 'active')} aria-pressed={active} onClick={onClick} title={title}
      style={color ? { ['--agent' as string]: color } : undefined}>{children}</button>
  );
}

export function Segmented<T extends string>({ value, options, onChange, label }: { value: T; options: { value: T; label: ReactNode }[]; onChange: (v: T) => void; label: string }) {
  return (
    <div className="segmented" role="tablist" aria-label={label}>
      {options.map(o => (
        <button key={o.value} role="tab" type="button" aria-selected={value === o.value} className={cx(value === o.value && 'on')} onClick={() => onChange(o.value)}>{o.label}</button>
      ))}
    </div>
  );
}

export function Drawer({ title, onClose, actions, children }: { title: ReactNode; onClose: () => void; actions?: ReactNode; children: ReactNode }) {
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const prev = document.activeElement as HTMLElement | null;
    ref.current?.focus();
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') onClose(); };
    window.addEventListener('keydown', onKey);
    return () => { window.removeEventListener('keydown', onKey); prev?.focus?.(); };
  }, [onClose]);
  return (
    <div className="drawer-wrap">
      <div className="drawer-scrim" onClick={onClose} />
      <aside className="drawer" role="dialog" aria-modal="true" tabIndex={-1} ref={ref}>
        <header className="drawer-head">
          <div className="drawer-title">{title}</div>
          {actions}
          <button className="icon-btn" onClick={onClose} aria-label={t('close')} title={t('closeEsc')}><Icon name="close" /></button>
        </header>
        <div className="drawer-body">{children}</div>
      </aside>
    </div>
  );
}

import type { CSSProperties } from 'react';
import type { AgentKind, Quota } from './types';
import { AgentMark } from './ui';
import { AGENT_COLOR, AGENT_LABEL, cx, fmtNum } from './util';

function resetIn(at: number, now: number) {
  if (at <= now) return 'Đã đến giờ đặt lại';
  const minutes = Math.ceil((at - now) / 60_000);
  if (minutes < 60) return `Đặt lại sau ${minutes} phút`;
  if (minutes < 1440) return `Đặt lại sau ${Math.floor(minutes / 60)}g ${minutes % 60}p`;
  return `Đặt lại sau ${Math.floor(minutes / 1440)} ngày ${Math.floor(minutes % 1440 / 60)}g`;
}

export default function QuotaCard({ agent, quota, now, compact = false }: {
  agent: AgentKind; quota?: Quota; now: number; compact?: boolean;
}) {
  return (
    <article className="card quota-card" style={{ '--agent': AGENT_COLOR[agent] } as CSSProperties} title={quota?.note}>
      <div className="quota-head">
        <AgentMark agent={agent} />
        <strong>{AGENT_LABEL[agent]}</strong>
        {!compact && quota?.plan && <span className="quota-plan">{quota.plan}</span>}
        {quota && <span className="quota-source">{quota.source === 'official' ? 'chính xác' : 'ước tính'}</span>}
      </div>
      {!quota?.windows.length && <span className="muted small">Chưa có hạn mức</span>}
      {quota?.windows.map((window, index) => {
        const { usedPercent, tokens, resetsAt } = window;
        const pct = usedPercent == null ? undefined : Math.max(0, Math.min(100, usedPercent));
        const tone = pct == null ? 'est' : pct >= 90 ? 'danger' : pct >= 70 ? 'warn' : 'ok';
        const tokenLabel = tokens == null ? '' : `${fmtNum(tokens)} token`;
        const detail = [resetsAt != null && resetIn(resetsAt, now), pct != null && tokenLabel].filter(Boolean).join(' · ');
        return (
          <div key={`${window.label}-${index}`} className="quota-row">
            <div className="quota-row-top">
              <span>{window.label}</span>
              <span className="tnum">{pct != null ? `${pct.toFixed(0)}%` : tokenLabel || '—'}</span>
            </div>
            <div className={cx('quota-bar', tone)} aria-hidden="true"><div style={{ width: `${pct ?? (tokens == null ? 0 : 100)}%` }} /></div>
            {detail && <div className="muted small tnum">{detail}</div>}
          </div>
        );
      })}
      {!compact && quota?.note && <div className="muted small quota-note">{quota.note}</div>}
    </article>
  );
}

import { t } from './i18n';
import type { CSSProperties } from 'react';
import type { AgentKind, Quota } from './types';
import { useActiveAgents } from './activityState';
import { AgentBadge } from './ui';
import { AGENT_COLOR, cx, fmtNum } from './util';

function resetIn(at: number, now: number) {
  if (at <= now) return t('resetDue');
  const minutes = Math.ceil((at - now) / 60_000);
  if (minutes < 60) return t('resetMinutes', { minutes });
  if (minutes < 1440) return t('resetHours', { hours: Math.floor(minutes / 60), minutes: minutes % 60 });
  return t('resetDays', { days: Math.floor(minutes / 1440), hours: Math.floor(minutes % 1440 / 60) });
}

export default function QuotaCard({ agent, quota, now, compact = false, accountTitle, checking, isActive, isDefault, onSelect }: {
  agent: AgentKind; quota?: Quota; now: number; compact?: boolean; accountTitle?: string; checking?: boolean;
  isActive?: boolean; isDefault?: boolean;
  onSelect?: () => void;
}) {
  const idle = !useActiveAgents().has(agent);
  return (
    <article className={cx('card quota-card', idle && 'agent-card-idle')}
      style={{ '--agent': idle ? 'var(--muted)' : AGENT_COLOR[agent] } as CSSProperties} title={quota?.note}>
      <div className="quota-head">
        <strong className="ellipsis" title={accountTitle}>{accountTitle ?? <AgentBadge agent={agent} plain />}</strong>
        {!compact && quota?.plan && <span className="quota-plan">{quota.plan}</span>}
        {quota && <span className="quota-source">{quota.source === 'official' ? t('official') : t('estimated')}</span>}
      </div>
      {accountTitle && <div className="quota-account-status">
        {isActive && <span className="quota-account-active">{t('activeCodexAccount')}</span>}
        <span className="muted small">{isDefault ? t('defaultCodexAccount') : t('signedInCodexAccount')}</span>
        {!isActive && onSelect && <button type="button" className="btn secondary sm" onClick={onSelect}>{t('useCodexAccount')}</button>}
      </div>}
      {!quota?.windows.length && <span className="muted small">{t(checking ? 'checkingCodexQuota' : 'noQuota')}</span>}
      {quota?.windows.map((window, index) => {
        const { usedPercent, tokens, resetsAt } = window;
        const pct = usedPercent == null ? undefined : Math.max(0, Math.min(100, usedPercent));
        const tone = pct == null ? 'est' : pct >= 90 ? 'danger' : pct >= 70 ? 'warn' : 'ok';
        const tokenLabel = tokens == null ? '' : t('tokenCount', { count: fmtNum(tokens) });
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

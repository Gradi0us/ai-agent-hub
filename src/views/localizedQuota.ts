import { t } from '../i18n';
import type { Quota, Snapshot } from '../types';

const labels: Partial<Record<string, Parameters<typeof t>[0]>> = {
  '5h': 'quotaFiveHours', '7d': 'quotaSevenDays', Primary: 'quotaPrimary', Secondary: 'quotaSecondary',
};

export function localizedQuota(quota: Quota): Quota {
  const { note } = quota;
  return {
    ...quota,
    note: note === 'quotaClaude' || note === 'quotaGemini' || note === 'quotaClaudeOfficial' ? t(note)
      : note?.startsWith('quotaReached:') ? t('quotaReached', { type: note.slice('quotaReached:'.length) }) : note,
    windows: quota.windows.map(window => {
      const key = labels[window.label];
      return { ...window, label: key ? t(key) : window.label };
    }),
  };
}

export function localizedSnapshot(snapshot: Snapshot): Snapshot {
  return {
    ...snapshot,
    quotas: snapshot.quotas.map(localizedQuota),
    codexAccounts: snapshot.codexAccounts?.map(account => ({
      ...account, quota: account.quota && localizedQuota(account.quota),
    })),
  };
}

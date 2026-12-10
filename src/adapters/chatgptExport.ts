import { ParseResult, TimelineEvent } from '../types';
import { clean, toMs } from './base';

function partsText(content: any): string {
  if (!content || typeof content !== 'object') return typeof content === 'string' ? content : '';
  if (Array.isArray(content.parts)) {
    return content.parts.map((p: any) => typeof p === 'string' ? p : (p && typeof p.text === 'string' ? p.text : '')).join(' ');
  }
  return typeof content.text === 'string' ? content.text : '';
}

/** Parse ChatGPT data export `conversations.json` into one ParseResult per conversation. Never throws. */
export function parseChatGPTExport(text: string): ParseResult[] {
  let data: any;
  try { data = JSON.parse(text); } catch { return []; }
  if (!Array.isArray(data)) data = data && typeof data === 'object' && Array.isArray(data.conversations) ? data.conversations : [];
  const out: ParseResult[] = [];
  for (const conv of data) {
    try {
      if (!conv || typeof conv !== 'object') continue;
      const nativeId = String(conv.id ?? conv.conversation_id ?? '');
      if (!nativeId) continue;
      const convStart = toMs(conv.create_time);
      const rows: { at: number; ev: TimelineEvent; idx: number }[] = [];
      let model: string | undefined;
      let idx = 0;
      for (const node of Object.values<any>(conv.mapping ?? {})) {
        const msg = node?.message;
        if (!msg) continue;
        const role = msg.author?.role;
        if (role !== 'user' && role !== 'assistant') continue;
        const body = partsText(msg.content);
        if (!body.trim()) continue;
        if (role === 'assistant' && typeof msg.metadata?.model_slug === 'string') model = msg.metadata.model_slug;
        const at = toMs(msg.create_time) ?? convStart ?? 0;
        rows.push({ at, idx: idx++, ev: { sessionId: '', at, kind: role === 'user' ? 'prompt' : 'reply', summary: clean(body) } });
      }
      rows.sort((a, b) => a.at - b.at || a.idx - b.idx);
      const events = rows.map(r => r.ev);
      const firstPrompt = events.find(e => e.kind === 'prompt');
      out.push({
        nativeId,
        projectName: 'ChatGPT',
        title: clean(conv.title, 120) || (firstPrompt ? clean(firstPrompt.summary, 120) : undefined),
        model,
        startedAt: convStart ?? events[0]?.at,
        events,
        artifacts: [],
      });
    } catch { /* skip bad conversation */ }
  }
  return out;
}

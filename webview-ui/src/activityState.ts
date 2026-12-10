import { createContext, useContext, useMemo } from 'react';
import type { AgentKind, Session, Snapshot } from './types';

export const isLiveSession = ({ status }: Session) => status === 'running' || status === 'waiting';

export const ActiveAgentsContext = createContext<ReadonlySet<AgentKind>>(new Set());
export const useActiveAgents = () => useContext(ActiveAgentsContext);

export function useAgentActivity(snapshot: Snapshot | null, now: number) {
  const { live, latestByAgent } = useMemo(() => {
    const live: Session[] = [];
    const latestByAgent = new Map<AgentKind, number>();
    for (const session of snapshot?.sessions ?? []) {
      if (isLiveSession(session)) live.push(session);
      if (session.eventCount > 0) {
        latestByAgent.set(session.agent, Math.max(latestByAgent.get(session.agent) ?? 0, session.lastEventAt));
      }
    }
    live.sort((a, b) => b.lastEventAt - a.lastEventAt);
    return { live, latestByAgent };
  }, [snapshot]);

  const activeAgents = new Set(live.map(session => session.agent));
  for (const [agent, at] of latestByAgent) {
    if (at > 0 && now - at <= 10 * 60_000) activeAgents.add(agent);
  }
  return { activeAgents, live };
}

import { createContext, useContext } from 'react';
import type { AgentKind, AgentTask, Artifact, Project, Session, Snapshot, TimelineEvent } from './types';

export type View = 'overview' | 'sessions' | 'tasks' | 'files' | 'usage';

export interface Filtered {
  sessions: Session[];
  tasks: AgentTask[];
  artifacts: Artifact[];
  events: TimelineEvent[];
  daily: Snapshot['stats']['daily'];
  projects: Project[];
}

export interface Ctx {
  snap: Snapshot;
  f: Filtered;
  agents: Set<AgentKind>;
  projectId: string;
  projectById: Map<string, Project>;
  sessionById: Map<string, Session>;
  now: number;
  openSession: (id: string) => void;
  openProject: (id: string) => void;
  previewMd: (path: string) => void;
  openFile: (path: string, line?: number) => void;
  sessionEvents: Map<string, TimelineEvent[]>;
  go: (v: View) => void;
}

export const AppCtx = createContext<Ctx>(null as unknown as Ctx);
export const useApp = () => useContext(AppCtx);

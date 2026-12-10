import * as os from 'os';
import * as path from 'path';
import { AgentAdapter } from './base';
import { ClaudeAdapter } from './claude';
import { CodexAdapter } from './codex';
import { GeminiAdapter } from './gemini';

export interface AdapterDirs { claudeDir?: string; codexDir?: string; geminiDir?: string; }

export function createAdapters(d: AdapterDirs = {}): AgentAdapter[] {
  const home = os.homedir();
  return [
    new ClaudeAdapter(d.claudeDir || path.join(home, '.claude')),
    new CodexAdapter(d.codexDir || path.join(home, '.codex')),
    new GeminiAdapter(d.geminiDir || path.join(home, '.gemini')),
  ];
}

import * as fs from 'fs';
import * as path from 'path';
import { AgentTask, TaskStatus } from '../types';

const MAX_DEPTH = 4;
const MAX_FILES = 400;
const MAX_BYTES = 2 * 1024 * 1024;
const MAX_TASKS = 1000;
const SKIP_DIRS = new Set(['node_modules', '.git', 'dist', 'build', 'out', '.venv', 'venv', '__pycache__', '.next', 'coverage', 'target']);
const PRIORITY_NAME = /^(CLAUDE|GEMINI|AGENTS|TODO)\.md$|^(TASK|PLAN).*\.md$/i;
const TASK_DIRS = new Set(['plans', 'docs', 'tasks']);

const CHECKBOX = /^\s*(?:[-*+]|\d+[.)])\s+\[([ xX~])\]\s+(.+)$/;

function stripMd(s: string): string {
  return s
    .replace(/!?\[([^\]]*)\]\([^)]*\)/g, '$1')    // links/images
    .replace(/`([^`]*)`/g, '$1')
    .replace(/(\*\*|__|~~)(?=\S)(.+?)(?<=\S)\1/g, '$2')
    .replace(/(^|\s)[*_](\S)/g, '$1$2').replace(/(\S)[*_](?=\s|$)/g, '$1')
    .replace(/<[^>]+>/g, '')
    .replace(/[✅🔄⬜]️?/gu, '')
    .replace(/^\s*(?:[-*+]|\d+[.)]|#+)\s+/, '')
    .replace(/\s+/g, ' ')
    .trim();
}

function cap(s: string): string { return s.length > 200 ? s.slice(0, 199) + '…' : s; }

function markerStatus(line: string): TaskStatus | undefined {
  if (line.includes('🔄')) return 'in_progress';
  if (line.includes('⬜')) return 'pending';
  if (line.includes('✅')) return 'done';
  return undefined;
}

/** Extract tasks from markdown text. Exported for tests. */
export function extractTasks(text: string, file: string, projectId: string, mtime: number, limit = MAX_TASKS): AgentTask[] {
  const out: AgentTask[] = [];
  const lines = text.split(/\r?\n/);
  let inFence = false;
  for (let i = 0; i < lines.length && out.length < limit; i++) {
    const raw = lines[i];
    if (/^\s*(```|~~~)/.test(raw)) { inFence = !inFence; continue; }
    if (inFence) continue;
    let status: TaskStatus | undefined;
    let body: string | undefined;
    const cb = CHECKBOX.exec(raw);
    if (cb) {
      status = cb[1] === ' ' ? 'pending' : cb[1] === '~' ? 'in_progress' : 'done';
      body = cb[2];
    } else if (/^\s*\|/.test(raw)) {
      if (/^\s*\|[\s|:-]+\|?\s*$/.test(raw)) continue; // separator row
      status = markerStatus(raw);
      if (!status) continue;
      const cells = raw.trim().replace(/^\||\|$/g, '').split('|').map(c => stripMd(c)).filter(c => c && !/^[-:]+$/.test(c));
      body = cells.join(' · ');
    } else if (/^\s*(?:[-*+]|\d+[.)])\s+/.test(raw)) {
      status = markerStatus(raw);
      if (!status) continue;
      body = raw;
    } else continue;
    const t = cap(stripMd(body ?? ''));
    if (t.length < 2) continue;
    out.push({ id: `${file}:${i + 1}`, projectId, text: t, status: status!, source: 'markdown', file, line: i + 1, updatedAt: mtime });
  }
  return out;
}

async function findFiles(root: string): Promise<string[]> {
  const prio: string[] = [];
  const rest: string[] = [];
  const walk = async (dir: string, depth: number, inTaskDir: boolean): Promise<void> => {
    if (prio.length + rest.length >= MAX_FILES * 4) return;
    let ents: fs.Dirent[];
    try { ents = await fs.promises.readdir(dir, { withFileTypes: true }); } catch { return; }
    const subdirs: Promise<void>[] = [];
    for (const e of ents) {
      const full = path.join(dir, e.name);
      if (e.isDirectory()) {
        if (depth >= MAX_DEPTH || SKIP_DIRS.has(e.name) || e.name.startsWith('.')) continue;
        subdirs.push(walk(full, depth + 1, inTaskDir || TASK_DIRS.has(e.name.toLowerCase())));
      } else if (e.isFile() && /\.md$/i.test(e.name)) {
        if (PRIORITY_NAME.test(e.name)) prio.push(full);
        else if (inTaskDir) rest.push(full);
      }
    }
    await Promise.all(subdirs);
  };
  await walk(root, 0, false);
  const byDepth = (a: string, b: string) => a.split(/[\\/]/).length - b.split(/[\\/]/).length || a.localeCompare(b);
  return [...prio.sort(byDepth), ...rest.sort(byDepth)].slice(0, MAX_FILES);
}

/** Scan a project folder for markdown task lists. Never throws. */
export async function scanProjectMarkdown(projectPath: string, projectId: string): Promise<AgentTask[]> {
  try {
    const files = await findFiles(projectPath);
    const out: AgentTask[] = [];
    for (const f of files) {
      if (out.length >= MAX_TASKS) break;
      try {
        const st = await fs.promises.stat(f);
        if (st.size > MAX_BYTES) continue;
        const text = await fs.promises.readFile(f, 'utf8');
        out.push(...extractTasks(text, f, projectId, st.mtimeMs, MAX_TASKS - out.length));
      } catch { /* unreadable */ }
    }
    return out;
  } catch {
    return [];
  }
}

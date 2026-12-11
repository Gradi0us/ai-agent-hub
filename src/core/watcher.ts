import * as fs from 'fs';
import * as path from 'path';
import { AgentAdapter } from '../adapters/base';
import { Store } from './store';

interface FileState { offset: number; partial: string; mtime: number; size: number; }

/** Watches adapter roots, tails jsonl from last offset, re-reads json files. Read-only. */
export class AgentWatcher {
  private state = new Map<string, FileState>();
  private watchers: fs.FSWatcher[] = [];
  private queue = new Set<string>();
  private timer: NodeJS.Timeout | undefined;
  private poll: NodeJS.Timeout | undefined;
  private busy = false;
  private disposed = false;

  constructor(private adapters: AgentAdapter[], private store: Store, private lookbackDays: number, private log: (m: string) => void = () => {}) {}

  async start() {
    const adapters = [...this.adapters];
    await this.fullScan(adapters);
    if (this.disposed) return;
    for (const adapter of adapters) this.watch(adapter);
    // Fallback poll (fs.watch may miss events on some FS) + status refresh.
    this.poll = setInterval(() => { this.rescanKnown(); this.store.touch(); }, 15_000);
  }

  addAdapter(adapter: AgentAdapter) {
    const roots = new Set(this.adapters.flatMap(a => a.roots().map(root => path.resolve(root))));
    if (this.disposed || adapter.roots().some(root => roots.has(path.resolve(root)))) return;
    this.adapters.push(adapter);
    this.watch(adapter);
  }

  private watch(a: AgentAdapter) {
    for (const root of a.roots()) {
      if (!fs.existsSync(root)) continue;
      try {
        const w = fs.watch(root, { recursive: true }, (_ev, fname) => {
          if (!fname) return;
          const f = path.join(root, fname.toString());
          if (a.match(f)) this.enqueue(f);
        });
        w.on('error', e => this.log(`watch error ${root}: ${e}`));
        this.watchers.push(w);
      } catch (e) { this.log(`cannot watch ${root}: ${e}`); }
    }
  }

  dispose() { this.disposed = true; this.watchers.forEach(w => w.close()); if (this.poll) clearInterval(this.poll); if (this.timer) clearTimeout(this.timer); }

  async rescan() { this.state.clear(); this.store.clear(); await this.fullScan(); }

  private enqueue(f: string) {
    if (this.disposed) return;
    this.queue.add(f);
    if (!this.timer) this.timer = setTimeout(() => { this.timer = undefined; void this.flush(); }, 300);
  }

  private async flush() {
    if (this.busy) { this.timer = setTimeout(() => { this.timer = undefined; void this.flush(); }, 300); return; }
    this.busy = true;
    try {
      const files = [...this.queue]; this.queue.clear();
      for (const f of files) {
        const a = this.adapters.find(x => x.match(f));
        if (a) await this.processFile(a, f);
      }
    } finally { this.busy = false; }
  }

  private async fullScan(adapters = this.adapters) {
    const cutoff = Date.now() - this.lookbackDays * 86400_000;
    for (const a of adapters) for (const root of a.roots()) {
      const files = await walk(root, 6);
      for (const f of files) {
        if (!a.match(f)) continue;
        try { const st = await fs.promises.stat(f); if (st.mtimeMs < cutoff) continue; } catch { continue; }
        await this.processFile(a, f);
      }
    }
    this.store.touch();
  }

  private rescanKnown() {
    for (const [f, st] of this.state) {
      fs.stat(f, (err, s) => { if (!err && (s.size !== st.size || s.mtimeMs !== st.mtime)) this.enqueue(f); });
    }
  }

  private async processFile(a: AgentAdapter, f: string) {
    if (this.disposed) return;
    let st: fs.Stats;
    try { st = await fs.promises.stat(f); } catch { return; }
    if (!st.isFile()) return;
    const prev = this.state.get(f);
    if (prev && prev.size === st.size && prev.mtime === st.mtimeMs) return;
    try {
      if (a.mode === 'json') {
        if (st.size > 50 * 1024 * 1024) return;
        const text = await fs.promises.readFile(f, 'utf8');
        const r = a.parse(f, text);
        this.state.set(f, { offset: st.size, partial: '', mtime: st.mtimeMs, size: st.size });
        if (r) this.store.apply(a, f, r, st.mtimeMs);
        return;
      }
      let offset = prev?.offset ?? 0, partial = prev?.partial ?? '';
      if (st.size < offset) { offset = 0; partial = ''; } // truncated/rotated
      const len = st.size - offset;
      if (len <= 0) { this.state.set(f, { offset, partial, mtime: st.mtimeMs, size: st.size }); return; }
      const fh = await fs.promises.open(f, 'r');
      try {
        const lines: string[] = [];
        const CHUNK = 4 * 1024 * 1024;
        let pos = offset;
        while (pos < st.size) {
          const n = Math.min(CHUNK, st.size - pos);
          const buf = Buffer.alloc(n);
          const { bytesRead } = await fh.read(buf, 0, n, pos);
          if (bytesRead <= 0) break;
          pos += bytesRead;
          const text = partial + buf.subarray(0, bytesRead).toString('utf8');
          const parts = text.split('\n');
          partial = parts.pop() ?? '';
          for (const l of parts) if (l.trim()) lines.push(l);
        }
        this.state.set(f, { offset: pos, partial, mtime: st.mtimeMs, size: st.size });
        if (lines.length) {
          const r = a.parse(f, lines);
          if (r) this.store.apply(a, f, r, st.mtimeMs);
        }
      } finally { await fh.close(); }
    } catch (e) { this.log(`parse failed ${f}: ${e}`); }
  }
}

export async function walk(dir: string, depth: number): Promise<string[]> {
  const out: string[] = [];
  if (depth < 0) return out;
  let ents: fs.Dirent[];
  try { ents = await fs.promises.readdir(dir, { withFileTypes: true }); } catch { return out; }
  for (const e of ents) {
    const p = path.join(dir, e.name);
    if (e.isDirectory()) { if (e.name !== 'node_modules' && e.name !== '.git') out.push(...await walk(p, depth - 1)); }
    else if (e.isFile()) out.push(p);
  }
  return out;
}

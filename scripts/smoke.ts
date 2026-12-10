import { createAdapters } from '../src/adapters/index';
import { Store } from '../src/core/store';
import { AgentWatcher } from '../src/core/watcher';

async function main() {
  const adapters = createAdapters();
  const store = new Store();
  const watcher = new AgentWatcher(adapters, store, 14, m => console.error(m));
  const t0 = Date.now();
  await watcher.start();
  const snap = store.snapshot();
  console.log(`scan ${Date.now() - t0} ms, ${snap.sessions.length} sessions, ${snap.projects.length} projects`);
  console.log('today: ' + snap.stats.tokensToday + ' tokens, $' + snap.stats.costToday.toFixed(2) + '; days: ' + snap.stats.daily.map(d => d.day.slice(5) + ':' + d.agent[0] + '=$' + d.cost.toFixed(0)).join(' '));
  for (const [agent, v] of Object.entries(snap.stats.perAgent)) console.log(`  ${agent}: ${v.sessions} sessions, ${v.tokens} tokens, $${v.cost.toFixed(2)}`);
  const proj = new Map(snap.projects.map(p => [p.id, p.name]));
  const recent = [...snap.sessions].sort((a, b) => b.lastEventAt - a.lastEventAt);
  const show = (s: typeof recent[number]) => {
    const tok = s.tokens.input + s.tokens.output + s.tokens.cacheRead + s.tokens.cacheWrite;
    const tasks = snap.tasks.filter(t => t.sessionId === s.id).length;
    const arts = snap.artifacts.filter(a => a.sessionId === s.id).length;
    console.log(`- [${s.agent}] ${proj.get(s.projectId)} | ${s.title} | ${s.status} | ${tok} tok | $${s.costUsd.toFixed(2)} | tasks ${tasks} | artifacts ${arts}`);
  };
  console.log('5 most recent:');
  recent.slice(0, 5).forEach(show);
  for (const a of ['claude', 'codex', 'gemini']) {
    const s = recent.find(x => x.agent === a);
    if (s) { console.log(`latest ${a}:`); show(s); }
  }
  watcher.dispose();
  process.exit(0);
}
main().catch(e => { console.error(e); process.exit(1); });

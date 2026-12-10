import { test } from 'node:test';
import assert from 'node:assert/strict';
import * as fs from 'fs';
import * as os from 'os';
import * as path from 'path';
import { scanProjectMarkdown } from '../src/core/mdScanner';

test('scans priority + task dirs, skips junk', async () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'md-'));
  const w = (rel: string, s: string) => { const p = path.join(root, rel); fs.mkdirSync(path.dirname(p), { recursive: true }); fs.writeFileSync(p, s); };
  w('TODO.md', '# Todo\n- [ ] write **tests**\n- [x] ship [it](http://x)\n- [~] refactor `core`\n```\n- [ ] in fence\n```\n');
  w('docs/TASK-v1-x.md', '| # | Task | Status |\n|---|---|---|\n| 1 | Build API | ✅ |\n| 2 | Add UI | 🔄 |\n- ⬜ Deploy\nplain ✅ line\n');
  w('plans/a/b/c.md', '- [ ] deep plan\n');
  w('README.md', '- [ ] not a task file\n');
  w('node_modules/pkg/TODO.md', '- [ ] junk\n');
  w('src/notes.md', '- [ ] junk too\n');
  const tasks = await scanProjectMarkdown(root, 'pid');
  const byText = Object.fromEntries(tasks.map(t => [t.text, t]));
  assert.equal(byText['write tests'].status, 'pending');
  assert.equal(byText['ship it'].status, 'done');
  assert.equal(byText['refactor core'].status, 'in_progress');
  assert.equal(byText['1 · Build API'].status, 'done');
  assert.equal(byText['2 · Add UI'].status, 'in_progress');
  assert.equal(byText['Deploy'].status, 'pending');
  assert.ok(byText['deep plan']);
  assert.equal(tasks.length, 7);
  const t = byText['write tests'];
  assert.equal(t.line, 2);
  assert.equal(t.file, path.join(root, 'TODO.md'));
  assert.equal(t.id, `${t.file}:2`);
  assert.equal(t.source, 'markdown');
  assert.equal(t.projectId, 'pid');
  assert.ok(t.updatedAt > 0);
});

test('missing dir → []', async () => {
  assert.deepEqual(await scanProjectMarkdown(path.join(os.tmpdir(), 'nope-' + Date.now()), 'x'), []);
});

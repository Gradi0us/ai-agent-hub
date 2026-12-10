import { test } from 'node:test';
import assert from 'node:assert/strict';
import * as path from 'path';
import { ClaudeAdapter } from '../src/adapters/claude';

const base = path.resolve('/fake/.claude');
const file = path.join(base, 'projects', 'p', 'sess-1.jsonl');
const j = (o: unknown) => JSON.stringify(o);
const ts = '2026-12-10T00:00:00.000Z';

test('claude: match only jsonl under projects', () => {
  const a = new ClaudeAdapter(base);
  assert.ok(a.match(file));
  assert.ok(!a.match(path.join(base, 'todos', 'x.jsonl')));
});

test('claude: events, title, tokens dedupe, tasks across chunks, artifacts', () => {
  const a = new ClaudeAdapter(base);
  const usage = { input_tokens: 10, output_tokens: 5, cache_read_input_tokens: 100, cache_creation_input_tokens: 20 };
  const r1 = a.parse(file, [
    'garbage{',
    j({ type: 'user', sessionId: 'S1', cwd: 'D:\\proj', gitBranch: 'main', timestamp: ts, message: { role: 'user', content: '<local-command-caveat>x</local-command-caveat>' } }),
    j({ type: 'user', sessionId: 'S1', cwd: 'D:\\proj', timestamp: ts, message: { role: 'user', content: [{ type: 'text', text: 'Fix the bug' }] } }),
    j({ type: 'assistant', sessionId: 'S1', timestamp: ts, message: { id: 'm1', model: 'claude-sonnet-4', usage, content: [{ type: 'text', text: 'Sure' }] } }),
    j({ type: 'assistant', sessionId: 'S1', timestamp: ts, message: { id: 'm1', model: 'claude-sonnet-4', usage, content: [{ type: 'tool_use', name: 'Bash', input: { command: 'ls' } }] } }),
    j({ type: 'assistant', sessionId: 'S1', timestamp: ts, message: { id: 'm2', model: 'claude-sonnet-4', content: [
      { type: 'tool_use', name: 'Write', input: { file_path: 'D:\\proj\\README.md' } },
      { type: 'tool_use', name: 'TodoWrite', input: { todos: [{ content: 'a', status: 'completed' }, { content: 'b', status: 'in_progress' }] } }] } }),
    j({ type: 'user', sessionId: 'S1', timestamp: ts, message: { role: 'user', content: [{ type: 'tool_result', is_error: true, content: 'boom' }] } }),
  ])!;
  assert.equal(r1.nativeId, 'S1');
  assert.equal(r1.projectPath, 'D:\\proj');
  assert.equal(r1.gitBranch, 'main');
  assert.deepEqual(r1.events.map(e => e.kind), ['prompt', 'reply', 'tool', 'tool', 'tool', 'error']);
  assert.equal(r1.events[2].summary, 'Bash: ls');
  assert.deepEqual(r1.tokens, { input: 10, output: 5, cacheRead: 100, cacheWrite: 20 });
  assert.ok(r1.costUsd! > 0);
  assert.equal(r1.artifacts[0].op, 'create');
  assert.ok(r1.artifacts[0].isMarkdown);
  assert.deepEqual(r1.tasks!.map(t => t.status), ['done', 'in_progress']);
  assert.equal(r1.resumeCommand, 'claude --resume S1');

  const r2 = a.parse(file, [
    j({ type: 'ai-title', aiTitle: 'Bug fix', sessionId: 'S1' }),
    j({ type: 'assistant', sessionId: 'S1', timestamp: ts, message: { id: 'm1', usage, content: [] } }),
  ])!;
  assert.equal(r2.title, 'Bug fix');
  assert.equal(r2.tokens, undefined); // m1 already counted
  assert.equal(r2.tasks, undefined);  // no task tool in this chunk
});

test('claude: subagent tokens fold into parent session', () => {
  const a = new ClaudeAdapter(base);
  const sub = path.join(base, 'projects', 'p', 'S9', 'subagents', 'agent-x.jsonl');
  const r = a.parse(sub, [j({ type: 'assistant', isSidechain: true, sessionId: 'S9', cwd: 'D:\\wt', timestamp: ts,
    message: { id: 'z', model: 'claude-opus', usage: { input_tokens: 7, output_tokens: 3 }, content: [{ type: 'text', text: 'hi' }] } })])!;
  assert.equal(r.nativeId, 'S9');
  assert.equal(r.events.length, 0);
  assert.equal(r.projectPath, undefined);
  assert.equal(r.tokens!.input, 7);
});

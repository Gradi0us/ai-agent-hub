import { test } from 'node:test';
import assert from 'node:assert/strict';
import * as path from 'path';
import { CodexAdapter } from '../src/adapters/codex';

const base = path.resolve('/fake/.codex');
const file = path.join(base, 'sessions', '2026', '12', '10', 'rollout-2026-12-10T09-00-00-01a25dc5-e251-7260-8e13-46388aea6828.jsonl');
const j = (o: unknown) => JSON.stringify(o);
const ts = '2026-12-10T00:00:00.000Z';
const tc = (i: number, c: number, o: number) => j({ timestamp: ts, type: 'event_msg', payload: { type: 'token_count', info: { total_token_usage: { input_tokens: i, cached_input_tokens: c, output_tokens: o } } } });

test('codex: meta, prompts, tools, plan, patch, token deltas', () => {
  const a = new CodexAdapter(base);
  assert.ok(a.match(file));
  const patch = '*** Begin Patch\n*** Add File: docs/NEW.md\n+hi\n*** Update File: src/a.ts\n@@\n*** End Patch';
  const r1 = a.parse(file, [
    j({ timestamp: ts, type: 'session_meta', payload: { id: 'ID1', cwd: 'D:\\proj', git: { branch: 'dev' } } }),
    j({ timestamp: ts, type: 'turn_context', payload: { model: 'gpt-5-codex' } }),
    j({ timestamp: ts, type: 'response_item', payload: { type: 'message', role: 'user', content: [{ type: 'input_text', text: '<environment_context>x</environment_context>' }] } }),
    j({ timestamp: ts, type: 'response_item', payload: { type: 'message', role: 'user', content: [{ type: 'input_text', text: 'Add docs' }] } }),
    j({ timestamp: ts, type: 'response_item', payload: { type: 'function_call', name: 'shell', arguments: j({ command: ['bash', '-lc', 'ls'] }) } }),
    j({ timestamp: ts, type: 'response_item', payload: { type: 'custom_tool_call', name: 'apply_patch', input: patch } }),
    j({ timestamp: ts, type: 'response_item', payload: { type: 'function_call', name: 'update_plan', arguments: j({ plan: [{ step: 's1', status: 'completed' }, { step: 's2', status: 'in_progress' }] }) } }),
    j({ timestamp: ts, type: 'response_item', payload: { type: 'message', role: 'assistant', content: [{ type: 'output_text', text: 'Done' }] } }),
    tc(100, 40, 10),
    'bad json',
  ])!;
  assert.equal(r1.nativeId, 'ID1');
  assert.equal(r1.projectPath, 'D:\\proj');
  assert.equal(r1.gitBranch, 'dev');
  assert.equal(r1.model, 'gpt-5-codex');
  assert.deepEqual(r1.events.map(e => e.kind), ['prompt', 'tool', 'tool', 'tool', 'reply']);
  assert.equal(r1.events[1].summary, 'shell: bash -lc ls');
  assert.deepEqual(r1.artifacts.map(x => [x.op, x.path]), [['create', path.resolve('D:\\proj', 'docs/NEW.md')], ['edit', path.resolve('D:\\proj', 'src/a.ts')]]);
  assert.deepEqual(r1.tasks!.map(t => t.status), ['done', 'in_progress']);
  assert.deepEqual(r1.tokens, { input: 60, output: 10, cacheRead: 40, cacheWrite: 0 });
  assert.equal(r1.resumeCommand, 'codex resume ID1');

  const r2 = a.parse(file, [tc(150, 60, 15)])!;
  assert.equal(r2.nativeId, 'ID1');
  assert.deepEqual(r2.tokens, { input: 30, output: 5, cacheRead: 20, cacheWrite: 0 });
});

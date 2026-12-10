import { test } from 'node:test';
import assert from 'node:assert/strict';
import * as fs from 'fs';
import * as os from 'os';
import * as path from 'path';
import { GeminiAdapter } from '../src/adapters/gemini';

function setup() {
  const base = fs.mkdtempSync(path.join(os.tmpdir(), 'gem-'));
  fs.writeFileSync(path.join(base, 'projects.json'), JSON.stringify({ projects: { 'c:\\work\\app': 'app' } }));
  const chats = path.join(base, 'tmp', 'app', 'chats');
  fs.mkdirSync(chats, { recursive: true });
  return { base, chats };
}
const SID = '4fd8416c-5295-4d2e-a248-99a2278788c4';

test('match + roots', () => {
  const { base, chats } = setup();
  const a = new GeminiAdapter(base);
  assert.equal(a.mode, 'json');
  assert.deepEqual(a.roots(), [path.join(base, 'tmp')]);
  assert.ok(a.match(path.join(chats, 'session-2026-12-10T02-25-4fd8416c.jsonl')));
  assert.ok(a.match(path.join(chats, 'session-x.json')));
  assert.ok(!a.match(path.join(base, 'tmp', 'app', 'logs.json')));
});

test('parses jsonl log with tools, todos, tokens, patches, rewind', () => {
  const { base, chats } = setup();
  const lines = [
    { sessionId: SID, projectHash: 'h', startTime: '2026-12-10T02:25:23.418Z', lastUpdated: '2026-12-10T02:25:23.418Z', kind: 'main' },
    { id: 'u0', timestamp: '2026-12-10T02:25:23.421Z', type: 'user', content: [{ text: '<session_context>\nblah</session_context>' }] },
    { id: 'u1', timestamp: '2026-12-10T02:26:00.000Z', type: 'user', content: [{ text: 'Build a README' }] },
    { id: 'g1', timestamp: '2026-12-10T02:26:05.000Z', type: 'gemini', content: 'Sure', model: 'gemini-2.5-pro',
      tokens: { input: 1000, output: 100, cached: 400, thoughts: 50, tool: 0, total: 1150 },
      toolCalls: [
        { id: 't1', name: 'write_file', args: { file_path: 'C:\\work\\app\\README.md', content: 'x' }, status: 'success', timestamp: '2026-12-10T02:26:06.000Z' },
        { id: 't2', name: 'replace', args: { file_path: 'C:\\work\\app\\a.ts' }, status: 'error', resultDisplay: 'no match' },
        { id: 't3', name: 'read_file', args: { absolute_path: 'C:\\work\\app\\b.ts' }, status: 'success' },
        { id: 't4', name: 'write_todos', args: { todos: [{ description: 'one', status: 'completed' }, { description: 'two', status: 'in_progress' }, { description: 'three', status: 'pending' }, { description: 'gone', status: 'cancelled' }] } },
      ] },
    { $patch: { id: 'g1', content: 'Sure, done' } },
    { id: 'u2', timestamp: '2026-12-10T02:27:00.000Z', type: 'user', content: 'rewound away' },
    { $rewindTo: 'u2' },
    { id: 'e1', timestamp: '2026-12-10T02:28:00.000Z', type: 'error', content: 'quota exceeded' },
    { $set: { lastUpdated: '2026-12-10T02:28:00.000Z' } },
    'not json{',
  ].map(l => typeof l === 'string' ? l : JSON.stringify(l)).join('\n');
  const file = path.join(chats, 'session-2026-12-10T02-25-4fd8416c.jsonl');
  const r = new GeminiAdapter(base).parse(file, lines)!;
  assert.equal(r.nativeId, SID);
  assert.equal(r.projectPath, 'c:\\work\\app');
  assert.equal(r.title, 'Build a README');
  assert.equal(r.model, 'gemini-2.5-pro');
  assert.equal(r.resumeCommand, `gemini --resume ${SID}`);
  assert.deepEqual(r.tokens, { input: 600, output: 150, cacheRead: 400, cacheWrite: 0 });
  assert.ok((r.costUsd ?? 0) > 0);
  assert.ok(r.error);
  assert.ok(!r.events.some(e => e.summary.includes('rewound')));
  assert.ok(r.events.some(e => e.kind === 'reply' && e.summary === 'Sure, done'));
  assert.ok(r.events.some(e => e.kind === 'error' && e.summary === 'no match'));
  assert.deepEqual(r.artifacts.map(a => [a.op, a.isMarkdown]), [['create', true], ['edit', false], ['read', false]]);
  assert.deepEqual(r.tasks!.map(t => [t.text, t.status]), [['one', 'done'], ['two', 'in_progress'], ['three', 'pending']]);
});

test('legacy json + projectName fallback + garbage', () => {
  const base = fs.mkdtempSync(path.join(os.tmpdir(), 'gem-'));
  const file = path.join(base, 'tmp', 'abc123', 'chats', 'session-old.json');
  const a = new GeminiAdapter(base);
  const r = a.parse(file, JSON.stringify({ sessionId: 'old', startTime: '2025-01-01T00:00:00Z', messages: [{ id: '1', type: 'user', content: 'hello', timestamp: '2025-01-01T00:00:01Z' }, { id: '2', type: 'gemini', content: 'hi' }] }))!;
  assert.equal(r.title, 'hello');
  assert.equal(r.projectName, 'abc123');
  assert.equal(r.resumeCommand, undefined);
  assert.equal(r.events.length, 2);
  const g = a.parse(file, '\u0000garbage');
  assert.ok(g === null || g.events.length === 0);
});

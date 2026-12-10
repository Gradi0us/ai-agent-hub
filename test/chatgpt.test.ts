import { test } from 'node:test';
import assert from 'node:assert/strict';
import { parseChatGPTExport } from '../src/adapters/chatgptExport';

test('parses conversations export', () => {
  const data = [{
    id: 'c1', title: 'Trip plan', create_time: 1700000000, update_time: 1700000100,
    mapping: {
      root: { message: null },
      sys: { message: { author: { role: 'system' }, content: { parts: ['sys'] }, create_time: 1700000000 } },
      b: { message: { author: { role: 'assistant' }, content: { parts: ['Here is a plan'] }, create_time: 1700000050, metadata: { model_slug: 'gpt-4o' } } },
      a: { message: { author: { role: 'user' }, content: { parts: ['Plan a trip'] }, create_time: 1700000010 } },
      img: { message: { author: { role: 'user' }, content: { parts: [{ asset_pointer: 'x' }] } } },
    },
  }, { title: 'no id' }, null, { id: 'c2' }];
  const r = parseChatGPTExport(JSON.stringify(data));
  assert.equal(r.length, 2);
  assert.equal(r[0].nativeId, 'c1');
  assert.equal(r[0].projectName, 'ChatGPT');
  assert.equal(r[0].title, 'Trip plan');
  assert.equal(r[0].model, 'gpt-4o');
  assert.equal(r[0].startedAt, 1700000000000);
  assert.deepEqual(r[0].events.map(e => e.kind), ['prompt', 'reply']);
  assert.equal(r[0].tokens, undefined);
  assert.equal(r[1].events.length, 0);
});

test('bad input → []', () => {
  assert.deepEqual(parseChatGPTExport('nope'), []);
  assert.deepEqual(parseChatGPTExport('{}'), []);
});

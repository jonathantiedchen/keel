import { test } from 'node:test';
import assert from 'node:assert/strict';
import { openDb } from '../core/db.ts';
import { deleteChat, getChat, listChats, saveChat } from './chats.ts';

test('saved chats: titled by the first question, newest first, replaced on save, deleted', async () => {
  const db = openDb({ path: ':memory:' });
  saveChat(db, 'aaaaaaaa-1', { messages: [{ role: 'user', text: '  Why was   June so high?  ' }, { role: 'assistant', text: 'Dining out.' }] });
  await new Promise((r) => setTimeout(r, 5));
  saveChat(db, 'bbbbbbbb-2', { messages: [{ role: 'user', text: 'Subscriptions?' }] });
  assert.deepEqual(listChats(db).map((c) => [c.id, c.title, c.count]), [['bbbbbbbb-2', 'Subscriptions?', 1], ['aaaaaaaa-1', 'Why was June so high?', 2]]);
  saveChat(db, 'bbbbbbbb-2', { messages: [{ role: 'user', text: 'Subscriptions?' }, { role: 'assistant', text: 'Five.', changes: [{ kind: 'set_category', summary: 'x' }], status: ['declined'] }] });
  assert.equal(getChat(db, 'bbbbbbbb-2')!.messages[1]!.status![0], 'declined');
  deleteChat(db, 'aaaaaaaa-1');
  assert.deepEqual(listChats(db).map((c) => c.id), ['bbbbbbbb-2']);
  assert.throws(() => getChat(db, "x' OR 1=1"), 'ids are checked');
});
